-- =============================================================================
-- Availability checks (migration 20270116000000_item_availability.sql): search_sellable_items.elsewhere and
-- item_availability. Run after every migration, with psql -v ON_ERROR_STOP=1. One transaction, ends with ROLLBACK.
-- Failure convention: 'FAIL <id>: <reason>'.
--
-- Fixtures, tenant av-a: owner-a (Admin), scoped-a (bills.create, only Market store), quoter-a (quotes.create only),
-- audit-a (Auditor: no bills.create or quotes.create). Tenant av-b has owner-b.
-- Locations: Main store (oldest), Market store, Depot (warehouse), Closed (store, inactive, holds stock).
-- Bolt: Main 10, Market 4, Closed 6. Nut: Main 0 (out everywhere).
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
  v_scoped uuid;
  v_quoter uuid;
begin
  insert into public.tenants (slug, name) values ('av-a', 'Av A') returning id into v_a;
  update public.tenant_subscriptions set plan_code = 'standard' where tenant_id = v_a;
  insert into public.tenants (slug, name) values ('av-b', 'Av B') returning id into v_b;
  insert into auth.users (id, email) values
    ('a2220000-0000-4000-8000-00000000a001', 'owner-a@example.invalid'),
    ('a2220000-0000-4000-8000-00000000a002', 'scoped-a@example.invalid'),
    ('a2220000-0000-4000-8000-00000000a003', 'quoter-a@example.invalid'),
    ('a2220000-0000-4000-8000-00000000a004', 'audit-a@example.invalid'),
    ('a2220000-0000-4000-8000-00000000b001', 'owner-b@example.invalid');
  insert into public.roles (tenant_id, name, description) values (v_a, 'Scoped cashier', 'Test: bills.') returning id into v_scoped;
  insert into public.role_permissions (tenant_id, role_id, permission_code) values (v_a, v_scoped, 'bills.create');
  insert into public.roles (tenant_id, name, description) values (v_a, 'Quoter', 'Test: quotes only.') returning id into v_quoter;
  insert into public.role_permissions (tenant_id, role_id, permission_code) values (v_a, v_quoter, 'quotes.create');
  insert into public.users (id, tenant_id, email, full_name, role_id)
  select x.id::uuid, x.tenant, x.email, x.full_name, r.id
    from (values
      ('a2220000-0000-4000-8000-00000000a001', v_a, 'owner-a@example.invalid', 'Owner A', 'Admin'),
      ('a2220000-0000-4000-8000-00000000a002', v_a, 'scoped-a@example.invalid', 'Scoped A', 'Scoped cashier'),
      ('a2220000-0000-4000-8000-00000000a003', v_a, 'quoter-a@example.invalid', 'Quoter A', 'Quoter'),
      ('a2220000-0000-4000-8000-00000000a004', v_a, 'audit-a@example.invalid', 'Audit A', 'Auditor'),
      ('a2220000-0000-4000-8000-00000000b001', v_b, 'owner-b@example.invalid', 'Owner B', 'Admin')
    ) as x (id, tenant, email, full_name, role_name)
    join public.roles as r on r.tenant_id = x.tenant and r.name = x.role_name;
end $$;
do $$
declare
  v_pc uuid;
  v_main uuid;
  v_market uuid;
  v_depot uuid;
  v_closed uuid;
  v_bolt uuid;
  v_nut uuid;
  v_other uuid;
begin
  set local role authenticated;
  perform pg_temp.act_as('a2220000-0000-4000-8000-00000000a001');
  select u.id into v_pc from public.product_units as u where u.symbol = 'pc';
  select l.id into v_main from public.locations as l order by l.created_at limit 1;
  insert into public.locations (name, kind, created_at) values ('Market store', 'store', now() + interval '1 minute') returning id into v_market;
  insert into public.locations (name, kind, created_at) values ('Depot', 'warehouse', now() + interval '2 minutes') returning id into v_depot;
  insert into public.locations (name, kind, created_at) values ('Closed', 'store', now() + interval '3 minutes') returning id into v_closed;
  v_bolt := public.save_variant(null, 'Bolt', null, 'BT-1', '8 mm', v_pc, 10, 40, 50, 60, false, 0);
  perform public.set_stock(v_bolt, v_market, 4, null, 'Count');
  perform public.set_stock(v_bolt, v_closed, 6, null, 'Count');
  v_nut := public.save_variant(null, 'Nut', null, 'NT-1', 'M8', v_pc, 0, 2, 4, 5, false, 0);
  perform public.set_user_locations('a2220000-0000-4000-8000-00000000a002', false, array[v_market]);
  reset role;
  -- The app refuses to switch off a stocked location, so the fixture skips that guard to test the filter.
  set local session_replication_role = replica;
  update public.locations set is_active = false where id = v_closed;
  set local session_replication_role = origin;
  set local role authenticated;
  perform pg_temp.act_as('a2220000-0000-4000-8000-00000000b001');
  v_other := public.save_variant(null, 'Other bolt', null, 'OB-1', '8 mm', (select u.id from public.product_units as u where u.symbol = 'pc'), 5, 1, 2, 3, false, 0);
  reset role;
  perform set_config('fx.main', v_main::text, true);
  perform set_config('fx.market', v_market::text, true);
  perform set_config('fx.depot', v_depot::text, true);
  perform set_config('fx.bolt', v_bolt::text, true);
  perform set_config('fx.nut', v_nut::text, true);
  perform set_config('fx.other', v_other::text, true);
end $$;
-- V1 the counter lookup counts stock at the caller's other active locations.
do $$
declare
  r record;
begin
  set local role authenticated;
  perform pg_temp.act_as('a2220000-0000-4000-8000-00000000a001');
  select * into r from public.search_sellable_items(pg_temp.fx('depot'), 'Bolt', 5);
  if r.available <> 0 or r.elsewhere <> 14 then
    raise exception 'FAIL V1.1: at the Depot the bolt shows % here and % elsewhere, expected 0 and 14 (the inactive store is left out)', r.available, r.elsewhere;
  end if;
  select * into r from public.search_sellable_items(pg_temp.fx('main'), 'Bolt', 5);
  if r.available <> 10 or r.elsewhere <> 4 then
    raise exception 'FAIL V1.2: at the Main store the bolt shows % here and % elsewhere, expected 10 and 4', r.available, r.elsewhere;
  end if;
  select * into r from public.search_sellable_items(pg_temp.fx('main'), 'Nut', 5);
  if r.available <> 0 or r.elsewhere <> 0 then
    raise exception 'FAIL V1.3: an item out everywhere shows % here and % elsewhere', r.available, r.elsewhere;
  end if;
  reset role;
end $$;
-- V2 a person scoped to one store never learns the stock of another.
do $$
declare
  r record;
begin
  set local role authenticated;
  perform pg_temp.act_as('a2220000-0000-4000-8000-00000000a002');
  select * into r from public.search_sellable_items(pg_temp.fx('market'), 'Bolt', 5);
  if r.available <> 4 or r.elsewhere <> 0 then
    raise exception 'FAIL V2.1: the scoped cashier sees % here and % elsewhere, expected 4 and 0', r.available, r.elsewhere;
  end if;
  if (select count(*) from public.item_availability(pg_temp.fx('bolt'))) <> 1
     or (select location_name from public.item_availability(pg_temp.fx('bolt'))) <> 'Market store' then
    raise exception 'FAIL V2.2: the scoped cashier sees stock outside their store';
  end if;
  reset role;
end $$;
-- V3 where one item is in stock: biggest first, active locations only, quantities as counted.
do $$
declare
  v_names text;
  v_qty text;
begin
  set local role authenticated;
  perform pg_temp.act_as('a2220000-0000-4000-8000-00000000a001');
  select string_agg(location_name, ',' order by quantity desc, location_name), string_agg(quantity::text, ',' order by quantity desc, location_name)
    into v_names, v_qty from public.item_availability(pg_temp.fx('bolt'));
  if v_names <> 'Main store,Market store' or v_qty <> '10.000,4.000' and v_qty <> '10,4' and v_qty <> '10.00,4.00' then
    raise exception 'FAIL V3.1: the bolt is listed at % with %', v_names, v_qty;
  end if;
  if (select kind from public.item_availability(pg_temp.fx('bolt')) order by quantity desc limit 1) <> 'store' then
    raise exception 'FAIL V3.2: the kind is wrong';
  end if;
  if exists (select 1 from public.item_availability(pg_temp.fx('nut'))) then
    raise exception 'FAIL V3.3: an item out everywhere lists a location';
  end if;
  reset role;
end $$;
-- V4 who may ask, and about whose items.
do $$
begin
  set local role authenticated;
  perform pg_temp.act_as('a2220000-0000-4000-8000-00000000a003');
  if (select count(*) from public.item_availability(pg_temp.fx('bolt'))) <> 2 then
    raise exception 'FAIL V4.1: a person who can only quote cannot see where an item is';
  end if;
  perform pg_temp.act_as('a2220000-0000-4000-8000-00000000a004');
  perform pg_temp.expect_fail('V4.2', format($q$select * from public.item_availability(%L)$q$, pg_temp.fx('bolt')), 'You are not allowed to create bills.');
  perform pg_temp.act_as('a2220000-0000-4000-8000-00000000a001');
  perform pg_temp.expect_fail('V4.3', format($q$select * from public.item_availability(%L)$q$, pg_temp.fx('other')), 'That item was not found.');
  perform pg_temp.act_as(null);
  perform pg_temp.expect_fail('V4.4', format($q$select * from public.item_availability(%L)$q$, pg_temp.fx('bolt')), 'You are not allowed to create bills.');
  reset role;
end $$;
rollback;
