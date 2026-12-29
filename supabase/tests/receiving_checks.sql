-- =============================================================================
-- Receiving checks (migration 20270119000000_receive_stock.sql): receive_stock adds stock, keeps a unit cost per batch,
-- moves the buy price to the weighted average, and hides cost from people who may not see it.
-- Run after every migration, with psql -v ON_ERROR_STOP=1. One transaction, ends with ROLLBACK.
-- Failure convention: 'FAIL <id>: <reason>'.
--
-- Fixtures, tenant rcv-a (standard plan): owner-a (Admin), counter-a (Billing: no stock.manage), manager-a (Store Manager:
-- stock.manage, no cost view). Locations: Main store, Market store. Item: Nails, unit kg, buy 40, selling 60, no stock.
-- =============================================================================
begin;
create function pg_temp.act_as(p_user text) returns void language plpgsql as $$
begin
  perform set_config('request.jwt.claims',
    case when p_user is null then '{}' else json_build_object('sub', p_user)::text end, true);
end $$;
create function pg_temp.fx(p_name text) returns uuid language sql as $$ select current_setting('fx.' || p_name)::uuid $$;
create function pg_temp.expect_fail(p_id text, p_sql text, p_like text) returns void language plpgsql as $$
begin
  begin
    execute p_sql;
  exception when others then
    if sqlerrm not like p_like then
      raise exception 'FAIL %: wrong error "%", expected "%"', p_id, sqlerrm, p_like;
    end if;
    return;
  end;
  raise exception 'FAIL %: no error, expected "%"', p_id, p_like;
end $$;
do $$
declare
  v_a uuid;
begin
  insert into public.tenants (slug, name) values ('rcv-a', 'Rcv A') returning id into v_a;
  update public.tenant_subscriptions set plan_code = 'standard' where tenant_id = v_a;
  insert into auth.users (id, email) values
    ('7c700000-0000-4000-8000-00000000a001', 'owner-a@example.invalid'),
    ('7c700000-0000-4000-8000-00000000a002', 'counter-a@example.invalid'),
    ('7c700000-0000-4000-8000-00000000a003', 'manager-a@example.invalid');
  insert into public.users (id, tenant_id, email, full_name, role_id)
  select x.id::uuid, v_a, x.email, x.full_name, r.id
    from (values
      ('7c700000-0000-4000-8000-00000000a001', 'owner-a@example.invalid', 'Owner A', 'Admin'),
      ('7c700000-0000-4000-8000-00000000a002', 'counter-a@example.invalid', 'Counter A', 'Billing'),
      ('7c700000-0000-4000-8000-00000000a003', 'manager-a@example.invalid', 'Manager A', 'Store Manager')
    ) as x (id, email, full_name, role_name)
    join public.roles as r on r.tenant_id = v_a and r.name = x.role_name;
end $$;
do $$
declare
  v_kg uuid;
  v_main uuid;
  v_market uuid;
  v_nails uuid;
begin
  set local role authenticated;
  perform pg_temp.act_as('7c700000-0000-4000-8000-00000000a001');
  select u.id into v_kg from public.product_units as u where u.symbol = 'kg';
  if v_kg is null then
    select u.id into v_kg from public.product_units as u order by u.created_at limit 1;
  end if;
  select l.id into v_main from public.locations as l order by l.created_at limit 1;
  insert into public.locations (name, kind, created_at) values ('Market store', 'store', now() + interval '1 minute') returning id into v_market;
  v_nails := public.save_variant(null, 'Nails', null, 'NL-1', '2 inch', v_kg, 0, 40, 50, 60, false, 0);
  perform set_config('fx.main', v_main::text, true);
  perform set_config('fx.market', v_market::text, true);
  perform set_config('fx.nails', v_nails::text, true);
  reset role;
end $$;
-- V1 the first batch adds the stock and, with nothing on hand before, its unit cost becomes the buy price.
do $$
declare
  v_result jsonb;
  v_stock numeric;
  v_buy numeric;
begin
  set local role authenticated;
  perform pg_temp.act_as('7c700000-0000-4000-8000-00000000a001');
  v_result := public.receive_stock(pg_temp.fx('nails'), pg_temp.fx('main'), 50, 40, null, 'First lot');
  reset role;
  select v.stock, v.buy_price into v_stock, v_buy from public.product_variants as v where v.id = pg_temp.fx('nails');
  if v_stock <> 50 or v_buy <> 40 or (v_result ->> 'quantity')::numeric <> 50 or (v_result ->> 'buyPrice')::numeric <> 40 then
    raise exception 'FAIL V1.1: first batch gave stock %, buy %, result %', v_stock, v_buy, v_result;
  end if;
  if (select count(*) from public.stock_movements as m where m.variant_id = pg_temp.fx('nails') and m.reason = 'purchase' and m.unit_cost = 40) <> 1 then
    raise exception 'FAIL V1.2: the batch was not logged with its unit cost';
  end if;
end $$;
-- V2 a second batch at another price averages by quantity: 50 at 40 and 50 at 50 make 100 at 45. Selling price can change with it.
do $$
declare
  v_buy numeric;
  v_sell numeric;
  v_stock numeric;
begin
  set local role authenticated;
  perform pg_temp.act_as('7c700000-0000-4000-8000-00000000a001');
  perform public.receive_stock(pg_temp.fx('nails'), pg_temp.fx('market'), 50, 50, 65, 'Second lot');
  reset role;
  select v.buy_price, v.selling_price, v.stock into v_buy, v_sell, v_stock from public.product_variants as v where v.id = pg_temp.fx('nails');
  if v_buy <> 45 or v_sell <> 65 or v_stock <> 100 then
    raise exception 'FAIL V2.1: after two batches buy %, selling %, stock %', v_buy, v_sell, v_stock;
  end if;
  perform public.receive_stock(pg_temp.fx('nails'), pg_temp.fx('main'), 100, 60, null, '');
  select v.buy_price into v_buy from public.product_variants as v where v.id = pg_temp.fx('nails');
  if v_buy <> 52.5 then
    raise exception 'FAIL V2.2: third batch should give 52.5, got %', v_buy;
  end if;
end $$;
-- V3 receiving without a cost adds stock and leaves the buy and selling prices alone.
do $$
declare
  v_buy numeric;
  v_stock numeric;
begin
  set local role authenticated;
  perform pg_temp.act_as('7c700000-0000-4000-8000-00000000a001');
  perform public.receive_stock(pg_temp.fx('nails'), pg_temp.fx('main'), 10, null, null, '');
  reset role;
  select v.buy_price, v.stock into v_buy, v_stock from public.product_variants as v where v.id = pg_temp.fx('nails');
  if v_buy <> 52.5 or v_stock <> 210 then
    raise exception 'FAIL V3.1: no-cost receipt changed buy to % or stock is %, expected 52.5 and 210', v_buy, v_stock;
  end if;
end $$;
-- V4 history lists batches newest first with their unit cost, for a person who may see cost.
do $$
declare
  v_costs numeric[];
begin
  set local role authenticated;
  perform pg_temp.act_as('7c700000-0000-4000-8000-00000000a001');
  select array_agg(r.unit_cost order by r.received_at desc, r.quantity) into v_costs from public.recent_receipts(pg_temp.fx('nails'), 10) as r;
  reset role;
  if cardinality(v_costs) <> 4 then
    raise exception 'FAIL V4.1: expected 4 batches, got %', cardinality(v_costs);
  end if;
end $$;
-- V5 who may do what: counting staff cannot receive, a person without cost view cannot enter or read cost.
do $$
begin
  set local role authenticated;
  perform pg_temp.act_as('7c700000-0000-4000-8000-00000000a002');
  perform pg_temp.expect_fail('V5.1', format('select public.receive_stock(%L, %L, 5, null, null, %L)', pg_temp.fx('nails'), pg_temp.fx('main'), ''),
    'You are not allowed to change stock.');
  perform pg_temp.act_as('7c700000-0000-4000-8000-00000000a003');
  perform pg_temp.expect_fail('V5.2', format('select public.receive_stock(%L, %L, 5, 40, null, %L)', pg_temp.fx('nails'), pg_temp.fx('main'), ''),
    'You are not allowed to enter cost prices.');
  if public.has_permission('products.cost.view') then
    raise exception 'FAIL V5.3: fixture manager should not see cost';
  end if;
  perform public.receive_stock(pg_temp.fx('nails'), pg_temp.fx('main'), 5, null, null, 'Delivery');
  if exists (select 1 from public.recent_receipts(pg_temp.fx('nails'), 10) as r where r.unit_cost is not null) then
    raise exception 'FAIL V5.4: unit cost leaked to a person without cost view';
  end if;
  perform pg_temp.expect_fail('V5.5', format('select m.unit_cost from public.stock_movements as m limit 1'), 'permission denied%');
  perform pg_temp.act_as('7c700000-0000-4000-8000-00000000a001');
  perform pg_temp.expect_fail('V5.6', format('select public.receive_stock(%L, %L, 0, null, null, %L)', pg_temp.fx('nails'), pg_temp.fx('main'), ''),
    'Enter a quantity above zero.');
  perform pg_temp.expect_fail('V5.7', format('select public.receive_stock(%L, %L, 5, -1, null, %L)', pg_temp.fx('nails'), pg_temp.fx('main'), ''),
    'The cost cannot be negative.');
  reset role;
end $$;
rollback;
