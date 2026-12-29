-- =============================================================================
-- Dashboard checks: dashboard_kpis, stock_cost_value, stock_movement_series and recent_stock_activity
-- (migration 20270102000000_dashboard_metrics.sql).
--
-- Run after every file in supabase/migrations/ has run. Like the other check files it runs in one transaction and ends
-- with ROLLBACK. Use psql -v ON_ERROR_STOP=1. Failure convention: 'FAIL <id>: <reason>'.
--
-- Fixtures: tenant dash-a with owner-a (Admin), stock-a (role with stock.view/manage and no cost), bill-a (Billing: no
-- stock permission), scoped-a (stock role limited to Store two). Tenant dash-b with owner-b.
-- Stock in dash-a: Bolt (sells 60, costs 40) 10 at Main store and 7 counted at Store two; Nut (sells 5, costs 2) at 0
-- with a reorder level, so it is out of stock.
-- =============================================================================
begin;
create function pg_temp.act_as(p_user text) returns void language plpgsql as $$
begin
  perform set_config('request.jwt.claims',
    case when p_user is null then '{}' else json_build_object('sub', p_user)::text end, true);
end $$;
do $$
declare
  v_a uuid;
  v_b uuid;
  v_stock uuid;
begin
  insert into public.tenants (slug, name) values ('dash-a', 'Dash A') returning id into v_a;
  update public.tenant_subscriptions set plan_code = 'standard' where tenant_id = v_a;
  insert into public.tenants (slug, name) values ('dash-b', 'Dash B') returning id into v_b;
  insert into auth.users (id, email) values
    ('da500000-0000-4000-8000-00000000a001', 'owner-a@example.invalid'),
    ('da500000-0000-4000-8000-00000000a002', 'stock-a@example.invalid'),
    ('da500000-0000-4000-8000-00000000a003', 'bill-a@example.invalid'),
    ('da500000-0000-4000-8000-00000000a004', 'scoped-a@example.invalid'),
    ('da500000-0000-4000-8000-00000000b001', 'owner-b@example.invalid');
  insert into public.roles (tenant_id, name, description) values (v_a, 'Stock role', 'Test role: stock, no cost.')
  returning id into v_stock;
  insert into public.role_permissions (tenant_id, role_id, permission_code) values
    (v_a, v_stock, 'products.view'), (v_a, v_stock, 'stock.view'), (v_a, v_stock, 'stock.manage');
  insert into public.users (id, tenant_id, email, full_name, role_id)
  select x.id::uuid, x.tenant, x.email, x.full_name, r.id
    from (values
      ('da500000-0000-4000-8000-00000000a001', v_a, 'owner-a@example.invalid', 'Owner A', 'Admin'),
      ('da500000-0000-4000-8000-00000000a002', v_a, 'stock-a@example.invalid', 'Stock A', 'Stock role'),
      ('da500000-0000-4000-8000-00000000a003', v_a, 'bill-a@example.invalid', 'Bill A', 'Billing'),
      ('da500000-0000-4000-8000-00000000a004', v_a, 'scoped-a@example.invalid', 'Scoped A', 'Stock role'),
      ('da500000-0000-4000-8000-00000000b001', v_b, 'owner-b@example.invalid', 'Owner B', 'Admin')
    ) as x (id, tenant, email, full_name, role_name)
    join public.roles as r on r.tenant_id = x.tenant and r.name = x.role_name;
end $$;
-- Stock, written the way the app writes it. The second store is created by the owner, who holds locations.manage.
do $$
declare
  v_unit uuid;
  v_main uuid;
  v_store2 uuid;
  v_bolt uuid;
  v_nut uuid;
begin
  set local role authenticated;
  perform pg_temp.act_as('da500000-0000-4000-8000-00000000a001');
  select u.id into v_unit from public.product_units as u where u.symbol = 'pc';
  select l.id into v_main from public.locations as l order by l.created_at limit 1;
  -- Explicit created_at: now() is fixed inside the transaction, and opening stock goes to the oldest location.
  insert into public.locations (name, kind, created_at) values ('Store two', 'store', now() + interval '1 minute')
  returning id into v_store2;
  v_bolt := public.save_variant(null, 'Bolt', null, 'BT-1', '8 mm', v_unit, 10, 40, 50, 60, false, 0);
  perform public.set_stock(v_bolt, v_store2, 7, null, 'Count');
  v_nut := public.save_variant(null, 'Nut', null, 'NT-1', '8 mm', v_unit, 0, 2, 4, 5, false, 0);
  perform public.set_stock(v_nut, v_main, 0, 3, 'Track');
  perform public.set_user_locations('da500000-0000-4000-8000-00000000a004', false, array[v_store2]);
  reset role;
end $$;
-- D1 the owner's headline numbers.
do $$
declare
  r record;
begin
  set local role authenticated;
  perform pg_temp.act_as('da500000-0000-4000-8000-00000000a001');
  select * into r from public.dashboard_kpis();
  if r.products <> 2 or r.products_added_30d <> 2 then raise exception 'FAIL D1.1: products % added %', r.products, r.products_added_30d; end if;
  if r.variants <> 2 or r.locations <> 2 then raise exception 'FAIL D1.2: variants % locations %', r.variants, r.locations; end if;
  if r.stock_value <> 1020 then raise exception 'FAIL D1.3: stock value is % and should be 17 x 60', r.stock_value; end if;
  if r.out_variants <> 1 or r.low_variants <> 0 then raise exception 'FAIL D1.4: out % low %', r.out_variants, r.low_variants; end if;
  reset role;
end $$;
-- D2 a role without stock permissions gets no stock figures, but still sees the product count.
do $$
declare
  r record;
begin
  set local role authenticated;
  perform pg_temp.act_as('da500000-0000-4000-8000-00000000a003');
  select * into r from public.dashboard_kpis();
  if r.stock_value is not null or r.variants is not null or r.low_variants is not null or r.out_variants is not null then
    raise exception 'FAIL D2.1: a billing user got stock figures';
  end if;
  if r.products is null then raise exception 'FAIL D2.2: the product count is missing'; end if;
  reset role;
end $$;
-- D3 stock value follows the locations a person may use.
do $$
declare
  r record;
begin
  set local role authenticated;
  perform pg_temp.act_as('da500000-0000-4000-8000-00000000a004');
  select * into r from public.dashboard_kpis();
  if r.stock_value <> 420 then raise exception 'FAIL D3.1: scoped value is % and should be 7 x 60', r.stock_value; end if;
  if r.locations <> 1 then raise exception 'FAIL D3.2: scoped locations %', r.locations; end if;
  reset role;
end $$;
-- D4 cost value needs products.cost.view and stock access.
do $$
declare
  v_cost numeric;
begin
  set local role authenticated;
  perform pg_temp.act_as('da500000-0000-4000-8000-00000000a001');
  v_cost := public.stock_cost_value();
  if v_cost <> 680 then raise exception 'FAIL D4.1: cost value is % and should be 17 x 40', v_cost; end if;
  perform pg_temp.act_as('da500000-0000-4000-8000-00000000a002');
  if public.stock_cost_value() is not null then raise exception 'FAIL D4.2: a role without cost saw the cost value'; end if;
  perform pg_temp.act_as('da500000-0000-4000-8000-00000000a003');
  if public.stock_cost_value() is not null then raise exception 'FAIL D4.3: a billing user saw the cost value'; end if;
  reset role;
  set local role anon;
  begin
    perform public.stock_cost_value();
    raise exception 'FAIL D4.4: anon may call stock_cost_value';
  exception when insufficient_privilege then null;
  end;
  reset role;
end $$;
-- D5 the monthly series: always the asked number of months, transfers left out, entries and exits split.
do $$
declare
  v_variant uuid;
  v_main uuid;
  v_store2 uuid;
  v_n int;
  r record;
begin
  select v.id into v_variant from public.product_variants as v where v.code = 'BT-1';
  select l.id into v_main from public.locations as l where l.name = 'Main store' and l.tenant_id = (select id from public.tenants where slug = 'dash-a');
  select l.id into v_store2 from public.locations as l where l.name = 'Store two';
  set local role authenticated;
  perform pg_temp.act_as('da500000-0000-4000-8000-00000000a001');
  perform public.transfer_stock(v_variant, v_main, v_store2, 3, 'Move');
  perform public.set_stock(v_variant, v_main, 5, null, 'Recount');
  select count(*) into v_n from public.stock_movement_series(12);
  if v_n <> 12 then raise exception 'FAIL D5.1: % months for a 12 month request', v_n; end if;
  select count(*) into v_n from public.stock_movement_series(99);
  if v_n <> 24 then raise exception 'FAIL D5.2: % months for an oversized request', v_n; end if;
  select * into r from public.stock_movement_series(12) order by month desc limit 1;
  -- In: 10 opening at Main + 7 counted at Store two = 17 x 60. Out: Main goes from 7 (after the transfer) to 5 = 2 x 60.
  if r.month <> date_trunc('month', now())::date then raise exception 'FAIL D5.3: last month is %', r.month; end if;
  if r.stock_in <> 1020 then raise exception 'FAIL D5.4: stock in is %', r.stock_in; end if;
  if r.stock_out <> 120 then raise exception 'FAIL D5.5: stock out is % (a transfer must not count)', r.stock_out; end if;
  if (select sum(s.stock_in) from public.stock_movement_series(12) as s where s.month <> r.month) <> 0 then
    raise exception 'FAIL D5.6: earlier months are not zero';
  end if;
  reset role;
end $$;
-- D6 recent activity: newest first, limited, and only what the caller may read.
do $$
declare
  v_n int;
  v_first record;
begin
  set local role authenticated;
  perform pg_temp.act_as('da500000-0000-4000-8000-00000000a001');
  select count(*) into v_n from public.recent_stock_activity(3);
  if v_n <> 3 then raise exception 'FAIL D6.1: % rows for a limit of 3', v_n; end if;
  select count(*) into v_n from public.recent_stock_activity(1000);
  if v_n > 50 then raise exception 'FAIL D6.2: limit above 50 was honoured (% rows)', v_n; end if;
  perform pg_temp.act_as('da500000-0000-4000-8000-00000000a004');
  if exists (select 1 from public.recent_stock_activity(50) as a where a.location_name <> 'Store two') then
    raise exception 'FAIL D6.3: a scoped user sees another location';
  end if;
  perform pg_temp.act_as('da500000-0000-4000-8000-00000000a003');
  if exists (select 1 from public.recent_stock_activity(50)) then
    raise exception 'FAIL D6.4: a billing user reads stock movements';
  end if;
  perform pg_temp.act_as('da500000-0000-4000-8000-00000000b001');
  if exists (select 1 from public.recent_stock_activity(50)) then
    raise exception 'FAIL D6.5: another tenant sees these movements';
  end if;
  if (select products from public.dashboard_kpis()) <> 0 then
    raise exception 'FAIL D6.6: another tenant counts these products';
  end if;
  reset role;
  set local role anon;
  begin
    perform public.recent_stock_activity(3);
    raise exception 'FAIL D6.7: anon may call recent_stock_activity';
  exception when insufficient_privilege then null;
  end;
  reset role;
end $$;
rollback;
