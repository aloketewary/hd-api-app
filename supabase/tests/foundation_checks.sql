-- =============================================================================
-- Foundation checks: the permission catalog and role seeds (F1), plan limits on users and stores (F2),
-- which stores and warehouses a person may use (F3), and buy price hidden from people without products.cost.view (F4).
--
-- Run after every file in supabase/migrations/ has run, and after tenant_checks.sql. Like tenant_checks.sql, it runs in
-- one transaction and ends with ROLLBACK, so it leaves no data behind. Do not run it on a project that real customers use.
--
-- Session simulation: as tenant_checks.sql. Fixture users sign in as the authenticated role with their own id.
-- Failure convention: each check raises 'FAIL <id>: <reason>' and stops the run.
-- With psql, add -v ON_ERROR_STOP=1 so the rollback after a failure does not hide the error.
--
-- Fixtures:
--   found-a (standard plan, then trial, standard, unlimited as the groups need):
--     owner-a (Admin), clerk-a (Stock clerk: products and stock, no cost), warehouse-a (Warehouse),
--     accountant-a (Accountant), auditor-a (Auditor), scoped-a (Stock clerk, limited to Store two),
--     nowhere-a (Stock clerk, no locations at all)
--   found-b (trial): owner-b (Admin)
-- Every store is inserted with an explicit created_at. now() is the same for the whole transaction, and the
-- oldest-location rule (default location for opening stock) needs a clear order: Main store is the oldest.
-- =============================================================================
begin;

-- Test helper: act as a user (or as nobody). Lives in pg_temp, so it disappears with the transaction.
create function pg_temp.act_as(p_user text) returns void language plpgsql as $$
begin
  perform set_config('request.jwt.claims',
    case when p_user is null then '{}' else json_build_object('sub', p_user)::text end, true);
end $$;

-- Fixtures, written as the database owner (which bypasses row level security).
do $$
declare
  v_a uuid;
  v_b uuid;
  v_clerk uuid;
begin
  insert into public.tenants (slug, name) values ('found-a', 'Found A') returning id into v_a;
  update public.tenant_subscriptions set plan_code = 'standard' where tenant_id = v_a;
  insert into public.tenants (slug, name) values ('found-b', 'Found B') returning id into v_b;

  insert into auth.users (id, email) values
    ('f0d00000-0000-4000-8000-00000000a001', 'owner-a@example.invalid'),
    ('f0d00000-0000-4000-8000-00000000a002', 'clerk-a@example.invalid'),
    ('f0d00000-0000-4000-8000-00000000a003', 'warehouse-a@example.invalid'),
    ('f0d00000-0000-4000-8000-00000000a004', 'accountant-a@example.invalid'),
    ('f0d00000-0000-4000-8000-00000000a005', 'auditor-a@example.invalid'),
    ('f0d00000-0000-4000-8000-00000000a006', 'scoped-a@example.invalid'),
    ('f0d00000-0000-4000-8000-00000000a007', 'nowhere-a@example.invalid'),
    ('f0d00000-0000-4000-8000-00000000b001', 'owner-b@example.invalid');

  insert into public.roles (tenant_id, name, description)
  values (v_a, 'Stock clerk', 'Test role: products and stock, no cost.')
  returning id into v_clerk;
  insert into public.role_permissions (tenant_id, role_id, permission_code) values
    (v_a, v_clerk, 'products.view'), (v_a, v_clerk, 'products.manage'),
    (v_a, v_clerk, 'stock.view'), (v_a, v_clerk, 'stock.manage');

  insert into public.users (id, tenant_id, email, full_name, role_id)
  select x.id::uuid, x.tenant, x.email, x.full_name, r.id
    from (values
      ('f0d00000-0000-4000-8000-00000000a001', v_a, 'owner-a@example.invalid', 'Owner A', 'Admin'),
      ('f0d00000-0000-4000-8000-00000000a002', v_a, 'clerk-a@example.invalid', 'Clerk A', 'Stock clerk'),
      ('f0d00000-0000-4000-8000-00000000a003', v_a, 'warehouse-a@example.invalid', 'Warehouse A', 'Warehouse'),
      ('f0d00000-0000-4000-8000-00000000a004', v_a, 'accountant-a@example.invalid', 'Accountant A', 'Accountant'),
      ('f0d00000-0000-4000-8000-00000000a005', v_a, 'auditor-a@example.invalid', 'Auditor A', 'Auditor'),
      ('f0d00000-0000-4000-8000-00000000a006', v_a, 'scoped-a@example.invalid', 'Scoped A', 'Stock clerk'),
      ('f0d00000-0000-4000-8000-00000000a007', v_a, 'nowhere-a@example.invalid', 'Nowhere A', 'Stock clerk'),
      ('f0d00000-0000-4000-8000-00000000b001', v_b, 'owner-b@example.invalid', 'Owner B', 'Admin')
    ) as x (id, tenant, email, full_name, role_name)
    join public.roles as r on r.tenant_id = x.tenant and r.name = x.role_name;
end $$;

-- -----------------------------------------------------------------------------
-- Group F1: permission catalog and role seeds.
-- -----------------------------------------------------------------------------
do $$
declare
  v_a uuid := (select id from public.tenants where slug = 'found-a');
  v_b uuid := (select id from public.tenants where slug = 'found-b');
  v_catalog text[] := array[
    'bills.create', 'bills.view', 'bills.void', 'discounts.apply', 'discounts.override', 'khata.collect', 'khata.view',
    'locations.manage', 'parties.manage', 'products.cost.view', 'products.manage', 'products.view',
    'quotes.approve', 'quotes.create', 'referrals.manage', 'referrals.view', 'reports.margin.view',
    'roles.manage', 'settings.manage', 'stock.manage', 'stock.view', 'users.manage'];
  v_row record;
begin
  -- F1.1 the catalog holds exactly the 22 keys of the plan.
  if (select array_agg(p.code order by p.code collate "C") from public.permissions as p) is distinct from v_catalog then
    raise exception 'FAIL F1.1: permission catalog is %', (select array_agg(p.code order by p.code collate "C") from public.permissions as p);
  end if;

  -- F1.2 every new tenant starts with the seven seeded roles, and never with Manager or Staff.
  if (select array_agg(r.name order by r.name collate "C") from public.roles as r
       where r.tenant_id = v_a and r.name <> 'Stock clerk')
     is distinct from array['Accountant', 'Admin', 'Auditor', 'Billing', 'Sales', 'Store Manager', 'Warehouse'] then
    raise exception 'FAIL F1.2: found-a seeded roles are %', (select array_agg(r.name order by r.name collate "C") from public.roles as r where r.tenant_id = v_a);
  end if;
  if (select array_agg(r.name order by r.name collate "C") from public.roles as r
       where r.tenant_id = v_b)
     is distinct from array['Accountant', 'Admin', 'Auditor', 'Billing', 'Sales', 'Store Manager', 'Warehouse'] then
    raise exception 'FAIL F1.2: found-b seeded roles are wrong';
  end if;
  if exists (select 1 from public.roles as r where r.name in ('Manager', 'Staff')) then
    raise exception 'FAIL F1.2: Manager or Staff is still seeded';
  end if;

  -- F1.3 each seeded role holds exactly its list.
  for v_row in
    select x.role_name, x.codes
      from (values
        ('Store Manager', array['bills.create', 'bills.view', 'bills.void', 'discounts.apply', 'discounts.override', 'khata.collect',
          'khata.view', 'parties.manage', 'products.manage', 'products.view', 'quotes.approve', 'quotes.create',
          'referrals.manage', 'referrals.view', 'stock.manage', 'stock.view']::text[]),
        ('Billing', array['bills.create', 'bills.view', 'discounts.apply', 'khata.collect', 'khata.view', 'parties.manage',
          'products.view', 'quotes.create']::text[]),
        ('Sales', array['discounts.apply', 'parties.manage', 'products.view', 'quotes.create', 'stock.view']::text[]),
        ('Warehouse', array['products.view', 'stock.manage', 'stock.view']::text[]),
        ('Accountant', array['bills.view', 'khata.collect', 'khata.view', 'products.cost.view', 'products.view', 'referrals.manage',
          'referrals.view', 'reports.margin.view']::text[]),
        ('Auditor', array['bills.view', 'khata.view', 'products.cost.view', 'products.view', 'referrals.view', 'reports.margin.view',
          'stock.view']::text[])
      ) as x (role_name, codes)
  loop
    if (select array_agg(rp.permission_code order by rp.permission_code collate "C")
          from public.role_permissions as rp
          join public.roles as r on r.id = rp.role_id
         where r.tenant_id = v_a and r.name = v_row.role_name) is distinct from v_row.codes then
      raise exception 'FAIL F1.3: % holds the wrong permissions', v_row.role_name;
    end if;
  end loop;

  -- F1.4 Admin holds every key of the catalog.
  if (select array_agg(rp.permission_code order by rp.permission_code collate "C")
        from public.role_permissions as rp
        join public.roles as r on r.id = rp.role_id
       where r.tenant_id = v_a and r.name = 'Admin') is distinct from v_catalog then
    raise exception 'FAIL F1.4: Admin does not hold every permission';
  end if;

  -- F1.5 Auditor holds only read keys.
  if exists (select 1 from public.role_permissions as rp join public.roles as r on r.id = rp.role_id
              where r.tenant_id = v_a and r.name = 'Auditor' and rp.permission_code not like '%.view') then
    raise exception 'FAIL F1.5: Auditor holds a key that is not a view key';
  end if;

  -- F1.6 every system role in the database holds every key (what the migration backfill guarantees).
  if exists (select 1 from public.roles as r
              where r.is_system
                and (select count(*) from public.role_permissions as rp where rp.role_id = r.id)
                    <> (select count(*) from public.permissions)) then
    raise exception 'FAIL F1.6: a system role lacks some permission';
  end if;

  -- F1.7 only Admin, Accountant and Auditor hold products.cost.view in found-a. The custom Stock clerk does not.
  if (select array_agg(r.name order by r.name collate "C")
        from public.role_permissions as rp
        join public.roles as r on r.id = rp.role_id
       where rp.permission_code = 'products.cost.view' and r.tenant_id = v_a)
     is distinct from array['Accountant', 'Admin', 'Auditor'] then
    raise exception 'FAIL F1.7: products.cost.view is held by the wrong roles';
  end if;
end $$;

-- -----------------------------------------------------------------------------
-- Group F2: plan limits. Users count every row of the workspace, disabled included. Stores count kind = store, active or not.
-- -----------------------------------------------------------------------------
do $$
declare
  v_a uuid := (select id from public.tenants where slug = 'found-a');
  v_b uuid := (select id from public.tenants where slug = 'found-b');
  v_wh_b uuid := (select id from public.roles where tenant_id = (select id from public.tenants where slug = 'found-b') and name = 'Warehouse');
  v_limit_text constant text := 'This workspace has reached its plan limit of 5 users. Ask the platform admin to change the plan.';
  v_max_users integer;
  v_max_stores integer;
  v_n bigint;
begin
  -- F2.1 the plan rows: trial 5 users and 1 store, standard 25 and 5, unlimited with no limit.
  select p.max_users, p.max_stores into v_max_users, v_max_stores from public.plans as p where p.code = 'trial';
  if v_max_users is distinct from 5 or v_max_stores is distinct from 1 then raise exception 'FAIL F2.1: trial is (%, %)', v_max_users, v_max_stores; end if;
  select p.max_users, p.max_stores into v_max_users, v_max_stores from public.plans as p where p.code = 'standard';
  if v_max_users is distinct from 25 or v_max_stores is distinct from 5 then raise exception 'FAIL F2.1: standard is (%, %)', v_max_users, v_max_stores; end if;
  select p.max_users, p.max_stores into v_max_users, v_max_stores from public.plans as p where p.code = 'unlimited';
  if v_max_users is not null or v_max_stores is not null then raise exception 'FAIL F2.1: unlimited has a limit'; end if;

  -- F2.2 found-b is on trial with one user. Four more fill it to 5. A sixth is refused with the plan sentence.
  insert into auth.users (id, email) values
    ('f0d00000-0000-4000-8000-00000000b002', 'b2@example.invalid'),
    ('f0d00000-0000-4000-8000-00000000b003', 'b3@example.invalid'),
    ('f0d00000-0000-4000-8000-00000000b004', 'b4@example.invalid'),
    ('f0d00000-0000-4000-8000-00000000b005', 'b5@example.invalid');
  insert into public.users (id, tenant_id, email, full_name, role_id)
  values
    ('f0d00000-0000-4000-8000-00000000b002', v_b, 'b2@example.invalid', 'B Two', v_wh_b),
    ('f0d00000-0000-4000-8000-00000000b003', v_b, 'b3@example.invalid', 'B Three', v_wh_b),
    ('f0d00000-0000-4000-8000-00000000b004', v_b, 'b4@example.invalid', 'B Four', v_wh_b),
    ('f0d00000-0000-4000-8000-00000000b005', v_b, 'b5@example.invalid', 'B Five', v_wh_b);
  if (select count(*) from public.users where tenant_id = v_b) <> 5 then raise exception 'FAIL F2.2: found-b does not hold 5 users'; end if;
  begin
    insert into auth.users (id, email) values ('f0d00000-0000-4000-8000-00000000b006', 'b6@example.invalid');
    insert into public.users (id, tenant_id, email, full_name, role_id)
    values ('f0d00000-0000-4000-8000-00000000b006', v_b, 'b6@example.invalid', 'B Six', v_wh_b);
    raise exception 'FAIL F2.2: a sixth user was accepted on trial';
  exception when raise_exception then
    if sqlerrm <> v_limit_text then raise; end if;
  end;

  -- F2.3 the create-user check says the same before any invitation goes out.
  if public.member_request_problem('f0d00000-0000-4000-8000-00000000b001', v_wh_b) is distinct from v_limit_text then
    raise exception 'FAIL F2.3: member_request_problem did not report the limit';
  end if;

  -- F2.4 a disabled user still counts, so the limit still holds.
  update public.users set enabled = false where id = 'f0d00000-0000-4000-8000-00000000b002';
  begin
    insert into auth.users (id, email) values ('f0d00000-0000-4000-8000-00000000b006', 'b6@example.invalid');
    insert into public.users (id, tenant_id, email, full_name, role_id)
    values ('f0d00000-0000-4000-8000-00000000b006', v_b, 'b6@example.invalid', 'B Six', v_wh_b);
    raise exception 'FAIL F2.4: a disabled user stopped counting';
  exception when raise_exception then
    if sqlerrm <> v_limit_text then raise; end if;
  end;

  -- F2.5 create_member, the path the Edge Function uses, refuses at the limit with the same sentence.
  insert into auth.users (id, email) values ('f0d00000-0000-4000-8000-00000000b007', 'b7@example.invalid');
  begin
    perform public.create_member('f0d00000-0000-4000-8000-00000000b001', 'f0d00000-0000-4000-8000-00000000b007',
                                 'b7@example.invalid', 'B Seven', v_wh_b);
    raise exception 'FAIL F2.5: create_member added a user past the limit';
  exception when raise_exception then
    if sqlerrm <> v_limit_text then raise; end if;
  end;

  -- F2.6 unlimited: no limit in the check, and the sixth user inserts.
  update tenant_subscriptions set plan_code = 'unlimited' where tenant_id = v_b;
  if public.member_request_problem('f0d00000-0000-4000-8000-00000000b001', v_wh_b) is not null then
    raise exception 'FAIL F2.6: unlimited still reports a limit';
  end if;
  insert into auth.users (id, email) values ('f0d00000-0000-4000-8000-00000000b006', 'b6@example.invalid');
  insert into public.users (id, tenant_id, email, full_name, role_id)
  values ('f0d00000-0000-4000-8000-00000000b006', v_b, 'b6@example.invalid', 'B Six', v_wh_b);
  if (select count(*) from public.users where tenant_id = v_b) <> 6 then raise exception 'FAIL F2.6: unlimited did not add the sixth user'; end if;

  -- F2.7 stores on trial (1 store), warehouses do not count. found-a starts on standard.
  insert into public.locations (tenant_id, name, kind, created_at)
  values (v_a, 'Store two', 'store', now() + interval '1 minute'), (v_a, 'Depot', 'warehouse', now() + interval '2 minutes');
  update tenant_subscriptions set plan_code = 'trial' where tenant_id = v_a;
  begin
    insert into public.locations (tenant_id, name, kind, created_at) values (v_a, 'Store three', 'store', now() + interval '3 minutes');
    raise exception 'FAIL F2.7: a second store was accepted on trial';
  exception when raise_exception then
    if sqlerrm not like 'Your plan allows 1 store(s).%' then raise; end if;
  end;
  insert into public.locations (tenant_id, name, kind, created_at) values (v_a, 'Depot two', 'warehouse', now() + interval '4 minutes');
  -- F2.7b a warehouse edited into a store counts too: on trial it is refused. Keeping kind warehouse is allowed.
  begin
    update public.locations set kind = 'store' where tenant_id = v_a and name = 'Depot';
    raise exception 'FAIL F2.7: a warehouse became a store on trial';
  exception when raise_exception then
    if sqlerrm not like 'Your plan allows 1 store(s).%' then raise; end if;
  end;
  update public.locations set kind = 'warehouse' where tenant_id = v_a and name = 'Depot';

  -- F2.8 standard: five stores. A sixth is refused, and so is one after a store is deactivated (inactive stores count).
  update tenant_subscriptions set plan_code = 'standard' where tenant_id = v_a;
  insert into public.locations (tenant_id, name, kind, created_at) values
    (v_a, 'Store three', 'store', now() + interval '3 minutes'),
    (v_a, 'Store four', 'store', now() + interval '5 minutes'),
    (v_a, 'Store five', 'store', now() + interval '6 minutes');
  begin
    insert into public.locations (tenant_id, name, kind, created_at) values (v_a, 'Store six', 'store', now() + interval '7 minutes');
    raise exception 'FAIL F2.8: a sixth store was accepted on standard';
  exception when raise_exception then
    if sqlerrm not like 'Your plan allows 5 store(s).%' then raise; end if;
  end;
  update public.locations set is_active = false where tenant_id = v_a and name = 'Store two';
  begin
    insert into public.locations (tenant_id, name, kind, created_at) values (v_a, 'Store six', 'store', now() + interval '7 minutes');
    raise exception 'FAIL F2.8: deactivating a store made room for another';
  exception when raise_exception then
    if sqlerrm not like 'Your plan allows 5 store(s).%' then raise; end if;
  end;
  -- F2.8b the same edit on standard: Store two is inactive and still counts, so Depot cannot become a sixth store.
  begin
    update public.locations set kind = 'store' where tenant_id = v_a and name = 'Depot';
    raise exception 'FAIL F2.8: a warehouse became a store past the standard limit';
  exception when raise_exception then
    if sqlerrm not like 'Your plan allows 5 store(s).%' then raise; end if;
  end;

  -- F2.9 reactivate Store two, then unlimited: the sixth store goes in.
  update public.locations set is_active = true where tenant_id = v_a and name = 'Store two';
  update tenant_subscriptions set plan_code = 'unlimited' where tenant_id = v_a;
  insert into public.locations (tenant_id, name, kind, created_at) values (v_a, 'Store six', 'store', now() + interval '7 minutes');
  select count(*) into v_n from public.locations where tenant_id = v_a and kind = 'store';
  if v_n <> 6 then raise exception 'FAIL F2.9: unlimited holds % stores, expected 6', v_n; end if;

  -- F2.10 a new workspace with no plan given starts on trial.
  insert into public.tenants (slug, name) values ('found-c', 'Found C');
  if (select s.plan_code from public.tenant_subscriptions as s join public.tenants as t on t.id = s.tenant_id
       where t.slug = 'found-c') <> 'trial' then
    raise exception 'FAIL F2.10: a new workspace did not start on trial';
  end if;
end $$;

-- -----------------------------------------------------------------------------
-- Group F3: which stores and warehouses a person may use, for reads and for writes.
-- found-a is unlimited now. Main store is the oldest location, Store two is the second.
-- -----------------------------------------------------------------------------
do $$
declare
  v_a uuid := (select id from public.tenants where slug = 'found-a');
  v_b uuid := (select id from public.tenants where slug = 'found-b');
  v_main uuid := (select id from public.locations where tenant_id = v_a and name = 'Main store');
  v_store2 uuid := (select id from public.locations where tenant_id = v_a and name = 'Store two');
  v_main_b uuid := (select id from public.locations where tenant_id = v_b and name = 'Main store');
  v_unit uuid := (select id from public.product_units where tenant_id = v_a and symbol = 'pc');
  v_bolt uuid;
  v_washer uuid;
  v_throwaway uuid;
  v_throwaway2 uuid;
  v_bolt_product uuid;
  v_lead_role uuid;
  v_clerk_role uuid;
  v_seen bigint;
  v_qty numeric;
  v_row record;
begin
  -- Setup as owner-a: Bolt with opening stock 10 (lands at Main, the oldest location), then 7 counted at Store two.
  set local role authenticated;
  perform pg_temp.act_as('f0d00000-0000-4000-8000-00000000a001');
  v_bolt := public.save_variant(null, 'Bolt', null, 'BT-1', '8 mm', v_unit, 10, 40, 50, 60, false, 0);
  perform public.set_stock(v_bolt, v_store2, 7, null, 'Count');
  reset role;
  if (select quantity from public.stock_levels where variant_id = v_bolt and location_id = v_main) <> 10 then
    raise exception 'FAIL F3.0: opening stock did not land at Main store';
  end if;

  -- F3.1 owner-a limits scoped-a to Store two. scoped-a reads back its own flag and location.
  set local role authenticated;
  perform pg_temp.act_as('f0d00000-0000-4000-8000-00000000a001');
  perform public.set_user_locations('f0d00000-0000-4000-8000-00000000a006', false, array[v_store2]);
  reset role;
  if (select u.all_locations from public.users as u where u.id = 'f0d00000-0000-4000-8000-00000000a006') is distinct from false then
    raise exception 'FAIL F3.1: all_locations was not cleared';
  end if;
  set local role authenticated;
  perform pg_temp.act_as('f0d00000-0000-4000-8000-00000000a006');
  if (select u.all_locations from public.users as u where u.id = auth.uid()) is distinct from false then
    raise exception 'FAIL F3.1: scoped-a cannot read its own flag';
  end if;
  reset role;
  if (select count(*) from public.user_locations where user_id = 'f0d00000-0000-4000-8000-00000000a006' and location_id = v_store2) <> 1
     or (select count(*) from public.user_locations where user_id = 'f0d00000-0000-4000-8000-00000000a006') <> 1 then
    raise exception 'FAIL F3.1: scoped-a does not have exactly Store two';
  end if;

  -- F3.2 a person without users.manage cannot change locations.
  set local role authenticated;
  perform pg_temp.act_as('f0d00000-0000-4000-8000-00000000a006');
  begin
    perform public.set_user_locations('f0d00000-0000-4000-8000-00000000a003', true, null);
    raise exception 'FAIL F3.2: a stock clerk changed another person''s locations';
  exception when raise_exception then
    if sqlerrm <> 'You are not allowed to change people.' then raise; end if;
  end;
  reset role;

  -- F3.3 nobody changes their own locations.
  set local role authenticated;
  perform pg_temp.act_as('f0d00000-0000-4000-8000-00000000a001');
  begin
    perform public.set_user_locations('f0d00000-0000-4000-8000-00000000a001', false, array[v_store2]);
    raise exception 'FAIL F3.3: owner-a changed its own locations';
  exception when raise_exception then
    if sqlerrm <> 'You cannot change your own locations.' then raise; end if;
  end;

  -- F3.4 a location of another workspace is refused with a foreign key error, and nothing changes.
  begin
    perform public.set_user_locations('f0d00000-0000-4000-8000-00000000a006', false, array[v_main_b]);
    raise exception 'FAIL F3.4: a location of another workspace was accepted';
  exception when foreign_key_violation then
    null;
  end;
  reset role;
  if (select count(*) from public.user_locations where user_id = 'f0d00000-0000-4000-8000-00000000a006' and location_id = v_store2) <> 1 then
    raise exception 'FAIL F3.4: a refused change still altered scoped-a';
  end if;

  -- F3.5 an empty list clears every location. nowhere-a ends up with none.
  set local role authenticated;
  perform pg_temp.act_as('f0d00000-0000-4000-8000-00000000a001');
  perform public.set_user_locations('f0d00000-0000-4000-8000-00000000a007', false, '{}'::uuid[]);
  reset role;
  if (select count(*) from public.user_locations where user_id = 'f0d00000-0000-4000-8000-00000000a007') <> 0
     or (select u.all_locations from public.users as u where u.id = 'f0d00000-0000-4000-8000-00000000a007') is distinct from false then
    raise exception 'FAIL F3.5: nowhere-a still has locations';
  end if;

  -- F3.6 stock levels: scoped-a sees Store two only.
  set local role authenticated;
  perform pg_temp.act_as('f0d00000-0000-4000-8000-00000000a006');
  select count(*) into v_seen from public.stock_levels where location_id = v_main;
  if v_seen <> 0 then raise exception 'FAIL F3.6: scoped-a reads % stock rows at Main store', v_seen; end if;
  select count(*) into v_seen from public.stock_levels where location_id = v_store2;
  if v_seen < 1 then raise exception 'FAIL F3.6: scoped-a cannot read Store two stock'; end if;

  -- F3.7 movements: the same split.
  select count(*) into v_seen from public.stock_movements where location_id = v_main;
  if v_seen <> 0 then raise exception 'FAIL F3.7: scoped-a reads % movements at Main store', v_seen; end if;
  select count(*) into v_seen from public.stock_movements where location_id = v_store2;
  if v_seen < 1 then raise exception 'FAIL F3.7: scoped-a cannot read Store two movements'; end if;

  -- F3.8 the stock list has no Main store row.
  if exists (select 1 from public.list_stock('', null, 'all', 200, 0) as r where r.location_id = v_main) then
    raise exception 'FAIL F3.8: list_stock shows a Main store row to scoped-a';
  end if;
  if not exists (select 1 from public.list_stock('', null, 'all', 200, 0) as r where r.location_id = v_store2 and r.variant_id = v_bolt) then
    raise exception 'FAIL F3.8: list_stock hides Store two from scoped-a';
  end if;

  -- F3.9 the dashboard counts one location for scoped-a.
  if (select s.locations from public.stock_summary() as s) <> 1 then
    raise exception 'FAIL F3.9: stock_summary counts % locations for scoped-a, expected 1', (select s.locations from public.stock_summary() as s);
  end if;

  -- F3.10 the access helper answers per location.
  if public.has_location_access(v_main) or not public.has_location_access(v_store2) then
    raise exception 'FAIL F3.10: has_location_access is wrong for scoped-a';
  end if;

  -- F3.11 counting: Main store is refused with the access sentence, Store two works.
  begin
    perform public.set_stock(v_bolt, v_main, 5);
    raise exception 'FAIL F3.11: scoped-a counted stock at Main store';
  exception when raise_exception then
    if sqlerrm <> 'You do not have access to that location.' then raise; end if;
  end;
  if public.set_stock(v_bolt, v_store2, 9) <> 9 then raise exception 'FAIL F3.11: scoped-a could not count Store two'; end if;

  -- F3.12 transfers touching Main store are refused in either direction.
  begin
    perform public.transfer_stock(v_bolt, v_main, v_store2, 1);
    raise exception 'FAIL F3.12: scoped-a moved stock out of Main store';
  exception when raise_exception then
    if sqlerrm <> 'You do not have access to that location.' then raise; end if;
  end;
  begin
    perform public.transfer_stock(v_bolt, v_store2, v_main, 1);
    raise exception 'FAIL F3.12: scoped-a moved stock into Main store';
  exception when raise_exception then
    if sqlerrm <> 'You do not have access to that location.' then raise; end if;
  end;

  -- F3.13 a new variant with stock goes to Store two, the only location scoped-a may use.
  v_washer := public.save_variant(null, 'Washer', null, 'WS-1', '', v_unit, 3, 1, 1, 2, false, 0);
  reset role;
  if (select quantity from public.stock_levels where variant_id = v_washer and location_id = v_store2) <> 3 then
    raise exception 'FAIL F3.13: opening stock did not land at Store two';
  end if;
  if exists (select 1 from public.stock_levels where variant_id = v_washer and location_id = v_main) then
    raise exception 'FAIL F3.13: opening stock landed at Main store';
  end if;

  -- F3.14 nowhere-a has no location: stock above zero is refused, zero is accepted with no stock row.
  set local role authenticated;
  perform pg_temp.act_as('f0d00000-0000-4000-8000-00000000a007');
  begin
    perform public.save_variant(null, 'Gasket', null, 'GK-1', '', v_unit, 2, 1, 1, 2, false, 0);
    raise exception 'FAIL F3.14: stock was entered with no location to hold it';
  exception when raise_exception then
    if sqlerrm <> 'Add a store or warehouse before entering stock.' then raise; end if;
  end;
  perform public.save_variant(null, 'Spacer', null, 'SP-1', '', v_unit, 0, 1, 1, 2, false, 0);
  reset role;
  if exists (select 1 from public.stock_levels as s join public.product_variants as v on v.id = s.variant_id where v.code = 'SP-1') then
    raise exception 'FAIL F3.14: a zero-stock variant got a stock row';
  end if;

  -- F3.15 owner-a, with every location, sees both rows of Bolt.
  set local role authenticated;
  perform pg_temp.act_as('f0d00000-0000-4000-8000-00000000a001');
  select count(*) into v_seen from public.stock_levels where variant_id = v_bolt;
  if v_seen <> 2 then raise exception 'FAIL F3.15: owner-a sees % rows of Bolt, expected 2', v_seen; end if;
  reset role;

  -- F3.16 another workspace reads none of found-a's stock and has no access to its locations.
  set local role authenticated;
  perform pg_temp.act_as('f0d00000-0000-4000-8000-00000000b001');
  select count(*) into v_seen from public.stock_levels where location_id = v_main;
  if v_seen <> 0 then raise exception 'FAIL F3.16: found-b reads % stock rows of found-a', v_seen; end if;
  if public.has_location_access(v_main) then raise exception 'FAIL F3.16: found-b has access to a found-a location'; end if;
  reset role;

  -- F3.17 all locations again: scoped-a sees Main store rows.
  set local role authenticated;
  perform pg_temp.act_as('f0d00000-0000-4000-8000-00000000a001');
  perform public.set_user_locations('f0d00000-0000-4000-8000-00000000a006', true, null);
  reset role;
  set local role authenticated;
  perform pg_temp.act_as('f0d00000-0000-4000-8000-00000000a006');
  select count(*) into v_seen from public.stock_levels where location_id = v_main;
  if v_seen < 1 then raise exception 'FAIL F3.17: scoped-a still cannot see Main store after all locations was restored'; end if;
  reset role;

  -- F3.18 delete_variant refuses a variant with stock at a location the caller cannot use. scoped-a is limited to
  -- Store two again. Bolt has 10 at Main store, so the delete is refused and the Main row survives.
  set local role authenticated;
  perform pg_temp.act_as('f0d00000-0000-4000-8000-00000000a001');
  perform public.set_user_locations('f0d00000-0000-4000-8000-00000000a006', false, array[v_store2]);
  reset role;
  set local role authenticated;
  perform pg_temp.act_as('f0d00000-0000-4000-8000-00000000a006');
  begin
    perform public.delete_variant(v_bolt);
    raise exception 'FAIL F3.18: scoped-a deleted a variant with stock at Main store';
  exception when raise_exception then
    if sqlerrm <> 'This variant has stock or history at a location you cannot change. Ask someone with access to that location.' then raise; end if;
  end;
  reset role;
  if not exists (select 1 from public.stock_levels where variant_id = v_bolt and location_id = v_main and quantity = 10) then
    raise exception 'FAIL F3.18: the refused delete removed the Main store stock of Bolt';
  end if;

  -- F3.19 scoped-a deletes Washer, which has stock and movements at Store two only.
  set local role authenticated;
  perform pg_temp.act_as('f0d00000-0000-4000-8000-00000000a006');
  if not public.delete_variant(v_washer) then raise exception 'FAIL F3.19: scoped-a could not delete Washer, which has stock at Store two only'; end if;
  reset role;

  -- F3.20 owner-a deletes a throwaway variant with rows at both locations: 1 at Main store, then 2 at Store two.
  set local role authenticated;
  perform pg_temp.act_as('f0d00000-0000-4000-8000-00000000a001');
  v_throwaway := public.save_variant(null, 'Throwaway', null, 'TW-1', '', v_unit, 1, 1, 1, 2, false, 0);
  perform public.set_stock(v_throwaway, v_store2, 2, null, 'Count');
  if not public.delete_variant(v_throwaway) then raise exception 'FAIL F3.20: owner-a could not delete a variant with stock at both locations'; end if;
  reset role;
  if exists (select 1 from public.stock_levels where variant_id = v_throwaway)
     or exists (select 1 from public.stock_movements where variant_id = v_throwaway) then
    raise exception 'FAIL F3.20: the deleted variant left stock rows behind';
  end if;

  -- F3.21 a direct delete (no RPC) cannot remove stock at a location the caller cannot use. scoped-a is still limited
  -- to Store two. Deleting Bolt, or its product (which cascades to Bolt), is refused, and the Main row survives.
  select product_id into v_bolt_product from public.product_variants where id = v_bolt;
  set local role authenticated;
  perform pg_temp.act_as('f0d00000-0000-4000-8000-00000000a006');
  begin
    delete from public.product_variants where id = v_bolt;
    raise exception 'FAIL F3.21: scoped-a deleted Bolt with a direct delete';
  exception when raise_exception then
    if sqlerrm <> 'This variant has stock or history at a location you cannot change. Ask someone with access to that location.' then raise; end if;
  end;
  begin
    delete from public.products where id = v_bolt_product;
    raise exception 'FAIL F3.21: scoped-a deleted the product of Bolt with a direct delete';
  exception when raise_exception then
    if sqlerrm <> 'This variant has stock or history at a location you cannot change. Ask someone with access to that location.' then raise; end if;
  end;
  reset role;
  if not exists (select 1 from public.stock_levels where variant_id = v_bolt and location_id = v_main and quantity = 10) then
    raise exception 'FAIL F3.21: a direct delete removed the Main store stock of Bolt';
  end if;

  -- F3.22 owner-a has every location, so a direct delete of a variant with rows at both locations works and leaves no rows.
  set local role authenticated;
  perform pg_temp.act_as('f0d00000-0000-4000-8000-00000000a001');
  v_throwaway2 := public.save_variant(null, 'Throwaway two', null, 'TW-2', '', v_unit, 1, 1, 1, 2, false, 0);
  perform public.set_stock(v_throwaway2, v_store2, 2, null, 'Count');
  delete from public.product_variants where id = v_throwaway2;
  reset role;
  if exists (select 1 from public.product_variants where id = v_throwaway2)
     or exists (select 1 from public.stock_levels where variant_id = v_throwaway2)
     or exists (select 1 from public.stock_movements where variant_id = v_throwaway2) then
    raise exception 'FAIL F3.22: a direct delete by owner-a did not remove the variant and its rows';
  end if;

  -- F3.23 a person limited to some locations cannot widen access. lead-a holds users.manage and every permission of
  -- Stock clerk, and is limited to Store two. A scoped caller cannot grant all locations, Main store, or a new person
  -- with more than its own locations. An unscoped caller still creates a person with all locations.
  insert into auth.users (id, email) values
    ('f0d00000-0000-4000-8000-00000000a008', 'lead-a@example.invalid'),
    ('f0d00000-0000-4000-8000-00000000a009', 'new-a@example.invalid'),
    ('f0d00000-0000-4000-8000-00000000a00a', 'new-owner-a@example.invalid');
  insert into public.roles (tenant_id, name, description) values (v_a, 'People lead', 'Test role: people and stock, limited.')
  returning id into v_lead_role;
  select r.id into v_clerk_role from public.roles as r where r.tenant_id = v_a and r.name = 'Stock clerk';
  insert into public.role_permissions (tenant_id, role_id, permission_code) values
    (v_a, v_lead_role, 'users.manage'), (v_a, v_lead_role, 'products.view'), (v_a, v_lead_role, 'products.manage'),
    (v_a, v_lead_role, 'stock.view'), (v_a, v_lead_role, 'stock.manage');
  insert into public.users (id, tenant_id, email, full_name, role_id, all_locations)
  values ('f0d00000-0000-4000-8000-00000000a008', v_a, 'lead-a@example.invalid', 'Lead A', v_lead_role, false);
  insert into public.user_locations (tenant_id, user_id, location_id)
  values (v_a, 'f0d00000-0000-4000-8000-00000000a008', v_store2);
  set local role authenticated;
  perform pg_temp.act_as('f0d00000-0000-4000-8000-00000000a008');
  begin
    perform public.set_user_locations('f0d00000-0000-4000-8000-00000000a006', true, null);
    raise exception 'FAIL F3.23: a scoped person granted all locations';
  exception when raise_exception then
    if sqlerrm <> 'You can only give access to locations you have.' then raise; end if;
  end;
  begin
    perform public.set_user_locations('f0d00000-0000-4000-8000-00000000a006', false, array[v_main]);
    raise exception 'FAIL F3.23: a scoped person granted Main store';
  exception when raise_exception then
    if sqlerrm <> 'You can only give access to locations you have.' then raise; end if;
  end;
  perform public.set_user_locations('f0d00000-0000-4000-8000-00000000a006', false, array[v_store2]);
  reset role;
  if (select count(*) from public.user_locations as ul where ul.user_id = 'f0d00000-0000-4000-8000-00000000a006' and ul.location_id = v_store2) <> 1
     or (select count(*) from public.user_locations as ul where ul.user_id = 'f0d00000-0000-4000-8000-00000000a006') <> 1 then
    raise exception 'FAIL F3.23: scoped-a does not hold exactly Store two after the allowed grant';
  end if;
  -- The scoped caller creates a person: the new person gets the caller's scope, Store two only.
  perform public.create_member('f0d00000-0000-4000-8000-00000000a008', 'f0d00000-0000-4000-8000-00000000a009',
    'new-a@example.invalid', 'New A', v_clerk_role);
  if (select u.all_locations from public.users as u where u.id = 'f0d00000-0000-4000-8000-00000000a009') is distinct from false then
    raise exception 'FAIL F3.23: a person added by a scoped caller has all locations';
  end if;
  if not exists (select 1 from public.user_locations as ul where ul.user_id = 'f0d00000-0000-4000-8000-00000000a009' and ul.location_id = v_store2)
     or (select count(*) from public.user_locations as ul where ul.user_id = 'f0d00000-0000-4000-8000-00000000a009') <> 1 then
    raise exception 'FAIL F3.23: a person added by a scoped caller does not hold exactly Store two';
  end if;
  -- The unscoped owner creates a person: all locations, as before.
  perform public.create_member('f0d00000-0000-4000-8000-00000000a001', 'f0d00000-0000-4000-8000-00000000a00a',
    'new-owner-a@example.invalid', 'New Owner A', v_clerk_role);
  if (select u.all_locations from public.users as u where u.id = 'f0d00000-0000-4000-8000-00000000a00a') is distinct from true then
    raise exception 'FAIL F3.23: a person added by an unscoped caller lost all locations';
  end if;
  -- Give scoped-a every location again, as the groups below expect.
  set local role authenticated;
  perform pg_temp.act_as('f0d00000-0000-4000-8000-00000000a001');
  perform public.set_user_locations('f0d00000-0000-4000-8000-00000000a006', true, null);
  reset role;
end $$;

-- -----------------------------------------------------------------------------
-- Group F3b: an invitation names the locations, and the database checks them with the user row (create_member).
-- Uses owner-a (unscoped) and lead-a (limited to Store two) from F3.23.
do $$
declare
  v_a uuid;
  v_main uuid;
  v_store2 uuid;
  v_role uuid;
begin
  select u.tenant_id into v_a from public.users as u where u.id = 'f0d00000-0000-4000-8000-00000000a001';
  select l.id into v_main from public.locations as l where l.tenant_id = v_a and l.name = 'Main store';
  select l.id into v_store2 from public.locations as l where l.tenant_id = v_a and l.name = 'Store two';
  select r.id into v_role from public.roles as r where r.tenant_id = v_a and r.name = 'Stock clerk';
  insert into auth.users (id, email) values
    ('f0d00000-0000-4000-8000-00000000c001', 'inv1-a@example.invalid'),
    ('f0d00000-0000-4000-8000-00000000c002', 'inv2-a@example.invalid'),
    ('f0d00000-0000-4000-8000-00000000c003', 'inv3-a@example.invalid'),
    ('f0d00000-0000-4000-8000-00000000c004', 'inv4-a@example.invalid'),
    ('f0d00000-0000-4000-8000-00000000c005', 'inv5-a@example.invalid');
  -- F3b.1 the unscoped owner invites a person with one location: exactly that one, not all.
  perform public.create_member('f0d00000-0000-4000-8000-00000000a001', 'f0d00000-0000-4000-8000-00000000c001',
    'inv1-a@example.invalid', 'Inv 1', v_role, false, array[v_store2, v_store2]);
  if (select u.all_locations from public.users as u where u.id = 'f0d00000-0000-4000-8000-00000000c001') is distinct from false
     or (select count(*) from public.user_locations as ul where ul.user_id = 'f0d00000-0000-4000-8000-00000000c001') <> 1
     or not exists (select 1 from public.user_locations as ul where ul.user_id = 'f0d00000-0000-4000-8000-00000000c001' and ul.location_id = v_store2) then
    raise exception 'FAIL F3b.1: the invited person does not hold exactly Store two';
  end if;
  -- F3b.2 the owner invites a person with all locations, and one with two named locations.
  perform public.create_member('f0d00000-0000-4000-8000-00000000a001', 'f0d00000-0000-4000-8000-00000000c002',
    'inv2-a@example.invalid', 'Inv 2', v_role, true, null);
  if (select u.all_locations from public.users as u where u.id = 'f0d00000-0000-4000-8000-00000000c002') is distinct from true then
    raise exception 'FAIL F3b.2: all locations was not kept';
  end if;
  perform public.create_member('f0d00000-0000-4000-8000-00000000a001', 'f0d00000-0000-4000-8000-00000000c003',
    'inv3-a@example.invalid', 'Inv 3', v_role, false, array[v_main, v_store2]);
  if (select count(*) from public.user_locations as ul where ul.user_id = 'f0d00000-0000-4000-8000-00000000c003') <> 2 then
    raise exception 'FAIL F3b.2: the person invited with two locations does not hold both';
  end if;
  -- F3b.3 none chosen is refused, and so is a location of another workspace.
  begin
    perform public.create_member('f0d00000-0000-4000-8000-00000000a001', 'f0d00000-0000-4000-8000-00000000c004',
      'inv4-a@example.invalid', 'Inv 4', v_role, false, '{}'::uuid[]);
    raise exception 'FAIL F3b.3: invited with no location and not all';
  exception when raise_exception then
    if sqlerrm <> 'Choose at least one location, or give access to all locations.' then raise; end if;
  end;
  begin
    perform public.create_member('f0d00000-0000-4000-8000-00000000a001', 'f0d00000-0000-4000-8000-00000000c004',
      'inv4-a@example.invalid', 'Inv 4', v_role, false, array['f0d00000-0000-4000-8000-0000000000ff'::uuid]);
    raise exception 'FAIL F3b.3: invited to a location that is not in the workspace';
  exception when raise_exception then
    if sqlerrm <> 'That location is not in this workspace.' then raise; end if;
  end;
  if exists (select 1 from public.users as u where u.id = 'f0d00000-0000-4000-8000-00000000c004') then
    raise exception 'FAIL F3b.3: a refused invitation left a user row';
  end if;
  -- F3b.4 a scoped inviter cannot grant all locations or a location they lack, but can grant their own.
  begin
    perform public.create_member('f0d00000-0000-4000-8000-00000000a008', 'f0d00000-0000-4000-8000-00000000c005',
      'inv5-a@example.invalid', 'Inv 5', v_role, true, null);
    raise exception 'FAIL F3b.4: a scoped inviter granted all locations';
  exception when raise_exception then
    if sqlerrm <> 'You can only give access to locations you have.' then raise; end if;
  end;
  begin
    perform public.create_member('f0d00000-0000-4000-8000-00000000a008', 'f0d00000-0000-4000-8000-00000000c005',
      'inv5-a@example.invalid', 'Inv 5', v_role, false, array[v_main]);
    raise exception 'FAIL F3b.4: a scoped inviter granted Main store';
  exception when raise_exception then
    if sqlerrm <> 'You can only give access to locations you have.' then raise; end if;
  end;
  perform public.create_member('f0d00000-0000-4000-8000-00000000a008', 'f0d00000-0000-4000-8000-00000000c005',
    'inv5-a@example.invalid', 'Inv 5', v_role, false, array[v_store2]);
  if (select count(*) from public.user_locations as ul where ul.user_id = 'f0d00000-0000-4000-8000-00000000c005' and ul.location_id = v_store2) <> 1 then
    raise exception 'FAIL F3b.4: the scoped inviter could not grant its own location';
  end if;
end $$;
-- -----------------------------------------------------------------------------
-- Group F6: workspace preferences are checked in the database, and the public lookup carries the time zone.
do $$
declare
  v_a uuid;
  v_ok boolean;
begin
  select u.tenant_id into v_a from public.users as u where u.id = 'f0d00000-0000-4000-8000-00000000a001';
  -- F6.1 the values the Settings page writes are accepted, and an unknown key is left free.
  insert into public.configs (tenant_id, used_for, key, value) values
    (v_a, 'PREFERENCE', 'DATE_FORMAT', 'dmy'), (v_a, 'PREFERENCE', 'TIME_FORMAT', '24h'),
    (v_a, 'PREFERENCE', 'NUMBER_FORMAT', 'indian'), (v_a, 'PREFERENCE', 'CURRENCY_SYMBOL', '₹'),
    (v_a, 'PREFERENCE', 'QUOTE_VALID_DAYS', '15'), (v_a, 'PREFERENCE', 'BILL_FOOTER', 'Visit again'),
    (v_a, 'PREFERENCE', 'SOMETHING_ELSE', 'anything');
  -- F6.2 values outside the choices are refused.
  v_ok := true;
  begin insert into public.configs (tenant_id, used_for, key, value) values (v_a, 'PREFERENCE', 'DATE_FORMAT', 'banana'); v_ok := false;
  exception when check_violation then null; end;
  if not v_ok then raise exception 'FAIL F6.2: a bad date format was stored'; end if;
  begin insert into public.configs (tenant_id, used_for, key, value) values (v_a, 'PREFERENCE', 'TIME_FORMAT', '36h'); v_ok := false;
  exception when check_violation then null; end;
  if not v_ok then raise exception 'FAIL F6.2: a bad time format was stored'; end if;
  begin insert into public.configs (tenant_id, used_for, key, value) values (v_a, 'PREFERENCE', 'QUOTE_VALID_DAYS', '9'); v_ok := false;
  exception when check_violation then null; end;
  if not v_ok then raise exception 'FAIL F6.2: a validity the screen does not offer was stored'; end if;
  begin insert into public.configs (tenant_id, used_for, key, value) values (v_a, 'PREFERENCE', 'CURRENCY_SYMBOL', 'toolong'); v_ok := false;
  exception when check_violation then null; end;
  if not v_ok then raise exception 'FAIL F6.2: a six character currency symbol was stored'; end if;
  begin insert into public.configs (tenant_id, used_for, key, value) values (v_a, 'PREFERENCE', 'BILL_FOOTER', repeat('x', 201)); v_ok := false;
  exception when check_violation then null; end;
  if not v_ok then raise exception 'FAIL F6.2: a footer over 200 characters was stored'; end if;
  -- F6.3 the public lookup returns the time zone and the preferences.
  if (select public.get_tenant('found-a') ->> 'timezone') is distinct from (select t.timezone from public.tenants as t where t.id = v_a) then
    raise exception 'FAIL F6.3: get_tenant does not return the time zone';
  end if;
  if not exists (
    select 1 from jsonb_array_elements(public.get_tenant('found-a') -> 'branding') as e
     where e ->> 'key' = 'DATE_FORMAT' and e ->> 'value' = 'dmy' and e ->> 'usedFor' = 'PREFERENCE'
  ) then
    raise exception 'FAIL F6.3: get_tenant does not return the preferences';
  end if;
end $$;
-- -----------------------------------------------------------------------------
-- Group F4: buy price (cost) is hidden from anyone without products.cost.view, and the catalog still works.
-- Bolt (found-a) has buy 40. Washer (found-b) is added here with buy 12.
-- -----------------------------------------------------------------------------
do $$
declare
  v_a uuid := (select id from public.tenants where slug = 'found-a');
  v_b uuid := (select id from public.tenants where slug = 'found-b');
  v_bolt uuid := (select id from public.product_variants where tenant_id = v_a and code = 'BT-1');
  v_unit_b uuid;
  v_washer_b uuid;
  v_n int;
  v_text text;
  v_cost numeric;
begin
  -- Setup as owner-b: a found-b variant with buy 12, to check that costs do not cross workspaces.
  v_unit_b := (select id from public.product_units where tenant_id = v_b and symbol = 'pc');
  set local role authenticated;
  perform pg_temp.act_as('f0d00000-0000-4000-8000-00000000b001');
  v_washer_b := public.save_variant(null, 'Washer', null, 'WB-1', '', v_unit_b, 0, 12, 15, 20, false, 0);
  reset role;

  -- F4.1 direct read of buy_price is refused for the warehouse role.
  set local role authenticated;
  perform pg_temp.act_as('f0d00000-0000-4000-8000-00000000a003');
  begin
    perform v.buy_price from public.product_variants as v;
    raise exception 'FAIL F4.1: warehouse read buy_price directly';
  exception when insufficient_privilege then null;
  end;

  -- F4.2 select * is refused too, because it includes buy_price.
  begin
    execute 'select * from public.product_variants';
    raise exception 'FAIL F4.2: warehouse read every column with select *';
  exception when insufficient_privilege then null;
  end;

  -- F4.3 the other columns still read.
  perform v.id, v.name, v.selling_price from public.product_variants as v;

  -- F4.4 the list works without cost, and its signature has no buy_price.
  select count(*) into v_n from public.list_variants('Bolt', 25, 0);
  if v_n <> 1 then raise exception 'FAIL F4.4: list_variants returned % rows for Bolt, expected 1', v_n; end if;
  v_text := pg_get_function_result('public.list_variants(text,integer,integer)'::regprocedure);
  if position('buy_price' in v_text) > 0 then raise exception 'FAIL F4.4: list_variants still returns buy_price'; end if;

  -- F4.5 the cost function refuses the warehouse role.
  begin
    perform * from public.get_variant_costs(array[v_bolt]);
    raise exception 'FAIL F4.5: warehouse read a cost through get_variant_costs';
  exception when raise_exception then
    if sqlerrm <> 'You are not allowed to see cost prices.' then raise; end if;
  end;
  reset role;

  -- F4.6 anonymous callers cannot reach the cost function at all.
  set local role anon;
  perform pg_temp.act_as(null);
  begin
    perform * from public.get_variant_costs(array[v_bolt]);
    raise exception 'FAIL F4.6: anon reached get_variant_costs';
  exception when insufficient_privilege then null;
  end;
  reset role;

  -- F4.7 the accountant gets the cost of its own workspace only: Bolt, not the found-b Washer.
  set local role authenticated;
  perform pg_temp.act_as('f0d00000-0000-4000-8000-00000000a004');
  select count(*), min(c.buy_price) into v_n, v_cost from public.get_variant_costs(array[v_bolt, v_washer_b]) as c;
  if v_n <> 1 or v_cost <> 40 then raise exception 'FAIL F4.7: accountant got % cost rows (value %), expected 1 row of 40', v_n, v_cost; end if;
  reset role;

  -- F4.8 a stock clerk (products.manage, no cost) saves Bolt with buy 99: the stored 40 stays.
  -- A new variant it saves with buy 99 is stored at 0.
  set local role authenticated;
  perform pg_temp.act_as('f0d00000-0000-4000-8000-00000000a002');
  perform public.save_variant(v_bolt, 'Bolt', null, 'BT-1', '8 mm', (select unit_id from public.product_variants where id = v_bolt), 10, 99, 50, 60, false, 0);
  perform public.save_variant(null, 'Nut', null, 'NT-1', '', (select unit_id from public.product_variants where id = v_bolt), 0, 99, 1, 2, false, 0);
  reset role;
  if (select buy_price from public.product_variants where id = v_bolt) <> 40 then raise exception 'FAIL F4.8: a save without cost changed the stored buy price'; end if;
  if (select buy_price from public.product_variants where code = 'NT-1') <> 0 then raise exception 'FAIL F4.8: a new variant saved without cost kept a buy price'; end if;

  -- F4.9 the owner (who may see cost) saves Bolt with buy 55, and it is stored.
  set local role authenticated;
  perform pg_temp.act_as('f0d00000-0000-4000-8000-00000000a001');
  perform public.save_variant(v_bolt, 'Bolt', null, 'BT-1', '8 mm', (select unit_id from public.product_variants where id = v_bolt), 10, 55, 50, 60, false, 0);
  reset role;
  if (select buy_price from public.product_variants where id = v_bolt) <> 55 then raise exception 'FAIL F4.9: owner save did not store buy 55'; end if;

  -- F4.10 an update that does not return buy_price works for the stock clerk. An update that returns every column is refused.
  set local role authenticated;
  perform pg_temp.act_as('f0d00000-0000-4000-8000-00000000a002');
  execute 'update public.product_variants set is_active = false where id = $1 returning id' using v_bolt;
  get diagnostics v_n = row_count;
  if v_n <> 1 then raise exception 'FAIL F4.10: stock clerk could not deactivate Bolt without cost'; end if;
  begin
    execute 'update public.product_variants set is_active = true where id = $1 returning *' using v_bolt;
    raise exception 'FAIL F4.10: an update returning every column worked without cost';
  exception when insufficient_privilege then null;
  end;
  reset role;
  update public.product_variants set is_active = true where id = v_bolt;

  -- F4.11 a filter on buy_price is refused for the stock clerk.
  set local role authenticated;
  perform pg_temp.act_as('f0d00000-0000-4000-8000-00000000a002');
  begin
    perform v.id from public.product_variants as v where v.buy_price > 0;
    raise exception 'FAIL F4.11: stock clerk filtered on buy_price';
  exception when insufficient_privilege then null;
  end;

  -- F4.12 an import row with a buy price, from a stock clerk, stores 0 for a new product.
  perform public.import_products('[{"row": 2, "product": "Pin", "code": "PN-1", "variant": "5 mm", "unit": "pc", "stock": 0, "buyPrice": 77, "wholesalePrice": 1, "sellingPrice": 2, "onSale": false, "salePrice": 0}]'::jsonb);
  reset role;
  if (select buy_price from public.product_variants where code = 'PN-1') <> 0 then raise exception 'FAIL F4.12: an import without cost stored a buy price'; end if;

  -- F4.13 the catalog still lists for a role without cost, and a product manager without cost still saves.
  set local role authenticated;
  perform pg_temp.act_as('f0d00000-0000-4000-8000-00000000a002');
  select count(*) into v_n from public.list_variants('', 200, 0);
  if v_n < 1 then raise exception 'FAIL F4.13: stock clerk lists no variants'; end if;
  perform pg_temp.act_as('f0d00000-0000-4000-8000-00000000a003');
  select count(*) into v_n from public.list_variants('', 200, 0);
  if v_n < 1 then raise exception 'FAIL F4.13: warehouse lists no variants'; end if;
  begin
    perform public.save_variant(v_bolt, 'Bolt', null, 'BT-1', '8 mm', (select unit_id from public.product_variants where id = v_bolt), 10, 1, 50, 60, false, 0);
    raise exception 'FAIL F4.13: warehouse saved a variant without products.manage';
  exception when raise_exception then
    if sqlerrm <> 'You are not allowed to change products.' then raise; end if;
  end;
  reset role;
end $$;

rollback;
