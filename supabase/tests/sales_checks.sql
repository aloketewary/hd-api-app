-- =============================================================================
-- Sales metric checks (migration 20270106000000_sales_metrics.sql): sales_summary, sales_series, top_products.
-- Run after every migration, with psql -v ON_ERROR_STOP=1. One transaction, ends with ROLLBACK.
-- Failure convention: 'FAIL <id>: <reason>'.
--
-- Fixtures, tenant sal-a (standard plan): owner-a (Admin), counter-a (Billing), audit-a (Auditor: bills.view),
-- blank-a (custom role with no billing permission), scoped-a (bills.create, only Market store). Tenant sal-b: owner-b.
-- Catalog: Bolt (60, no tax), Nut (5, no tax). Stock 1000 of each at Main store and Market store.
-- Bills (all paid unless noted): today 3 at Main (Bolt x2 = 120 paid 120; Nut x10 = 50 paid 20 so 30 on credit;
-- Bolt x1 = 60 paid 60 and then voided), 1 at Market (Bolt x1 = 60 paid 60), and one made yesterday at Main (Nut x20 = 100).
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
  v_b uuid;
  v_blank uuid;
  v_scoped uuid;
begin
  insert into public.tenants (slug, name) values ('sal-a', 'Sal A') returning id into v_a;
  update public.tenant_subscriptions set plan_code = 'standard' where tenant_id = v_a;
  insert into public.tenants (slug, name) values ('sal-b', 'Sal B') returning id into v_b;
  insert into auth.users (id, email) values
    ('5a1e0000-0000-4000-8000-00000000a001', 'owner-a@example.invalid'),
    ('5a1e0000-0000-4000-8000-00000000a002', 'counter-a@example.invalid'),
    ('5a1e0000-0000-4000-8000-00000000a003', 'audit-a@example.invalid'),
    ('5a1e0000-0000-4000-8000-00000000a004', 'blank-a@example.invalid'),
    ('5a1e0000-0000-4000-8000-00000000a005', 'scoped-a@example.invalid'),
    ('5a1e0000-0000-4000-8000-00000000b001', 'owner-b@example.invalid');
  insert into public.roles (tenant_id, name, description) values (v_a, 'Blank', 'Test: nothing to do with bills.') returning id into v_blank;
  insert into public.role_permissions (tenant_id, role_id, permission_code) values (v_a, v_blank, 'products.view');
  insert into public.roles (tenant_id, name, description) values (v_a, 'Scoped cashier', 'Test: bills at one store.') returning id into v_scoped;
  insert into public.role_permissions (tenant_id, role_id, permission_code) values (v_a, v_scoped, 'bills.create');
  insert into public.users (id, tenant_id, email, full_name, role_id)
  select x.id::uuid, x.tenant, x.email, x.full_name, r.id
    from (values
      ('5a1e0000-0000-4000-8000-00000000a001', v_a, 'owner-a@example.invalid', 'Owner A', 'Admin'),
      ('5a1e0000-0000-4000-8000-00000000a002', v_a, 'counter-a@example.invalid', 'Counter A', 'Billing'),
      ('5a1e0000-0000-4000-8000-00000000a003', v_a, 'audit-a@example.invalid', 'Audit A', 'Auditor'),
      ('5a1e0000-0000-4000-8000-00000000a004', v_a, 'blank-a@example.invalid', 'Blank A', 'Blank'),
      ('5a1e0000-0000-4000-8000-00000000a005', v_a, 'scoped-a@example.invalid', 'Scoped A', 'Scoped cashier'),
      ('5a1e0000-0000-4000-8000-00000000b001', v_b, 'owner-b@example.invalid', 'Owner B', 'Admin')
    ) as x (id, tenant, email, full_name, role_name)
    join public.roles as r on r.tenant_id = x.tenant and r.name = x.role_name;
end $$;
do $$
declare
  v_pc uuid;
  v_main uuid;
  v_market uuid;
  v_bolt uuid;
  v_nut uuid;
  v_party uuid;
  v_void uuid;
  v_yesterday uuid;
begin
  set local role authenticated;
  perform pg_temp.act_as('5a1e0000-0000-4000-8000-00000000a001');
  select u.id into v_pc from public.product_units as u where u.symbol = 'pc';
  select l.id into v_main from public.locations as l order by l.created_at limit 1;
  insert into public.locations (name, kind, created_at) values ('Market store', 'store', now() + interval '1 minute') returning id into v_market;
  v_bolt := public.save_variant(null, 'Bolt', null, 'BT-1', '8 mm', v_pc, 1000, 40, 50, 60, false, 0);
  v_nut := public.save_variant(null, 'Nut', null, 'NT-1', 'M8', v_pc, 1000, 2, 4, 5, false, 0);
  perform public.set_stock(v_bolt, v_market, 1000, null, 'Count');
  perform public.set_stock(v_nut, v_market, 1000, null, 'Count');
  v_party := public.save_party(null, 'Regular customer', null, null, null, null, null, null, true, false, false);
  perform public.set_user_locations('5a1e0000-0000-4000-8000-00000000a005', false, array[v_market]);
  perform public.create_bill(gen_random_uuid(), v_main, null,
    jsonb_build_array(jsonb_build_object('variant_id', v_bolt, 'quantity', 2)), jsonb_build_array(jsonb_build_object('mode', 'cash', 'amount', 120)));
  perform public.create_bill(gen_random_uuid(), v_main, v_party,
    jsonb_build_array(jsonb_build_object('variant_id', v_nut, 'quantity', 10)), jsonb_build_array(jsonb_build_object('mode', 'cash', 'amount', 20)));
  v_void := public.create_bill(gen_random_uuid(), v_main, null,
    jsonb_build_array(jsonb_build_object('variant_id', v_bolt, 'quantity', 1)), jsonb_build_array(jsonb_build_object('mode', 'cash', 'amount', 60)));
  perform public.void_bill(v_void, 'Mistake');
  perform public.create_bill(gen_random_uuid(), v_market, null,
    jsonb_build_array(jsonb_build_object('variant_id', v_bolt, 'quantity', 1)), jsonb_build_array(jsonb_build_object('mode', 'upi', 'amount', 60)));
  v_yesterday := public.create_bill(gen_random_uuid(), v_main, null,
    jsonb_build_array(jsonb_build_object('variant_id', v_nut, 'quantity', 20)), jsonb_build_array(jsonb_build_object('mode', 'cash', 'amount', 100)));
  reset role;
  update public.bills set created_at = created_at - interval '1 day' where id = v_yesterday;
  perform set_config('fx.main', v_main::text, true);
  perform set_config('fx.market', v_market::text, true);
  perform set_config('fx.bolt', v_bolt::text, true);
  perform set_config('fx.nut', v_nut::text, true);
  perform set_config('fx.yesterday', v_yesterday::text, true);
end $$;
-- S1 the headline numbers for the owner (all locations).
do $$
declare
  r record;
begin
  set local role authenticated;
  perform pg_temp.act_as('5a1e0000-0000-4000-8000-00000000a001');
  select * into r from public.sales_summary();
  -- Today, final: Bolt x2 120 + Nut x10 50 + Market Bolt 60 = 230 in 3 bills; the voided 60 is left out.
  if r.bills_today <> 3 or r.sales_today <> 230 then raise exception 'FAIL S1.1: today is % bills / %', r.bills_today, r.sales_today; end if;
  if r.collected_today <> 200 then raise exception 'FAIL S1.2: collected today is %', r.collected_today; end if;
  if r.sales_yesterday <> 100 then raise exception 'FAIL S1.3: yesterday is %', r.sales_yesterday; end if;
  if r.credit_outstanding <> 30 then raise exception 'FAIL S1.4: credit outstanding is %', r.credit_outstanding; end if;
  reset role;
end $$;
-- S2 who sees what.
do $$
declare
  r record;
begin
  set local role authenticated;
  perform pg_temp.act_as('5a1e0000-0000-4000-8000-00000000a002');
  if (select sales_today from public.sales_summary()) <> 230 then raise exception 'FAIL S2.1: billing does not see the day'; end if;
  perform pg_temp.act_as('5a1e0000-0000-4000-8000-00000000a003');
  if (select sales_today from public.sales_summary()) <> 230 then raise exception 'FAIL S2.2: the auditor does not see the day'; end if;
  -- Scoped to Market store: only that store's bill.
  perform pg_temp.act_as('5a1e0000-0000-4000-8000-00000000a005');
  select * into r from public.sales_summary();
  if r.bills_today <> 1 or r.sales_today <> 60 or r.credit_outstanding <> 0 or r.sales_yesterday <> 0 then
    raise exception 'FAIL S2.3: scoped user sees % / % / % / %', r.bills_today, r.sales_today, r.credit_outstanding, r.sales_yesterday;
  end if;
  -- No billing permission: nothing. Another workspace: nothing.
  perform pg_temp.act_as('5a1e0000-0000-4000-8000-00000000a004');
  select * into r from public.sales_summary();
  if r.bills_today <> 0 or r.sales_today <> 0 or r.credit_outstanding <> 0 then raise exception 'FAIL S2.4: a person without billing access sees sales'; end if;
  if exists (select 1 from public.top_products()) or (select sum(sales) from public.sales_series(7)) <> 0 then raise exception 'FAIL S2.5: top products or series leaked'; end if;
  perform pg_temp.act_as('5a1e0000-0000-4000-8000-00000000b001');
  select * into r from public.sales_summary();
  if r.bills_today <> 0 or r.sales_today <> 0 or exists (select 1 from public.top_products()) then raise exception 'FAIL S2.6: another workspace sees these sales'; end if;
  reset role;
  set local role anon;
  perform pg_temp.expect_fail('S2.7', 'select * from public.sales_summary()', 'permission denied%');
  perform pg_temp.expect_fail('S2.8', 'select * from public.sales_series(7)', 'permission denied%');
  perform pg_temp.expect_fail('S2.9', 'select * from public.top_products()', 'permission denied%');
  reset role;
end $$;
-- S3 the daily series: the days asked for, today last, gaps filled with zero, void left out.
do $$
declare
  v_n int;
  r record;
  v_today date := (now() at time zone 'Asia/Kolkata')::date;
begin
  set local role authenticated;
  perform pg_temp.act_as('5a1e0000-0000-4000-8000-00000000a001');
  select count(*) into v_n from public.sales_series(7);
  if v_n <> 7 then raise exception 'FAIL S3.1: % days for a 7 day request', v_n; end if;
  if (select count(*) from public.sales_series(500)) <> 90 or (select count(*) from public.sales_series(0)) <> 1 then
    raise exception 'FAIL S3.2: the day count is not bounded to 1..90';
  end if;
  select * into r from public.sales_series(7) order by day desc limit 1;
  if r.day <> v_today or r.sales <> 230 or r.bills <> 3 then raise exception 'FAIL S3.3: today in the series is % / % / %', r.day, r.sales, r.bills; end if;
  select * into r from public.sales_series(7) where day = v_today - 1;
  if r.sales <> 100 or r.bills <> 1 then raise exception 'FAIL S3.4: yesterday in the series is % / %', r.sales, r.bills; end if;
  if (select sum(sales) from public.sales_series(7) where day < v_today - 1) <> 0 then raise exception 'FAIL S3.5: earlier days are not zero'; end if;
  -- A one day request is today only.
  if (select sales from public.sales_series(1)) <> 230 then raise exception 'FAIL S3.6: a one day series is wrong'; end if;
  reset role;
end $$;
-- S4 the time zone decides the day. A bill made at 00:30 IST belongs to that Indian day, not to the UTC day before.
do $$
declare
  v_today date := (now() at time zone 'Asia/Kolkata')::date;
  v_before numeric;
  v_after numeric;
begin
  set local role authenticated;
  perform pg_temp.act_as('5a1e0000-0000-4000-8000-00000000a001');
  select sales_today into v_before from public.sales_summary();
  reset role;
  update public.bills set created_at = (v_today::timestamp + interval '30 minutes') at time zone 'Asia/Kolkata' where id = pg_temp.fx('yesterday');
  set local role authenticated;
  perform pg_temp.act_as('5a1e0000-0000-4000-8000-00000000a001');
  select sales_today into v_after from public.sales_summary();
  if v_after <> v_before + 100 then raise exception 'FAIL S4.1: a bill at 00:30 IST is not counted today (% -> %)', v_before, v_after; end if;
  reset role;
  update public.tenants set timezone = 'Pacific/Kiritimati' where slug = 'sal-a';
  set local role authenticated;
  perform pg_temp.act_as('5a1e0000-0000-4000-8000-00000000a001');
  if (select day from public.sales_series(1)) <> (now() at time zone 'Pacific/Kiritimati')::date then raise exception 'FAIL S4.2: the series ignores the workspace time zone'; end if;
  reset role;
  update public.tenants set timezone = 'Asia/Kolkata' where slug = 'sal-a';
end $$;
-- S5 best sellers: by revenue, void left out, names from the bills, limits applied.
do $$
declare
  r record;
begin
  set local role authenticated;
  perform pg_temp.act_as('5a1e0000-0000-4000-8000-00000000a001');
  -- Last 30 days: Bolt 2 + 1 = 3 pc, revenue 180 in 2 bills. Nut 10 + 20 = 30 pc, revenue 150 in 2 bills. Voided Bolt left out.
  select * into r from public.top_products(30, 5) limit 1;
  if r.product_name <> 'Bolt' or r.variant_name <> '8 mm' or r.quantity <> 3 or r.revenue <> 180 or r.bills <> 2 or r.unit_symbol <> 'pc' then
    raise exception 'FAIL S5.1: first is %', r;
  end if;
  if (select string_agg(product_name, ',' order by revenue desc) from public.top_products(30, 5)) <> 'Bolt,Nut' then raise exception 'FAIL S5.2: ranking is wrong'; end if;
  if (select count(*) from public.top_products(30, 1)) <> 1 then raise exception 'FAIL S5.3: limit not honoured'; end if;
  -- Today only: the Nut bill of yesterday has moved to 00:30 IST today by S4, so today holds Nut x30.
  if (select quantity from public.top_products(1, 5) where product_name = 'Nut') <> 30 then raise exception 'FAIL S5.4: today-only quantity is wrong'; end if;
  -- A renamed product still shows the name on its latest bill.
  reset role;
  perform set_config('fx.stamp', 'x', true);
  update public.bill_items set product_name = 'Hex bolt' where variant_id = pg_temp.fx('bolt');
  set local role authenticated;
  perform pg_temp.act_as('5a1e0000-0000-4000-8000-00000000a001');
  if (select product_name from public.top_products(30, 5) where variant_id = pg_temp.fx('bolt')) <> 'Hex bolt' then raise exception 'FAIL S5.5: snapshot name not used'; end if;
  perform pg_temp.act_as('5a1e0000-0000-4000-8000-00000000a005');
  select * into r from public.top_products(30, 5);
  if r.bills <> 1 or r.quantity <> 1 or (select count(*) from public.top_products(30, 5)) <> 1 then raise exception 'FAIL S5.6: scoped user sees %', r; end if;
  reset role;
end $$;
rollback;
