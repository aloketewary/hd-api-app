-- =============================================================================
-- Tenant checks: isolation, editable roles and permissions, user rules, the product catalog,
-- public lookup, platform admin, logo storage, subscriptions and super admins.
--
-- Run after every file in supabase/migrations/ has run, in the Supabase SQL editor or with psql.
-- The whole script runs in one transaction and ends with ROLLBACK, so it leaves no data behind.
-- Do not run it on a project that real customers use: it takes locks on the tenant tables for the length of the run.
--
-- Session simulation: the checks set request.jwt.claims and switch to the anon or authenticated role.
-- Supabase reads that setting in auth.uid() and auth.jwt().
-- Failure convention: each check raises 'FAIL <id>: <reason>' and stops the run. A run with no error passed.
-- With psql, add -v ON_ERROR_STOP=1 so the rollback after a failure does not hide the error.
-- =============================================================================
begin;

-- Test helper: act as a user (or as nobody). Lives in pg_temp, so it disappears with the transaction.
create function pg_temp.act_as(p_user text) returns void language plpgsql as $$
begin
  perform set_config('request.jwt.claims',
    case when p_user is null then '{}' else json_build_object('sub', p_user)::text end, true);
end $$;

-- Fixtures, written as the database owner (which bypasses row level security). Creating a tenant seeds its roles
-- (Admin, Store Manager, Billing, Sales, Warehouse, Accountant, Auditor) and units, which is itself part of what these checks verify.
--   tenant a: admin-a, admin-a2 (Admin), mgr-a (Store Manager), staff-a (Warehouse)
--   tenant b: admin-b      tenant c (suspended): admin-c      platform admin: pa
do $$
declare
  v_a uuid;
  v_b uuid;
  v_c uuid;
  v_role uuid;
begin
  insert into public.tenants (slug, name) values ('check-a', 'Check A') returning id into v_a;
  insert into public.tenants (slug, name) values ('check-b', 'Check B') returning id into v_b;
  insert into public.tenants (slug, name, status) values ('check-c', 'Check C', 'suspended') returning id into v_c;

  insert into auth.users (id, email) values
    ('6f1e0000-0000-4000-8000-00000000000a', 'admin-a@example.invalid'),
    ('6f1e0000-0000-4000-8000-0000000000a2', 'admin-a2@example.invalid'),
    ('6f1e0000-0000-4000-8000-0000000000a3', 'mgr-a@example.invalid'),
    ('6f1e0000-0000-4000-8000-0000000000a1', 'staff-a@example.invalid'),
    ('6f1e0000-0000-4000-8000-00000000000b', 'admin-b@example.invalid'),
    ('6f1e0000-0000-4000-8000-0000000000b3', 'mgr-b@example.invalid'),
    ('6f1e0000-0000-4000-8000-00000000000c', 'admin-c@example.invalid'),
    ('6f1e0000-0000-4000-8000-0000000000f1', 'pa@example.invalid');

  insert into public.users (id, tenant_id, email, full_name, role_id)
  select x.id::uuid, x.tenant, x.email, x.full_name, r.id
    from (values
      ('6f1e0000-0000-4000-8000-00000000000a', v_a, 'admin-a@example.invalid', 'Admin A', 'Admin'),
      ('6f1e0000-0000-4000-8000-0000000000a2', v_a, 'admin-a2@example.invalid', 'Admin A2', 'Admin'),
      ('6f1e0000-0000-4000-8000-0000000000a3', v_a, 'mgr-a@example.invalid', 'Manager A', 'Store Manager'),
      ('6f1e0000-0000-4000-8000-0000000000a1', v_a, 'staff-a@example.invalid', 'Staff A', 'Warehouse'),
      ('6f1e0000-0000-4000-8000-00000000000b', v_b, 'admin-b@example.invalid', 'Admin B', 'Admin'),
      ('6f1e0000-0000-4000-8000-0000000000b3', v_b, 'mgr-b@example.invalid', 'Manager B', 'Store Manager'),
      ('6f1e0000-0000-4000-8000-00000000000c', v_c, 'admin-c@example.invalid', 'Admin C', 'Admin')
    ) as x (id, tenant, email, full_name, role_name)
    join public.roles as r on r.tenant_id = x.tenant and r.name = x.role_name;

  insert into public.configs (tenant_id, used_for, key, value) values
    (v_a, 'BRANDING', 'PRIMARY_COLOR', '#336699'),
    (v_a, 'INTEGRATION', 'API_SECRET', 'secret-a'),
    (v_a, 'PREFERENCE', 'CURRENCY', 'INR'),
    (v_b, 'BRANDING', 'PRIMARY_COLOR', '#aa0000');
  insert into public.configs (tenant_id, used_for, key, value, is_active) values (v_a, 'BRANDING', 'OLD_COLOR', '#000000', false);

  insert into public.platform_admins (user_id) values ('6f1e0000-0000-4000-8000-0000000000f1');
end $$;

-- -----------------------------------------------------------------------------
-- Group 1: what a new tenant starts with.
-- -----------------------------------------------------------------------------
do $$
declare
  v_a uuid := (select id from public.tenants where slug = 'check-a');
  v_all int := (select count(*) from public.permissions);
begin
  -- 1.1 seven roles, one of them the locked Admin role.
  if (select count(*) from public.roles where tenant_id = v_a) <> 7 then
    raise exception 'FAIL 1.1: a new tenant does not start with seven roles';
  end if;
  if (select count(*) from public.roles where tenant_id = v_a and is_system) <> 1 then
    raise exception 'FAIL 1.1: a new tenant needs exactly one system role';
  end if;
  -- 1.2 Admin holds every permission, Store Manager runs the store, Warehouse moves and counts stock only.
  if (select count(*) from public.role_permissions rp join public.roles r on r.id = rp.role_id
       where r.tenant_id = v_a and r.name = 'Admin') <> v_all then
    raise exception 'FAIL 1.2: Admin does not hold every permission';
  end if;
  if (select array_agg(rp.permission_code order by rp.permission_code) from public.role_permissions rp join public.roles r on r.id = rp.role_id
       where r.tenant_id = v_a and r.name = 'Store Manager') <> array['bills.create', 'bills.view', 'bills.void', 'discounts.apply', 'discounts.override', 'khata.collect', 'khata.view', 'parties.manage', 'products.manage', 'products.view', 'quotes.approve', 'quotes.create', 'referrals.manage', 'referrals.view', 'stock.manage', 'stock.view'] then
    raise exception 'FAIL 1.2: Store Manager starts with the wrong permissions';
  end if;
  if (select array_agg(rp.permission_code order by rp.permission_code) from public.role_permissions rp join public.roles r on r.id = rp.role_id
       where r.tenant_id = v_a and r.name = 'Warehouse') <> array['products.view', 'stock.manage', 'stock.view'] then
    raise exception 'FAIL 1.2: Warehouse starts with the wrong permissions';
  end if;
  -- 1.4 a new tenant starts with one active store to hold its stock.
  if (select count(*) from public.locations where tenant_id = v_a and is_active and kind = 'store') <> 1 then
    raise exception 'FAIL 1.4: a new tenant does not start with one store';
  end if;
  -- 1.3 starting units, with kilogram defined against gram.
  if (select count(*) from public.product_units where tenant_id = v_a) <> 5 then
    raise exception 'FAIL 1.3: a new tenant does not start with five units';
  end if;
  if not exists (select 1 from public.product_units k join public.product_units g on g.id = k.base_unit_id
                  where k.tenant_id = v_a and k.symbol = 'kg' and g.symbol = 'g' and k.factor = 1000) then
    raise exception 'FAIL 1.3: kilogram is not defined as 1000 grams';
  end if;
end $$;

-- -----------------------------------------------------------------------------
-- Group 2: tenant isolation.
-- -----------------------------------------------------------------------------
do $$
declare
  v_a uuid := (select id from public.tenants where slug = 'check-a');
  v_b uuid := (select id from public.tenants where slug = 'check-b');
  v_seen int;
  v_changed int;
  v_row public.configs%rowtype;
  v_b_manager uuid := (select id from public.roles where tenant_id = (select id from public.tenants where slug = 'check-b') and name = 'Store Manager');
begin
  -- 2.1 admin A sees only tenant A users, roles, units and configs.
  set local role authenticated;
  perform pg_temp.act_as('6f1e0000-0000-4000-8000-00000000000a');
  select count(*) into v_seen from public.users;
  if v_seen <> 4 then raise exception 'FAIL 2.1: admin A sees % users, expected 4', v_seen; end if;
  select count(*) into v_seen from public.users where tenant_id <> v_a;
  if v_seen <> 0 then raise exception 'FAIL 2.1: A sees users of another tenant'; end if;
  select count(*) into v_seen from public.roles where tenant_id <> v_a;
  if v_seen <> 0 then raise exception 'FAIL 2.1: A sees roles of another tenant'; end if;
  select count(*) into v_seen from public.role_permissions where tenant_id <> v_a;
  if v_seen <> 0 then raise exception 'FAIL 2.1: A sees role_permissions of another tenant'; end if;
  select count(*) into v_seen from public.product_units where tenant_id <> v_a;
  if v_seen <> 0 then raise exception 'FAIL 2.1: A sees units of another tenant'; end if;
  select count(*) into v_seen from public.configs;
  if v_seen <> 4 then raise exception 'FAIL 2.1: admin A sees % own configs, expected 4', v_seen; end if;

  -- 2.2 a config inserted without tenant_id lands in A, and created_by comes from the session.
  insert into public.configs (used_for, key, value, created_by)
  values ('PREFERENCE', 'UNIT_SYSTEM', 'metric', '00000000-0000-4000-8000-000000000000')
  returning * into v_row;
  if v_row.tenant_id is distinct from v_a then raise exception 'FAIL 2.2: default tenant_id is not the caller tenant'; end if;
  if v_row.created_by <> '6f1e0000-0000-4000-8000-00000000000a' then
    raise exception 'FAIL 2.2: created_by is % and not the session user', v_row.created_by;
  end if;

  -- 2.3 an insert into another tenant is refused.
  begin
    insert into public.configs (tenant_id, used_for, key, value) values (v_b, 'PREFERENCE', 'X', 'x');
    raise exception 'FAIL 2.3: A inserted a config into tenant B';
  exception when insufficient_privilege then
    null;
  end;

  -- 2.4 A cannot update or delete B rows.
  update public.configs set value = '#ffffff' where tenant_id = v_b;
  get diagnostics v_changed = row_count;
  if v_changed <> 0 then raise exception 'FAIL 2.4: A updated a tenant B config'; end if;
  delete from public.configs where tenant_id = v_b;
  get diagnostics v_changed = row_count;
  if v_changed <> 0 then raise exception 'FAIL 2.4: A deleted a tenant B config'; end if;
  update public.users set full_name = 'hacked' where tenant_id = v_b;
  get diagnostics v_changed = row_count;
  if v_changed <> 0 then raise exception 'FAIL 2.4: A updated a tenant B user'; end if;
  delete from public.roles where tenant_id = v_b and not is_system;
  get diagnostics v_changed = row_count;
  if v_changed <> 0 then raise exception 'FAIL 2.4: A deleted a tenant B role'; end if;

  -- 2.5 a repeated config key inside one tenant is refused.
  begin
    insert into public.configs (used_for, key, value) values ('BRANDING', 'PRIMARY_COLOR', '#112233');
    raise exception 'FAIL 2.5: duplicate config key accepted inside one tenant';
  exception when unique_violation then
    null;
  end;

  -- 2.6 a role permission cannot point at a role of another tenant.
  begin
    insert into public.role_permissions (role_id, permission_code) values (v_b_manager, 'settings.manage');
    raise exception 'FAIL 2.6: A added a permission to a role of tenant B';
  exception when others then
    if sqlstate not in ('42501', '23503') then raise; end if;
  end;
  reset role;

  -- 2.7 anon is refused outright.
  set local role anon;
  perform pg_temp.act_as(null);
  begin
    perform 1 from public.users;
    raise exception 'FAIL 2.7: anon read public.users';
  exception when insufficient_privilege then
    null;
  end;
  begin
    perform 1 from public.product_variants;
    raise exception 'FAIL 2.7: anon read public.product_variants';
  exception when insufficient_privilege then
    null;
  end;
  reset role;

  -- 2.8 a signed-in account with no users row sees nothing.
  set local role authenticated;
  perform pg_temp.act_as('6f1e0000-0000-4000-8000-0000000000ff');
  select count(*) into v_seen from public.users;
  if v_seen <> 0 then raise exception 'FAIL 2.8: a user without a tenant sees % users', v_seen; end if;
  if public.my_profile() is not null then raise exception 'FAIL 2.8: a user without a tenant got a profile'; end if;
  reset role;

  -- 2.9 users of a suspended tenant see nothing, and see their data again when it is active.
  set local role authenticated;
  perform pg_temp.act_as('6f1e0000-0000-4000-8000-00000000000c');
  select count(*) into v_seen from public.users;
  if v_seen <> 0 then raise exception 'FAIL 2.9: a suspended tenant user still sees % users', v_seen; end if;
  reset role;
  update public.tenants set status = 'active' where slug = 'check-c';
  set local role authenticated;
  select count(*) into v_seen from public.users;
  reset role;
  if v_seen <> 1 then raise exception 'FAIL 2.9: an active tenant admin sees % users, expected 1', v_seen; end if;
  update public.tenants set status = 'suspended' where slug = 'check-c';
end $$;

-- -----------------------------------------------------------------------------
-- Group 3: editable roles and permissions.
-- -----------------------------------------------------------------------------
do $$
declare
  v_a uuid := (select id from public.tenants where slug = 'check-a');
  v_admin_role uuid := (select id from public.roles where tenant_id = (select id from public.tenants where slug = 'check-a') and is_system);
  v_manager_role uuid := (select id from public.roles where tenant_id = (select id from public.tenants where slug = 'check-a') and name = 'Store Manager');
  v_role uuid;
  v_changed int;
  v_seen int;
begin
  -- 3.1 staff and a manager cannot create or change roles.
  set local role authenticated;
  perform pg_temp.act_as('6f1e0000-0000-4000-8000-0000000000a1');
  begin
    perform public.save_role(null, 'Sneaky', '', array['products.view']);
    raise exception 'FAIL 3.1: staff created a role';
  exception when others then
    if sqlerrm <> 'You are not allowed to change roles.' then raise; end if;
  end;
  perform pg_temp.act_as('6f1e0000-0000-4000-8000-0000000000a3');
  begin
    insert into public.roles (name) values ('Sneaky');
    raise exception 'FAIL 3.1: a manager inserted a role';
  exception when insufficient_privilege then
    null;
  end;

  -- 3.2 the admin creates a role with chosen permissions, then edits it.
  perform pg_temp.act_as('6f1e0000-0000-4000-8000-00000000000a');
  v_role := public.save_role(null, 'Cashier', 'Sells at the counter.', array['products.view']);
  select count(*) into v_seen from public.role_permissions where role_id = v_role;
  if v_seen <> 1 then raise exception 'FAIL 3.2: new role has % permissions, expected 1', v_seen; end if;
  perform public.save_role(v_role, 'Senior cashier', 'Sells and edits.', array['products.view', 'products.manage']);
  if (select name from public.roles where id = v_role) <> 'Senior cashier' then
    raise exception 'FAIL 3.2: the role was not renamed';
  end if;
  select count(*) into v_seen from public.role_permissions where role_id = v_role;
  if v_seen <> 2 then raise exception 'FAIL 3.2: edited role has % permissions, expected 2', v_seen; end if;
  perform public.save_role(v_role, 'Senior cashier', '', array['products.view']);
  select count(*) into v_seen from public.role_permissions where role_id = v_role;
  if v_seen <> 1 then raise exception 'FAIL 3.2: removing a permission did not work'; end if;

  -- 3.3 a duplicate role name is refused with a plain message.
  begin
    perform public.save_role(null, 'senior CASHIER', '', array[]::text[]);
    raise exception 'FAIL 3.3: duplicate role name accepted';
  exception when others then
    if sqlerrm not like 'A role called%already exists.' then raise; end if;
  end;

  -- 3.4 the locked Admin role cannot be edited or deleted, by function or by direct statement.
  begin
    perform public.save_role(v_admin_role, 'Boss', '', array['products.view']);
    raise exception 'FAIL 3.4: the Admin role was changed';
  exception when others then
    if sqlerrm <> 'The Admin role cannot be changed.' then raise; end if;
  end;
  update public.roles set name = 'Boss' where id = v_admin_role;
  get diagnostics v_changed = row_count;
  if v_changed <> 0 then raise exception 'FAIL 3.4: the Admin role was renamed directly'; end if;
  delete from public.roles where id = v_admin_role;
  get diagnostics v_changed = row_count;
  if v_changed <> 0 then raise exception 'FAIL 3.4: the Admin role was deleted'; end if;
  delete from public.role_permissions where role_id = v_admin_role and permission_code = 'settings.manage';
  get diagnostics v_changed = row_count;
  if v_changed <> 0 then raise exception 'FAIL 3.4: a permission was removed from Admin'; end if;
  begin
    update public.roles set is_system = true where id = v_manager_role;
    raise exception 'FAIL 3.4: a role was made a system role';
  exception when insufficient_privilege then
    null;
  end;

  -- 3.5 a role in use cannot be deleted, an unused one can.
  begin
    delete from public.roles where id = v_manager_role;
    raise exception 'FAIL 3.5: a role in use was deleted';
  exception when foreign_key_violation then
    null;
  end;
  delete from public.roles where id = v_role;
  get diagnostics v_changed = row_count;
  if v_changed <> 1 then raise exception 'FAIL 3.5: an unused role was not deleted'; end if;
  reset role;

  -- 3.6 nobody can hand out a permission they do not hold. A user who may manage roles but not users
  -- cannot create a role that carries users.manage, and cannot add it to an existing one.
  insert into public.roles (tenant_id, name) values (v_a, 'Role editor') returning id into v_role;
  insert into public.role_permissions (tenant_id, role_id, permission_code) values (v_a, v_role, 'roles.manage'), (v_a, v_role, 'products.view');
  update public.users set role_id = v_role where id = '6f1e0000-0000-4000-8000-0000000000a1';

  set local role authenticated;
  perform pg_temp.act_as('6f1e0000-0000-4000-8000-0000000000a1');
  begin
    perform public.save_role(null, 'Grab power', '', array['users.manage']);
    raise exception 'FAIL 3.6: a role editor created a role with a permission it does not hold';
  exception when others then
    if sqlerrm <> 'You can only give permissions you hold yourself.' then raise; end if;
  end;
  begin
    perform public.save_role(v_manager_role, 'Store Manager', 'Edits products, prices and stock.', array['products.view', 'products.manage', 'users.manage']);
    raise exception 'FAIL 3.6: a role editor added a permission it does not hold';
  exception when others then
    if sqlerrm <> 'You can only give permissions you hold yourself.' then raise; end if;
  end;
  perform public.save_role(null, 'Viewer', '', array['products.view']);
  -- Keeping a permission the role already has but the editor does not hold is fine, and so is removing one.
  perform public.save_role(v_manager_role, 'Store Manager', 'Edits products, prices and stock.', array['products.view', 'products.manage']);
  perform public.save_role(v_manager_role, 'Store Manager', 'Edits products, prices and stock.', array['products.view']);
  reset role;
  insert into public.role_permissions (tenant_id, role_id, permission_code) values (v_a, v_manager_role, 'products.manage');
  update public.users set role_id = (select id from public.roles where tenant_id = v_a and name = 'Warehouse')
   where id = '6f1e0000-0000-4000-8000-0000000000a1';
  delete from public.roles where id = v_role;
end $$;

-- -----------------------------------------------------------------------------
-- Group 4: users.
-- -----------------------------------------------------------------------------
do $$
declare
  v_a uuid := (select id from public.tenants where slug = 'check-a');
  v_admin_role uuid := (select id from public.roles where tenant_id = (select id from public.tenants where slug = 'check-a') and is_system);
  v_manager_role uuid := (select id from public.roles where tenant_id = (select id from public.tenants where slug = 'check-a') and name = 'Store Manager');
  v_staff_role uuid := (select id from public.roles where tenant_id = (select id from public.tenants where slug = 'check-a') and name = 'Warehouse');
  v_b_manager uuid := (select id from public.roles where tenant_id = (select id from public.tenants where slug = 'check-b') and name = 'Store Manager');
  v_people_role uuid;
  v_seen int;
  v_changed int;
  v_profile jsonb;
begin
  -- 4.1 staff sees only its own row, and the profile names its role and permissions.
  set local role authenticated;
  perform pg_temp.act_as('6f1e0000-0000-4000-8000-0000000000a1');
  select count(*) into v_seen from public.users;
  if v_seen <> 1 then raise exception 'FAIL 4.1: staff sees % users, expected 1', v_seen; end if;
  v_profile := public.my_profile();
  if v_profile ->> 'roleName' <> 'Warehouse' or v_profile -> 'permissions' <> '["products.view", "stock.manage", "stock.view"]'::jsonb then
    raise exception 'FAIL 4.1: wrong profile for staff: %', v_profile;
  end if;

  -- 4.2 staff cannot change anyone, including itself.
  update public.users set role_id = v_admin_role where id = '6f1e0000-0000-4000-8000-0000000000a1';
  get diagnostics v_changed = row_count;
  if v_changed <> 0 then raise exception 'FAIL 4.2: staff made itself admin'; end if;
  reset role;

  -- 4.3 the admin changes a role, disables and re-enables a user.
  set local role authenticated;
  perform pg_temp.act_as('6f1e0000-0000-4000-8000-00000000000a');
  update public.users set role_id = v_manager_role where id = '6f1e0000-0000-4000-8000-0000000000a1';
  get diagnostics v_changed = row_count;
  if v_changed <> 1 then raise exception 'FAIL 4.3: admin could not change a role'; end if;
  update public.users set enabled = false where id = '6f1e0000-0000-4000-8000-0000000000a1';
  get diagnostics v_changed = row_count;
  if v_changed <> 1 then raise exception 'FAIL 4.3: admin could not disable a user'; end if;
  reset role;

  -- 4.4 a disabled user sees nothing and has no profile.
  set local role authenticated;
  perform pg_temp.act_as('6f1e0000-0000-4000-8000-0000000000a1');
  select count(*) into v_seen from public.users;
  if v_seen <> 0 or public.my_profile() is not null then raise exception 'FAIL 4.4: a disabled user still sees data'; end if;
  reset role;
  update public.users set enabled = true, role_id = v_staff_role where id = '6f1e0000-0000-4000-8000-0000000000a1';

  -- 4.5 nobody changes their own role or status, not even an admin.
  set local role authenticated;
  perform pg_temp.act_as('6f1e0000-0000-4000-8000-0000000000a2');
  update public.users set role_id = v_staff_role where id = '6f1e0000-0000-4000-8000-0000000000a2';
  get diagnostics v_changed = row_count;
  if v_changed <> 0 then raise exception 'FAIL 4.5: an admin changed its own role'; end if;

  -- 4.6 clients cannot insert or delete users, and cannot change email or tenant.
  begin
    insert into public.users (id, tenant_id, email, full_name, role_id)
    values ('6f1e0000-0000-4000-8000-0000000000e1', v_a, 'x@example.invalid', 'X', v_staff_role);
    raise exception 'FAIL 4.6: a client inserted a users row';
  exception when insufficient_privilege then
    null;
  end;
  begin
    delete from public.users where id = '6f1e0000-0000-4000-8000-0000000000a1';
    raise exception 'FAIL 4.6: a client deleted a users row';
  exception when insufficient_privilege then
    null;
  end;
  begin
    update public.users set email = 'other@example.invalid' where id = '6f1e0000-0000-4000-8000-0000000000a1';
    raise exception 'FAIL 4.6: a client changed an email';
  exception when insufficient_privilege then
    null;
  end;
  begin
    update public.users set tenant_id = (select id from public.tenants where slug = 'check-b') where id = '6f1e0000-0000-4000-8000-0000000000a1';
    raise exception 'FAIL 4.6: a client moved a user to another tenant';
  exception when insufficient_privilege then
    null;
  end;
  -- 4.7 a role of another tenant cannot be given.
  begin
    update public.users set role_id = v_b_manager where id = '6f1e0000-0000-4000-8000-0000000000a1';
    raise exception 'FAIL 4.7: a role of another tenant was given';
  exception when others then
    if sqlstate not in ('42501', '23503') then raise; end if;
  end;
  reset role;

  -- 4.8 a "People manager" (users.manage, products.view, stock.view and stock.manage, which is everything Warehouse holds)
  -- can look after people with no more access than its own, cannot give a role with more access, and cannot touch a user
  -- whose role has more access.
  insert into public.roles (tenant_id, name) values (v_a, 'People manager') returning id into v_people_role;
  insert into public.role_permissions (tenant_id, role_id, permission_code)
  values (v_a, v_people_role, 'users.manage'), (v_a, v_people_role, 'products.view'), (v_a, v_people_role, 'stock.view'),
         (v_a, v_people_role, 'stock.manage');
  update public.users set role_id = v_people_role where id = '6f1e0000-0000-4000-8000-0000000000a1';
  insert into auth.users (id, email) values ('6f1e0000-0000-4000-8000-0000000000e9', 'helper-a@example.invalid');
  insert into public.users (id, tenant_id, email, full_name, role_id)
  values ('6f1e0000-0000-4000-8000-0000000000e9', v_a, 'helper-a@example.invalid', 'Helper A', v_staff_role);

  set local role authenticated;
  perform pg_temp.act_as('6f1e0000-0000-4000-8000-0000000000a1');
  select count(*) into v_seen from public.users;
  if v_seen <> 5 then raise exception 'FAIL 4.8: a people manager sees % users, expected 5', v_seen; end if;
  update public.users set enabled = false where id = '6f1e0000-0000-4000-8000-0000000000e9';
  get diagnostics v_changed = row_count;
  if v_changed <> 1 then raise exception 'FAIL 4.8: a people manager could not disable a staff user'; end if;
  update public.users set enabled = true where id = '6f1e0000-0000-4000-8000-0000000000e9';
  begin
    update public.users set role_id = v_admin_role where id = '6f1e0000-0000-4000-8000-0000000000e9';
    raise exception 'FAIL 4.8: a people manager gave the Admin role';
  exception when insufficient_privilege then
    null;
  end;
  begin
    update public.users set role_id = v_manager_role where id = '6f1e0000-0000-4000-8000-0000000000e9';
    raise exception 'FAIL 4.8: a people manager gave a role with more access than its own';
  exception when insufficient_privilege then
    null;
  end;
  update public.users set enabled = false where id = '6f1e0000-0000-4000-8000-0000000000a3';
  get diagnostics v_changed = row_count;
  if v_changed <> 0 then raise exception 'FAIL 4.8: a people manager disabled a manager'; end if;
  update public.users set role_id = v_staff_role where id = '6f1e0000-0000-4000-8000-00000000000a';
  get diagnostics v_changed = row_count;
  if v_changed <> 0 then raise exception 'FAIL 4.8: a people manager demoted an admin'; end if;
  reset role;
  update public.users set role_id = v_staff_role where id = '6f1e0000-0000-4000-8000-0000000000a1';
  delete from public.users where id = '6f1e0000-0000-4000-8000-0000000000e9';
  delete from public.roles where id = v_people_role;
end $$;

-- -----------------------------------------------------------------------------
-- Group 5: a workspace always keeps one enabled admin, and creating users goes through the checked path.
-- -----------------------------------------------------------------------------
do $$
declare
  v_a uuid := (select id from public.tenants where slug = 'check-a');
  v_d uuid;
  v_staff_role uuid := (select id from public.roles where tenant_id = (select id from public.tenants where slug = 'check-a') and name = 'Warehouse');
  v_manager_role uuid := (select id from public.roles where tenant_id = (select id from public.tenants where slug = 'check-a') and name = 'Store Manager');
  v_admin_role uuid := (select id from public.roles where tenant_id = (select id from public.tenants where slug = 'check-a') and is_system);
  v_b_staff uuid := (select id from public.roles where tenant_id = (select id from public.tenants where slug = 'check-b') and name = 'Warehouse');
  v_problem text;
begin
  -- 5.1 with two admins, one can step down. The last admin cannot be demoted, disabled or deleted.
  update public.users set role_id = v_staff_role where id = '6f1e0000-0000-4000-8000-0000000000a2';
  begin
    update public.users set role_id = v_staff_role where id = '6f1e0000-0000-4000-8000-00000000000a';
    raise exception 'FAIL 5.1: the last admin was demoted';
  exception when others then
    if sqlerrm <> 'a workspace needs at least one enabled admin' then raise; end if;
  end;
  begin
    update public.users set enabled = false where id = '6f1e0000-0000-4000-8000-00000000000a';
    raise exception 'FAIL 5.1: the last admin was disabled';
  exception when others then
    if sqlerrm <> 'Change this admin''s role first. An admin cannot be disabled directly.' then raise; end if;
  end;
  begin
    delete from public.users where id = '6f1e0000-0000-4000-8000-00000000000a';
    raise exception 'FAIL 5.1: the last admin was deleted';
  exception when others then
    if sqlerrm <> 'Change this admin''s role first. An admin cannot be removed directly.' then raise; end if;
  end;
  update public.users set role_id = v_admin_role where id = '6f1e0000-0000-4000-8000-0000000000a2';
  -- 5.1b an admin cannot disable or remove another admin directly, even when two admins exist. The way out is to
  -- change the role first (downgrade or migrate), after which the person is an ordinary user.
  begin
    update public.users set enabled = false where id = '6f1e0000-0000-4000-8000-0000000000a2';
    raise exception 'FAIL 5.1b: an admin was disabled directly';
  exception when others then
    if sqlerrm <> 'Change this admin''s role first. An admin cannot be disabled directly.' then raise; end if;
  end;
  begin
    delete from public.users where id = '6f1e0000-0000-4000-8000-0000000000a2';
    raise exception 'FAIL 5.1b: an admin was deleted directly';
  exception when others then
    if sqlerrm <> 'Change this admin''s role first. An admin cannot be removed directly.' then raise; end if;
  end;
  update public.users set role_id = v_staff_role where id = '6f1e0000-0000-4000-8000-0000000000a2';
  update public.users set enabled = false where id = '6f1e0000-0000-4000-8000-0000000000a2';
  update public.users set enabled = true where id = '6f1e0000-0000-4000-8000-0000000000a2';
  update public.users set role_id = v_admin_role where id = '6f1e0000-0000-4000-8000-0000000000a2';

  -- 5.2 deleting a whole tenant works, even though it removes its last admin.
  insert into public.tenants (slug, name) values ('check-d', 'Check D') returning id into v_d;
  insert into auth.users (id, email) values ('6f1e0000-0000-4000-8000-0000000000d1', 'admin-d@example.invalid');
  insert into public.users (id, tenant_id, email, full_name, role_id)
  select '6f1e0000-0000-4000-8000-0000000000d1', v_d, 'admin-d@example.invalid', 'Admin D', r.id
    from public.roles r where r.tenant_id = v_d and r.is_system;
  delete from public.tenants where id = v_d;
  if exists (select 1 from public.users where tenant_id = v_d) or exists (select 1 from public.roles where tenant_id = v_d) then
    raise exception 'FAIL 5.2: rows of a deleted tenant remain';
  end if;

  -- 5.3 the service-only member functions are closed to clients.
  set local role authenticated;
  perform pg_temp.act_as('6f1e0000-0000-4000-8000-00000000000a');
  begin
    perform public.create_member('6f1e0000-0000-4000-8000-00000000000a', gen_random_uuid(), 'n@example.invalid', 'N', v_staff_role);
    raise exception 'FAIL 5.3: a client called create_member';
  exception when insufficient_privilege then
    null;
  end;
  reset role;

  -- 5.4 the checks behind create_member: who may add whom.
  v_problem := public.member_request_problem('6f1e0000-0000-4000-8000-0000000000a1', v_staff_role);
  if v_problem is distinct from 'You are not allowed to add users.' then raise exception 'FAIL 5.4: staff may add users (%)', v_problem; end if;
  v_problem := public.member_request_problem('6f1e0000-0000-4000-8000-00000000000a', v_b_staff);
  if v_problem is distinct from 'Choose a valid role.' then raise exception 'FAIL 5.4: a role of another tenant passed (%)', v_problem; end if;
  v_problem := public.member_request_problem('6f1e0000-0000-4000-8000-00000000000a', v_manager_role);
  if v_problem is not null then raise exception 'FAIL 5.4: admin may not give Store Manager (%)', v_problem; end if;

  -- 5.5 create_member adds the user to the actor's tenant, with the chosen role, and refuses a duplicate email.
  -- The duplicate comes first: check-a is on the trial plan (5 users) and holds 4 here, so a duplicate attempt after the
  -- successful create would hit the plan limit before the unique email is checked.
  insert into auth.users (id, email) values ('6f1e0000-0000-4000-8000-0000000000e3', 'dupe@example.invalid');
  begin
    perform public.create_member('6f1e0000-0000-4000-8000-00000000000a', '6f1e0000-0000-4000-8000-0000000000e3', 'admin-a@example.invalid', 'Dupe', v_staff_role);
    raise exception 'FAIL 5.5: a duplicate email was accepted';
  exception when unique_violation then
    null;
  end;
  insert into auth.users (id, email) values ('6f1e0000-0000-4000-8000-0000000000e2', 'new-a@example.invalid');
  perform public.create_member('6f1e0000-0000-4000-8000-00000000000a', '6f1e0000-0000-4000-8000-0000000000e2', ' New-A@Example.invalid ', ' New A ', v_manager_role);
  if not exists (select 1 from public.users where id = '6f1e0000-0000-4000-8000-0000000000e2' and tenant_id = v_a
                    and role_id = v_manager_role and email = 'new-a@example.invalid' and full_name = 'New A'
                    and created_by = '6f1e0000-0000-4000-8000-00000000000a') then
    raise exception 'FAIL 5.5: create_member stored the wrong row';
  end if;
end $$;

-- -----------------------------------------------------------------------------
-- Group 6: the product catalog.
-- -----------------------------------------------------------------------------
do $$
declare
  v_unit_pc uuid := (select id from public.product_units where tenant_id = (select id from public.tenants where slug = 'check-a') and symbol = 'pc');
  v_unit_kg uuid := (select id from public.product_units where tenant_id = (select id from public.tenants where slug = 'check-a') and symbol = 'kg');
  v_unit_b uuid := (select id from public.product_units where tenant_id = (select id from public.tenants where slug = 'check-b') and symbol = 'pc');
  v_v1 uuid;
  v_v2 uuid;
  v_vb uuid;
  v_seen int;
  v_changed int;
  v_result jsonb;
  v_cost numeric;
begin
  -- 6.1 staff reads the catalog but cannot change it, by function or by direct statement.
  set local role authenticated;
  perform pg_temp.act_as('6f1e0000-0000-4000-8000-0000000000a3');
  v_v1 := public.save_variant(null, 'Hex bolt', 'Bolt', 'HB-8-40', 'M8 x 40 mm', v_unit_pc, 120, 2.5, 3, 4, false, 0);
  v_v2 := public.save_variant(null, 'hex BOLT', null, 'HB-8-60', 'M8 x 60 mm', v_unit_pc, 80, 3, 3.5, 5, true, 4.5);
  perform pg_temp.act_as('6f1e0000-0000-4000-8000-0000000000a1');
  select count(*) into v_seen from public.product_variants;
  if v_seen <> 2 then raise exception 'FAIL 6.1: staff sees % variants, expected 2', v_seen; end if;
  begin
    perform public.save_variant(null, 'Nail', null, null, '', v_unit_kg, 1, 1, 1, 1, false, 0);
    raise exception 'FAIL 6.1: staff saved a variant';
  exception when others then
    if sqlerrm <> 'You are not allowed to change products.' then raise; end if;
  end;
  begin
    insert into public.products (name) values ('Direct');
    raise exception 'FAIL 6.1: staff inserted a product directly';
  exception when insufficient_privilege then
    null;
  end;
  update public.product_variants set selling_price = 1;
  get diagnostics v_changed = row_count;
  if v_changed <> 0 then raise exception 'FAIL 6.1: staff updated a price'; end if;

  -- Cost stays behind the database boundary for users without products.cost.view.
  begin
    select buy_price into v_cost from public.product_variants where id = v_v1;
    raise exception 'FAIL 6.1: staff read buy_price directly';
  exception when insufficient_privilege then
    null;
  end;
  begin
    perform * from public.get_variant_costs(array[v_v1]);
    raise exception 'FAIL 6.1: staff read costs through get_variant_costs';
  exception when others then
    if sqlerrm <> 'You are not allowed to see cost prices.' then raise; end if;
  end;
  perform pg_temp.act_as('6f1e0000-0000-4000-8000-00000000000a');
  perform public.save_variant(v_v1, 'Hex bolt', 'Bolt', 'HB-8-40', 'M8 x 40 mm', v_unit_pc, 120, 2.5, 3, 4, false, 0);
  select buy_price into v_cost
    from public.get_variant_costs(array[v_v1]) where variant_id = v_v1;
  if v_cost is distinct from 2.5 then
    raise exception 'FAIL 6.1: admin with products.cost.view could not read the variant cost';
  end if;

  -- 6.2 a manager's two variants share one product (names match ignoring case), and the local name sticks.
  perform pg_temp.act_as('6f1e0000-0000-4000-8000-0000000000a3');
  select count(*) into v_seen from public.products where lower(name) = 'hex bolt';
  if v_seen <> 1 then raise exception 'FAIL 6.2: % products named hex bolt, expected 1', v_seen; end if;
  if (select local_name from public.products where lower(name) = 'hex bolt') is distinct from 'Bolt' then
    raise exception 'FAIL 6.2: a blank local name on a new variant wiped the existing one';
  end if;
  perform public.save_variant(v_v2, 'Hex bolt', '', 'HB-8-60', 'M8 x 60 mm', v_unit_pc, 80, 3, 3.5, 5, true, 4.5);
  if (select local_name from public.products where lower(name) = 'hex bolt') is not null then
    raise exception 'FAIL 6.2: editing with a blank local name did not clear it';
  end if;

  -- 6.3 a code is unique per tenant, with a plain message, and a negative price or a sale without a price is refused.
  begin
    perform public.save_variant(null, 'Washer', null, 'hb-8-40', '', v_unit_pc, 1, 1, 1, 1, false, 0);
    raise exception 'FAIL 6.3: duplicate code accepted';
  exception when others then
    if sqlerrm <> 'The code "hb-8-40" is already used by another variant.' then raise; end if;
  end;
  -- A negative buy price is refused for someone who may see cost. A store manager cannot see cost, so its buy price is
  -- ignored (stored as 0) and never refused; the admin checks the refusal.
  perform pg_temp.act_as('6f1e0000-0000-4000-8000-00000000000a');
  begin
    perform public.save_variant(null, 'Washer', null, null, '', v_unit_pc, 1, -1, 1, 1, false, 0);
    raise exception 'FAIL 6.3: negative price accepted';
  exception when others then
    if sqlerrm <> 'Prices and stock cannot be negative.' then raise; end if;
  end;
  perform pg_temp.act_as('6f1e0000-0000-4000-8000-0000000000a3');
  begin
    perform public.save_variant(null, 'Washer', null, null, '', v_unit_pc, 1, 1, 1, 1, true, 0);
    raise exception 'FAIL 6.3: a sale without a sale price was accepted';
  exception when others then
    if sqlerrm <> 'A variant on sale needs a sale price above zero.' then raise; end if;
  end;
  begin
    perform public.save_variant(null, 'Hex bolt', null, null, 'm8 x 40 MM', v_unit_pc, 1, 1, 1, 1, false, 0);
    raise exception 'FAIL 6.3: duplicate variant name accepted';
  exception when others then
    if sqlerrm <> 'This product already has a variant called "m8 x 40 MM".' then raise; end if;
  end;

  -- 6.4 a unit of another tenant cannot be used.
  begin
    perform public.save_variant(null, 'Washer', null, null, '', v_unit_b, 1, 1, 1, 1, false, 0);
    raise exception 'FAIL 6.4: a unit of another tenant was used';
  exception when foreign_key_violation then
    null;
  end;

  -- 6.5 editing: a single-variant product is renamed, a multi-variant product's variant is moved, and the emptied product is removed.
  v_vb := public.save_variant(null, 'Washer', null, 'W-1', '', v_unit_pc, 10, 1, 1, 2, false, 0);
  perform public.save_variant(v_vb, 'Flat washer', null, 'W-1', '', v_unit_pc, 10, 1, 1, 2, false, 0);
  if exists (select 1 from public.products where lower(name) = 'washer') or not exists (select 1 from public.products where name = 'Flat washer') then
    raise exception 'FAIL 6.5: renaming a single-variant product failed';
  end if;
  perform public.save_variant(v_v2, 'Flat washer', null, 'HB-8-60', 'M8 x 60 mm', v_unit_pc, 80, 3, 3.5, 5, true, 4.5);
  if (select count(*) from public.product_variants where product_id = (select id from public.products where name = 'Flat washer')) <> 2 then
    raise exception 'FAIL 6.5: moving a variant to another product failed';
  end if;
  perform public.save_variant(v_v2, 'Hex bolt', null, 'HB-8-60', 'M8 x 60 mm', v_unit_pc, 80, 3, 3.5, 5, true, 4.5);

  -- 6.6 the same code is fine in another tenant. A manager of B does not see A's catalog.
  perform pg_temp.act_as('6f1e0000-0000-4000-8000-0000000000b3');
  perform public.save_variant(null, 'Hex bolt', null, 'HB-8-40', 'M8 x 40 mm', v_unit_b, 5, 1, 1, 1, false, 0);
  select count(*) into v_seen from public.product_variants;
  if v_seen <> 1 then raise exception 'FAIL 6.6: tenant B sees % variants, expected 1', v_seen; end if;
  reset role;

  -- 6.7 an import is all or nothing, and names the failing row.
  set local role authenticated;
  perform pg_temp.act_as('6f1e0000-0000-4000-8000-0000000000a3');
  select count(*) into v_seen from public.product_variants;
  begin
    perform public.import_products('[
      {"row": 2, "product": "Anchor", "variant": "8 mm", "unit": "PC", "stock": 10, "buyPrice": 1, "wholesalePrice": 2, "sellingPrice": 3, "onSale": false, "salePrice": 0},
      {"row": 3, "product": "Anchor", "variant": "10 mm", "unit": "box", "stock": 10, "buyPrice": 1, "wholesalePrice": 2, "sellingPrice": 3, "onSale": false, "salePrice": 0}
    ]'::jsonb);
    raise exception 'FAIL 6.7: an import with an unknown unit succeeded';
  exception when others then
    if sqlerrm not like 'Row 3: The unit "box" does not exist.%' then raise; end if;
  end;
  if (select count(*) from public.product_variants) <> v_seen then
    raise exception 'FAIL 6.7: a failed import left rows behind';
  end if;
  v_result := public.import_products('[
    {"row": 2, "product": "Anchor", "localName": "Anchor local", "code": "AN-8", "variant": "8 mm", "unit": "PC", "stock": 10, "buyPrice": 1, "wholesalePrice": 2, "sellingPrice": 3, "onSale": false, "salePrice": 0},
    {"row": 3, "product": "anchor", "code": "AN-10", "variant": "10 mm", "unit": "pc", "stock": 5.5, "buyPrice": 1.5, "wholesalePrice": 2, "sellingPrice": 3.25, "onSale": true, "salePrice": 3}
  ]'::jsonb);
  if (v_result ->> 'variants')::int <> 2 then raise exception 'FAIL 6.7: import reported % variants', v_result; end if;
  if (select count(*) from public.products where lower(name) = 'anchor') <> 1 then
    raise exception 'FAIL 6.7: an import made duplicate products';
  end if;
  begin
    perform public.import_products('[{"row": 2, "product": "Anchor", "code": "an-8", "variant": "12 mm", "unit": "pc"}]'::jsonb);
    raise exception 'FAIL 6.7: an import with a repeated code succeeded';
  exception when others then
    if sqlerrm not like 'Row 2: The code "an-8" is already used%' then raise; end if;
  end;
  perform pg_temp.act_as('6f1e0000-0000-4000-8000-0000000000a1');
  begin
    perform public.import_products('[{"row": 2, "product": "Bolt", "variant": "", "unit": "pc"}]'::jsonb);
    raise exception 'FAIL 6.7: staff imported products';
  exception when others then
    if sqlerrm <> 'You are not allowed to change products.' then raise; end if;
  end;
  reset role;

  -- 6.7b the catalog page: search by product, local name or code, paging with a total, tenant isolation.
  set local role authenticated;
  perform pg_temp.act_as('6f1e0000-0000-4000-8000-0000000000a1');
  select count(*) into v_seen from public.list_variants('anchor', 25, 0);
  if v_seen <> 2 then raise exception 'FAIL 6.7b: searching "anchor" found % rows, expected 2', v_seen; end if;
  select count(*) into v_seen from public.list_variants('AN-10', 25, 0);
  if v_seen <> 1 then raise exception 'FAIL 6.7b: searching a code found % rows, expected 1', v_seen; end if;
  select count(*) into v_seen from public.list_variants('anchor local', 25, 0);
  if v_seen <> 2 then raise exception 'FAIL 6.7b: searching a local name found % rows, expected 2', v_seen; end if;
  if (select min(total_count) from public.list_variants('', 1, 0)) <> (select count(*) from public.product_variants) then
    raise exception 'FAIL 6.7b: total_count is not the full match count';
  end if;
  if (select count(*) from public.list_variants('', 1, 0)) <> 1 then raise exception 'FAIL 6.7b: the page size was ignored'; end if;
  if exists (select 1 from public.list_variants('', 200, 0) where unit_symbol is null) then raise exception 'FAIL 6.7b: unit symbol missing'; end if;
  reset role;
  set local role anon;
  perform pg_temp.act_as(null);
  begin
    perform public.list_variants('', 25, 0);
    raise exception 'FAIL 6.7b: anon listed variants';
  exception when insufficient_privilege then
    null;
  end;
  reset role;

  -- 6.7c deleting the last variant of a product removes the product too, and staff cannot delete.
  perform pg_temp.act_as('6f1e0000-0000-4000-8000-0000000000a1');
  begin
    perform public.delete_variant((select id from public.product_variants where code = 'AN-8'));
    raise exception 'FAIL 6.7c: staff deleted a variant';
  exception when others then
    if sqlerrm <> 'You are not allowed to change products.' then raise; end if;
  end;
  perform pg_temp.act_as('6f1e0000-0000-4000-8000-0000000000a3');
  if not public.delete_variant((select id from public.product_variants where code = 'AN-8')) then
    raise exception 'FAIL 6.7c: a variant was not deleted';
  end if;
  if not exists (select 1 from public.products where lower(name) = 'anchor') then
    raise exception 'FAIL 6.7c: the product was removed while it still had a variant';
  end if;
  perform public.delete_variant((select id from public.product_variants where code = 'AN-10'));
  if exists (select 1 from public.products where lower(name) = 'anchor') then
    raise exception 'FAIL 6.7c: an empty product was left behind';
  end if;
  if public.delete_variant(gen_random_uuid()) then raise exception 'FAIL 6.7c: deleting nothing reported success'; end if;
  reset role;

  -- 6.8 a unit in use cannot be deleted.
  set local role authenticated;
  perform pg_temp.act_as('6f1e0000-0000-4000-8000-0000000000a3');
  begin
    delete from public.product_units where id = v_unit_pc;
    raise exception 'FAIL 6.8: a unit in use was deleted';
  exception when foreign_key_violation then
    null;
  end;
  reset role;
end $$;

-- -----------------------------------------------------------------------------
-- Group 7: public lookup, platform admins, constraints.
-- -----------------------------------------------------------------------------
do $$
declare
  v_a uuid := (select id from public.tenants where slug = 'check-a');
  v_tenant jsonb;
  v_list int;
  v_seen int;
begin
  set local role anon;
  perform pg_temp.act_as(null);
  v_tenant := public.get_tenant('Check-A');
  reset role;

  -- 7.1 anon reads the tenant by slug, with only active public configs.
  if v_tenant is null or v_tenant ->> 'slug' <> 'check-a' or v_tenant ->> 'status' <> 'active' then
    raise exception 'FAIL 7.1: get_tenant did not return tenant check-a (got %)', v_tenant;
  end if;
  if jsonb_array_length(v_tenant -> 'branding') <> 3 then
    raise exception 'FAIL 7.1: branding has % rows, expected 3 (active BRANDING and PREFERENCE rows)', jsonb_array_length(v_tenant -> 'branding');
  end if;
  if v_tenant::text like '%secret-a%' or v_tenant::text like '%INTEGRATION%' or v_tenant::text like '%aa0000%' then
    raise exception 'FAIL 7.1: a private or foreign config leaked through get_tenant';
  end if;
  if public.get_tenant('no-such-tenant') is not null then raise exception 'FAIL 7.1: unknown slug returned a tenant'; end if;
  if public.get_tenant('check-c') ->> 'status' <> 'suspended' then raise exception 'FAIL 7.1: suspended status not returned'; end if;

  -- 7.2 clients cannot read the tenants or platform_admins tables.
  set local role authenticated;
  perform pg_temp.act_as('6f1e0000-0000-4000-8000-00000000000a');
  begin
    perform 1 from public.tenants;
    raise exception 'FAIL 7.2: a client read public.tenants';
  exception when insufficient_privilege then
    null;
  end;
  begin
    perform 1 from public.platform_admins;
    raise exception 'FAIL 7.2: a client read public.platform_admins';
  exception when insufficient_privilege then
    null;
  end;

  -- 7.3 a tenant admin is not a platform admin, and cannot use platform functions.
  if public.is_platform_admin() then raise exception 'FAIL 7.3: a tenant admin counts as platform admin'; end if;
  begin
    perform public.platform_list_tenants();
    raise exception 'FAIL 7.3: a tenant admin listed tenants';
  exception when others then
    if sqlerrm <> 'not allowed' then raise; end if;
  end;
  begin
    perform public.platform_set_tenant_status('check-a', 'suspended');
    raise exception 'FAIL 7.3: a tenant admin changed a tenant status';
  exception when others then
    if sqlerrm <> 'not allowed' then raise; end if;
  end;
  reset role;

  -- 7.4 the platform admin lists tenants and changes status, but sees no tenant data.
  set local role authenticated;
  perform pg_temp.act_as('6f1e0000-0000-4000-8000-0000000000f1');
  if not public.is_platform_admin() then raise exception 'FAIL 7.4: platform admin not recognized'; end if;
  select count(*) into v_list from public.platform_list_tenants() where slug like 'check-%';
  if v_list <> 3 then raise exception 'FAIL 7.4: platform admin lists % check tenants, expected 3', v_list; end if;
  if (select admin_email from public.platform_list_tenants() where slug = 'check-a') not like 'admin-a%@example.invalid' then
    raise exception 'FAIL 7.4: tenant admin email missing from the list';
  end if;
  perform public.platform_set_tenant_status('check-c', 'active');
  select count(*) into v_seen from public.users;
  if v_seen <> 0 then raise exception 'FAIL 7.4: the platform admin reads % tenant users', v_seen; end if;
  select count(*) into v_seen from public.product_variants;
  if v_seen <> 0 then raise exception 'FAIL 7.4: the platform admin reads % variants', v_seen; end if;
  begin
    perform public.platform_set_tenant_status('check-c', 'deleted');
    raise exception 'FAIL 7.4: an unknown status was accepted';
  exception when others then
    if sqlerrm <> 'unknown status' then raise; end if;
  end;
  reset role;
  if (select status from public.tenants where slug = 'check-c') <> 'active' then
    raise exception 'FAIL 7.4: status change not stored';
  end if;

  -- 7.5 reserved and badly shaped slugs are refused by the table.
  begin
    insert into public.tenants (slug, name) values ('platform', 'X');
    raise exception 'FAIL 7.5: reserved slug accepted';
  exception when check_violation then
    null;
  end;
  begin
    insert into public.tenants (slug, name) values ('Bad Slug', 'X');
    raise exception 'FAIL 7.5: slug with a space accepted';
  exception when check_violation then
    null;
  end;
  begin
    insert into public.tenants (slug, name) values ('ab', 'X');
    raise exception 'FAIL 7.5: short slug accepted';
  exception when check_violation then
    null;
  end;

  -- 7.6 branding values the app writes into CSS and img tags are checked.
  begin
    insert into public.configs (tenant_id, used_for, key, value) values (v_a, 'BRANDING', 'PRIMARY_COLOR', 'red; background:url(x)');
    raise exception 'FAIL 7.6: a bad colour was accepted';
  exception when check_violation then
    null;
  end;
  begin
    insert into public.configs (tenant_id, used_for, key, value) values (v_a, 'BRANDING', 'LOGO_URL', 'https://evil.example/pixel.png');
    raise exception 'FAIL 7.6: a logo outside the tenant folder was accepted';
  exception when check_violation then
    null;
  end;
  insert into public.configs (tenant_id, used_for, key, value)
  values (v_a, 'BRANDING', 'LOGO_URL', 'https://x.supabase.co/storage/v1/object/public/tenant-assets/' || v_a::text || '/logo.png');
end $$;

-- -----------------------------------------------------------------------------
-- Group 8: logo storage. Skipped when the project has no storage schema.
-- -----------------------------------------------------------------------------
do $$
declare
  v_a uuid := (select id from public.tenants where slug = 'check-a');
  v_b uuid := (select id from public.tenants where slug = 'check-b');
begin
  if to_regclass('storage.objects') is null then
    raise notice 'storage schema not found, group 8 skipped';
    return;
  end if;
  if not exists (select 1 from storage.buckets where id = 'tenant-assets' and public and file_size_limit = 1048576
                   and not ('image/svg+xml' = any (allowed_mime_types))) then
    raise exception 'FAIL 8.1: bucket tenant-assets is missing or has wrong limits';
  end if;

  -- 8.2 a user with settings.manage writes inside its own tenant folder only.
  set local role authenticated;
  perform pg_temp.act_as('6f1e0000-0000-4000-8000-00000000000a');
  insert into storage.objects (bucket_id, name) values ('tenant-assets', v_a::text || '/logo.png');
  begin
    insert into storage.objects (bucket_id, name) values ('tenant-assets', v_b::text || '/logo.png');
    raise exception 'FAIL 8.2: admin A wrote into the folder of tenant B';
  exception when insufficient_privilege then
    null;
  end;
  begin
    insert into storage.objects (bucket_id, name) values ('tenant-assets', 'logo.png');
    raise exception 'FAIL 8.2: admin A wrote outside a tenant folder';
  exception when insufficient_privilege then
    null;
  end;

  -- 8.3 a manager (no settings.manage) cannot write.
  perform pg_temp.act_as('6f1e0000-0000-4000-8000-0000000000a3');
  begin
    insert into storage.objects (bucket_id, name) values ('tenant-assets', v_a::text || '/manager.png');
    raise exception 'FAIL 8.3: a manager wrote a logo';
  exception when insufficient_privilege then
    null;
  end;
  reset role;
end $$;

-- -----------------------------------------------------------------------------
-- Group 9: plans and subscriptions.
-- -----------------------------------------------------------------------------
do $$
declare
  v_n integer;
  v_row record;
  v_users_a bigint := (select count(*) from public.users as u join public.tenants as t on t.id = u.tenant_id where t.slug = 'check-a');
begin
  -- 9.1 every tenant starts on the trial plan for about 14 days.
  select count(*) into v_n from public.tenant_subscriptions as s join public.tenants as t on t.id = s.tenant_id
   where t.slug like 'check-%' and s.plan_code = 'trial' and s.status = 'trialing'
     and s.trial_ends_at between now() + interval '13 days' and now() + interval '15 days';
  if v_n <> 3 then raise exception 'FAIL 9.1: % of 3 check tenants start on a 14 day trial', v_n; end if;
  -- 9.2 clients cannot read the tables.
  set local role authenticated;
  perform pg_temp.act_as('6f1e0000-0000-4000-8000-00000000000a');
  begin
    perform 1 from public.tenant_subscriptions;
    raise exception 'FAIL 9.2: a client read public.tenant_subscriptions';
  exception when insufficient_privilege then
    null;
  end;
  begin
    perform 1 from public.plans;
    raise exception 'FAIL 9.2: a client read public.plans';
  exception when insufficient_privilege then
    null;
  end;
  -- 9.3 a tenant admin cannot use the platform functions.
  begin
    perform public.platform_list_plans();
    raise exception 'FAIL 9.3: a tenant admin listed plans';
  exception when others then
    if sqlerrm <> 'not allowed' then raise; end if;
  end;
  begin
    perform public.platform_list_subscriptions();
    raise exception 'FAIL 9.3: a tenant admin listed subscriptions';
  exception when others then
    if sqlerrm <> 'not allowed' then raise; end if;
  end;
  begin
    perform public.platform_set_subscription('check-a', 'unlimited', 'active', null, null, null);
    raise exception 'FAIL 9.3: a tenant admin changed a subscription';
  exception when others then
    if sqlerrm <> 'not allowed' then raise; end if;
  end;
  reset role;
  -- 9.4 the platform admin reads the catalog and the list.
  set local role authenticated;
  perform pg_temp.act_as('6f1e0000-0000-4000-8000-0000000000f1');
  if (select subscriber_count from public.platform_list_plans() where code = 'trial') < 3 then
    raise exception 'FAIL 9.4: the trial plan shows fewer than 3 subscribers';
  end if;
  select * into v_row from public.platform_list_subscriptions() where slug = 'check-a';
  if v_row.plan_code <> 'trial' or v_row.max_users <> 5 or v_row.user_count <> v_users_a then
    raise exception 'FAIL 9.4: check-a shows plan %, limit %, users % (expected %)', v_row.plan_code, v_row.max_users, v_row.user_count, v_users_a;
  end if;
  -- 9.5 the platform admin changes a subscription; input is checked.
  perform public.platform_set_subscription('check-a', 'standard', 'active', null, now() + interval '30 days', '  paid by bank transfer ');
  select * into v_row from public.platform_list_subscriptions() where slug = 'check-a';
  if v_row.plan_code <> 'standard' or v_row.status <> 'active' or v_row.notes <> 'paid by bank transfer'
     or v_row.max_users <> 25 or v_row.current_period_end is null then
    raise exception 'FAIL 9.5: change not stored as given (plan %, status %, notes %)', v_row.plan_code, v_row.status, v_row.notes;
  end if;
  begin
    perform public.platform_set_subscription('check-a', 'standard', 'paused', null, null, null);
    raise exception 'FAIL 9.5: an unknown status was accepted';
  exception when others then
    if sqlerrm <> 'unknown status' then raise; end if;
  end;
  begin
    perform public.platform_set_subscription('check-a', 'gold', 'active', null, null, null);
    raise exception 'FAIL 9.5: an unknown plan was accepted';
  exception when others then
    if sqlerrm <> 'unknown plan' then raise; end if;
  end;
  begin
    perform public.platform_set_subscription('no-such-tenant', 'standard', 'active', null, null, null);
    raise exception 'FAIL 9.5: an unknown workspace was accepted';
  exception when others then
    if sqlerrm <> 'workspace not found' then raise; end if;
  end;
  begin
    perform public.platform_set_subscription('check-a', 'standard', 'active', null, null, repeat('x', 501));
    raise exception 'FAIL 9.5: notes over 500 characters were accepted';
  exception when check_violation then
    null;
  end;
  select count(*) into v_n from public.users;
  if v_n <> 0 then raise exception 'FAIL 9.5: the platform admin reads % tenant users', v_n; end if;
  reset role;
  -- 9.6 a retired plan cannot be newly assigned, but a workspace already on it keeps it.
  update public.plans set is_active = false where code = 'standard';
  set local role authenticated;
  perform pg_temp.act_as('6f1e0000-0000-4000-8000-0000000000f1');
  begin
    perform public.platform_set_subscription('check-b', 'standard', 'active', null, null, null);
    raise exception 'FAIL 9.6: a retired plan was assigned';
  exception when others then
    if sqlerrm <> 'plan is retired' then raise; end if;
  end;
  perform public.platform_set_subscription('check-a', 'standard', 'past_due', null, null, null);
  reset role;
  if (select s.status from public.tenant_subscriptions as s join public.tenants as t on t.id = s.tenant_id where t.slug = 'check-a') <> 'past_due' then
    raise exception 'FAIL 9.6: a workspace on a retired plan could not change status';
  end if;
  -- 9.7 deleting a tenant removes its subscription.
  delete from public.tenants where slug = 'check-b';
  select count(*) into v_n from public.tenant_subscriptions;
  if v_n < 2 or exists (select 1 from public.tenant_subscriptions as s where not exists (select 1 from public.tenants as t where t.id = s.tenant_id)) then
    raise exception 'FAIL 9.7: subscription left behind after the tenant was deleted';
  end if;
end $$;
-- -----------------------------------------------------------------------------
-- Group 10: super admins. Needs auth.users.last_sign_in_at, which Supabase has.
-- -----------------------------------------------------------------------------
do $$
declare
  v_pa constant uuid := '6f1e0000-0000-4000-8000-0000000000f1';
  v_pa2 constant uuid := '6f1e0000-0000-4000-8000-0000000000f2';
  v_row record;
  v_n integer;
begin
  -- Fixture: pa (a plain platform admin) added pa2.
  insert into auth.users (id, email) values (v_pa2, 'pa2@example.invalid');
  insert into public.platform_admins (user_id, created_by) values (v_pa2, v_pa);
  -- 10.1 a plain platform admin sees the list but cannot change it.
  set local role authenticated;
  perform pg_temp.act_as(v_pa::text);
  if public.is_platform_super() then raise exception 'FAIL 10.1: a plain admin counts as super'; end if;
  select count(*) into v_n from public.platform_list_admins();
  if v_n <> 2 then raise exception 'FAIL 10.1: plain admin lists % admins, expected 2', v_n; end if;
  begin
    perform public.platform_set_admin_super(v_pa2, true);
    raise exception 'FAIL 10.1: a plain admin changed a super flag';
  exception when others then
    if sqlerrm <> 'super admin only' then raise; end if;
  end;
  begin
    perform public.platform_remove_admin(v_pa2);
    raise exception 'FAIL 10.1: a plain admin removed an admin';
  exception when others then
    if sqlerrm <> 'super admin only' then raise; end if;
  end;
  reset role;
  -- 10.2 a tenant admin cannot use any of it.
  set local role authenticated;
  perform pg_temp.act_as('6f1e0000-0000-4000-8000-00000000000a');
  if public.is_platform_super() then raise exception 'FAIL 10.2: a tenant admin counts as super'; end if;
  begin
    perform public.platform_list_admins();
    raise exception 'FAIL 10.2: a tenant admin listed platform admins';
  exception when others then
    if sqlerrm <> 'not allowed' then raise; end if;
  end;
  begin
    perform public.platform_set_admin_super(v_pa2, true);
    raise exception 'FAIL 10.2: a tenant admin changed a super flag';
  exception when others then
    if sqlerrm <> 'not allowed' then raise; end if;
  end;
  begin
    perform public.platform_remove_admin(v_pa2);
    raise exception 'FAIL 10.2: a tenant admin removed an admin';
  exception when others then
    if sqlerrm <> 'not allowed' then raise; end if;
  end;
  -- 10.3 clients cannot write the table.
  begin
    update public.platform_admins set is_super = true;
    raise exception 'FAIL 10.3: a client updated platform_admins';
  exception when insufficient_privilege then
    null;
  end;
  reset role;
  -- 10.4 a super admin manages the others.
  update public.platform_admins set is_super = true where user_id = v_pa;
  set local role authenticated;
  perform pg_temp.act_as(v_pa::text);
  if not public.is_platform_super() then raise exception 'FAIL 10.4: a super admin is not recognized'; end if;
  select * into v_row from public.platform_list_admins() where user_id = v_pa2;
  if v_row.is_super or v_row.is_you or v_row.added_by_email <> 'pa@example.invalid' then
    raise exception 'FAIL 10.4: pa2 row wrong (super %, you %, added by %)', v_row.is_super, v_row.is_you, v_row.added_by_email;
  end if;
  if not (select l.is_you and l.is_super from public.platform_list_admins() as l where l.user_id = v_pa) then
    raise exception 'FAIL 10.4: own row not flagged';
  end if;
  perform public.platform_set_admin_super(v_pa2, true);
  if not (select l.is_super from public.platform_list_admins() as l where l.user_id = v_pa2) then
    raise exception 'FAIL 10.4: promotion not stored';
  end if;
  perform public.platform_set_admin_super(v_pa2, false);
  if (select l.is_super from public.platform_list_admins() as l where l.user_id = v_pa2) then
    raise exception 'FAIL 10.4: demotion not stored';
  end if;
  begin
    perform public.platform_set_admin_super(v_pa, false);
    raise exception 'FAIL 10.4: a super admin demoted themselves';
  exception when others then
    if sqlerrm <> 'cannot change yourself' then raise; end if;
  end;
  begin
    perform public.platform_remove_admin(v_pa);
    raise exception 'FAIL 10.4: a super admin removed themselves';
  exception when others then
    if sqlerrm <> 'cannot change yourself' then raise; end if;
  end;
  begin
    perform public.platform_set_admin_super('6f1e0000-0000-4000-8000-0000000000ff', true);
    raise exception 'FAIL 10.4: an unknown admin was accepted';
  exception when others then
    if sqlerrm <> 'admin not found' then raise; end if;
  end;
  perform public.platform_remove_admin(v_pa2);
  begin
    perform public.platform_remove_admin(v_pa2);
    raise exception 'FAIL 10.4: removing twice was accepted';
  exception when others then
    if sqlerrm <> 'admin not found' then raise; end if;
  end;
  reset role;
  if exists (select 1 from public.platform_admins where user_id = v_pa2) then
    raise exception 'FAIL 10.4: removed admin still has a row';
  end if;
  if not exists (select 1 from auth.users where id = v_pa2) then
    raise exception 'FAIL 10.4: removing an admin deleted the sign-in account';
  end if;
end $$;
-- -----------------------------------------------------------------------------
-- Group 11: stores and warehouses, stock per location, movements and what needs attention.
-- Uses its own users, so the roles other groups changed do not matter:
--   stocker (products.manage, stock.view and stock.manage), viewer (stock.view), counter (products.view only),
--   admin-a (Admin), admin-b (other tenant).
-- -----------------------------------------------------------------------------
do $$
declare
  v_a uuid := (select id from public.tenants where slug = 'check-a');
  v_b uuid;
  v_manager_role uuid;
  v_staff_role uuid;
  v_counter_role uuid;
  v_unit_pc uuid := (select id from public.product_units where tenant_id = v_a and symbol = 'pc');
  v_unit_b uuid;
  v_main uuid := (select id from public.locations where tenant_id = v_a and name = 'Main store');
  v_wh uuid;
  v_closed uuid;
  v_variant uuid;
  v_empty uuid;
  v_variant_b uuid;
  v_total numeric;
  v_row record;
  v_seen int;
  v_changed int;
begin
  -- A second tenant of its own, because group 9 deleted the other tenant.
  insert into public.tenants (slug, name) values ('check-e', 'Check E') returning id into v_b;
  insert into auth.users (id, email) values ('6f1e0000-0000-4000-8000-0000000000e5', 'admin-e@example.invalid');
  insert into public.users (id, tenant_id, email, full_name, role_id)
  select '6f1e0000-0000-4000-8000-0000000000e5', v_b, 'admin-e@example.invalid', 'Admin E', r.id
    from public.roles r where r.tenant_id = v_b and r.is_system;
  select id into v_unit_b from public.product_units where tenant_id = v_b and symbol = 'pc';
  insert into public.roles (tenant_id, name) values (v_a, 'Stock keeper') returning id into v_manager_role;
  insert into public.role_permissions (tenant_id, role_id, permission_code) values
    (v_a, v_manager_role, 'products.view'), (v_a, v_manager_role, 'products.manage'),
    (v_a, v_manager_role, 'stock.view'), (v_a, v_manager_role, 'stock.manage');
  insert into public.roles (tenant_id, name) values (v_a, 'Stock viewer') returning id into v_staff_role;
  insert into public.role_permissions (tenant_id, role_id, permission_code) values
    (v_a, v_staff_role, 'products.view'), (v_a, v_staff_role, 'stock.view');
  insert into public.roles (tenant_id, name) values (v_a, 'Cashier') returning id into v_counter_role;
  insert into public.role_permissions (tenant_id, role_id, permission_code) values (v_a, v_counter_role, 'products.view');
  insert into auth.users (id, email) values
    ('6f1e0000-0000-4000-8000-0000000000f5', 'stocker-a@example.invalid'),
    ('6f1e0000-0000-4000-8000-0000000000f6', 'viewer-a@example.invalid'),
    ('6f1e0000-0000-4000-8000-0000000000f7', 'counter-a@example.invalid');
  insert into public.users (id, tenant_id, email, full_name, role_id) values
    ('6f1e0000-0000-4000-8000-0000000000f5', v_a, 'stocker-a@example.invalid', 'Stocker', v_manager_role),
    ('6f1e0000-0000-4000-8000-0000000000f6', v_a, 'viewer-a@example.invalid', 'Viewer', v_staff_role),
    ('6f1e0000-0000-4000-8000-0000000000f7', v_a, 'counter-a@example.invalid', 'Counter', v_counter_role);
  -- A variant of the other tenant, to try crossing tenants.
  insert into public.products (tenant_id, name) values (v_b, 'B bolt');
  insert into public.product_variants (tenant_id, product_id, unit_id)
  select v_b, p.id, v_unit_b from public.products p where p.tenant_id = v_b and p.name = 'B bolt' returning id into v_variant_b;

  -- 11.1 locations: stock people read them, only locations.manage writes, names are unique per tenant, kinds are known.
  set local role authenticated;
  perform pg_temp.act_as('6f1e0000-0000-4000-8000-0000000000f5');
  select count(*) into v_seen from public.locations;
  if v_seen <> 1 then raise exception 'FAIL 11.1: a stock manager sees % locations, expected 1', v_seen; end if;
  begin
    insert into public.locations (name, kind) values ('Sneaky', 'store');
    raise exception 'FAIL 11.1: a stock manager added a location';
  exception when insufficient_privilege then null;
  end;
  perform pg_temp.act_as('6f1e0000-0000-4000-8000-0000000000f7');
  select count(*) into v_seen from public.locations;
  if v_seen <> 0 then raise exception 'FAIL 11.1: someone without stock permissions sees % locations', v_seen; end if;
  perform pg_temp.act_as('6f1e0000-0000-4000-8000-00000000000a');
  -- Every row of this run shares one now(), so the later locations get a later created_at to keep "oldest" well defined.
  insert into public.locations (name, kind, address, city, created_at) values ('Central warehouse', 'warehouse', '12 Mill Road', 'Pune', now() + interval '1 hour') returning id into v_wh;
  insert into public.locations (name, kind, created_at) values ('Closed shop', 'store', now() + interval '2 hours') returning id into v_closed;
  begin
    insert into public.locations (name, kind) values ('central WAREHOUSE', 'warehouse');
    raise exception 'FAIL 11.1: a duplicate location name was accepted';
  exception when unique_violation then null;
  end;
  begin
    insert into public.locations (name, kind) values ('Odd', 'van');
    raise exception 'FAIL 11.1: an unknown location kind was accepted';
  exception when check_violation then null;
  end;
  update public.locations set is_active = false where id = v_closed;
  perform pg_temp.act_as('6f1e0000-0000-4000-8000-0000000000e5');
  select count(*) into v_seen from public.locations;
  if v_seen <> 1 then raise exception 'FAIL 11.1: the other tenant sees % locations, expected only its own 1', v_seen; end if;

  -- 11.2 opening stock: a new variant with stock lands at the default (oldest active) location and is logged.
  --      Typing a different number into save_variant later does not change stock.
  perform pg_temp.act_as('6f1e0000-0000-4000-8000-0000000000f5');
  v_variant := public.save_variant(null, 'Hex nut', 'Nut', 'HN-8', 'M8', v_unit_pc, 50, 1, 1.5, 2, false, 0);
  v_empty := public.save_variant(null, 'Washer', null, 'WS-8', 'M8', v_unit_pc, 0, 1, 1, 1, false, 0);
  reset role;
  if (select stock from public.product_variants where id = v_variant) <> 50 then raise exception 'FAIL 11.2: opening stock not on the variant'; end if;
  if (select quantity from public.stock_levels where variant_id = v_variant and location_id = v_main) <> 50 then
    raise exception 'FAIL 11.2: opening stock not at the default location';
  end if;
  if not exists (select 1 from public.stock_movements where variant_id = v_variant and reason = 'opening' and change = 50 and quantity_after = 50) then
    raise exception 'FAIL 11.2: opening stock was not logged';
  end if;
  if exists (select 1 from public.stock_levels where variant_id = v_empty) then raise exception 'FAIL 11.2: a zero stock variant got a stock row'; end if;
  set local role authenticated;
  perform pg_temp.act_as('6f1e0000-0000-4000-8000-0000000000f5');
  perform public.save_variant(v_variant, 'Hex nut', 'Nut', 'HN-8', 'M8', v_unit_pc, 999, 1, 1.5, 2, false, 0);
  reset role;
  if (select stock from public.product_variants where id = v_variant) <> 50 then raise exception 'FAIL 11.2: save_variant overwrote stock'; end if;
  set local role authenticated;
  perform pg_temp.act_as('6f1e0000-0000-4000-8000-0000000000f5');
  begin
    perform public.save_variant(null, 'Bad', null, null, '', v_unit_pc, -1, 1, 1, 1, false, 0);
    raise exception 'FAIL 11.2: negative opening stock was accepted';
  exception when others then
    if sqlerrm <> 'Prices and stock cannot be negative.' then raise; end if;
  end;

  -- 11.3 counting stock: needs stock.manage, rejects negatives, inactive and foreign rows, logs the change.
  perform pg_temp.act_as('6f1e0000-0000-4000-8000-0000000000f6');
  begin
    perform public.set_stock(v_variant, v_main, 10);
    raise exception 'FAIL 11.3: a viewer counted stock';
  exception when others then
    if sqlerrm <> 'You are not allowed to change stock.' then raise; end if;
  end;
  perform pg_temp.act_as('6f1e0000-0000-4000-8000-0000000000f5');
  if public.set_stock(v_variant, v_main, 40, null, 'Recount') <> 40 then raise exception 'FAIL 11.3: set_stock returned the wrong quantity'; end if;
  begin
    perform public.set_stock(v_variant, v_main, -1);
    raise exception 'FAIL 11.3: negative stock was accepted';
  exception when others then
    if sqlerrm <> 'Stock and reorder levels cannot be negative.' then raise; end if;
  end;
  begin
    perform public.set_stock(v_variant, v_closed, 5);
    raise exception 'FAIL 11.3: stock was put in an inactive location';
  exception when others then
    if sqlerrm <> 'Choose an active store or warehouse.' then raise; end if;
  end;
  begin
    perform public.set_stock(v_variant_b, v_main, 5);
    raise exception 'FAIL 11.3: stock was set on a variant of another tenant';
  exception when others then
    if sqlerrm <> 'That variant no longer exists.' then raise; end if;
  end;
  perform pg_temp.act_as('6f1e0000-0000-4000-8000-0000000000e5');
  begin
    perform public.set_stock(v_variant, (select id from public.locations where tenant_id = v_b limit 1), 5);
    raise exception 'FAIL 11.3: the other tenant counted a variant of tenant a';
  exception when others then
    if sqlerrm <> 'That variant no longer exists.' then raise; end if;
  end;
  reset role;
  if not exists (select 1 from public.stock_movements where variant_id = v_variant and reason = 'count' and change = -10 and quantity_after = 40 and note = 'Recount') then
    raise exception 'FAIL 11.3: the count was not logged with its change';
  end if;
  if (select stock from public.product_variants where id = v_variant) <> 40 then raise exception 'FAIL 11.3: the variant total did not follow the count'; end if;

  -- 11.4 transfers keep the total and log both sides. Too much, same place and viewers are refused.
  set local role authenticated;
  perform pg_temp.act_as('6f1e0000-0000-4000-8000-0000000000f5');
  perform public.transfer_stock(v_variant, v_main, v_wh, 15, 'Restock warehouse');
  begin
    perform public.transfer_stock(v_variant, v_main, v_wh, 26);
    raise exception 'FAIL 11.4: more than the source holds was moved';
  exception when others then
    if sqlerrm <> 'Not enough stock at the source. It holds 25.000.' then raise; end if;
  end;
  begin
    perform public.transfer_stock(v_variant, v_main, v_main, 1);
    raise exception 'FAIL 11.4: stock was moved to the same location';
  exception when others then
    if sqlerrm <> 'Choose two different locations.' then raise; end if;
  end;
  begin
    perform public.transfer_stock(v_variant, v_main, v_wh, 0);
    raise exception 'FAIL 11.4: a zero transfer was accepted';
  exception when others then
    if sqlerrm <> 'Enter a quantity above zero.' then raise; end if;
  end;
  perform pg_temp.act_as('6f1e0000-0000-4000-8000-0000000000f6');
  begin
    perform public.transfer_stock(v_variant, v_main, v_wh, 1);
    raise exception 'FAIL 11.4: a viewer moved stock';
  exception when others then
    if sqlerrm <> 'You are not allowed to change stock.' then raise; end if;
  end;
  reset role;
  select sum(quantity) into v_total from public.stock_levels where variant_id = v_variant;
  if v_total <> 40 or (select stock from public.product_variants where id = v_variant) <> 40 then raise exception 'FAIL 11.4: a transfer changed the total'; end if;
  if (select quantity from public.stock_levels where variant_id = v_variant and location_id = v_main) <> 25
     or (select quantity from public.stock_levels where variant_id = v_variant and location_id = v_wh) <> 15 then
    raise exception 'FAIL 11.4: the transfer left the wrong quantities';
  end if;
  if (select count(*) from public.stock_movements where variant_id = v_variant and reason in ('transfer_out', 'transfer_in') and note = 'Restock warehouse') <> 2 then
    raise exception 'FAIL 11.4: the transfer was not logged on both sides';
  end if;

  -- 11.5 clients cannot write stock tables directly, whatever their role.
  set local role authenticated;
  perform pg_temp.act_as('6f1e0000-0000-4000-8000-00000000000a');
  begin
    update public.stock_levels set quantity = 9999 where variant_id = v_variant;
    raise exception 'FAIL 11.5: an admin wrote a stock level directly';
  exception when insufficient_privilege then null;
  end;
  begin
    insert into public.stock_movements (variant_id, location_id, change, quantity_after, reason) values (v_variant, v_main, 1, 1, 'count');
    raise exception 'FAIL 11.5: an admin wrote a movement directly';
  exception when insufficient_privilege then null;
  end;
  begin
    delete from public.stock_movements;
    raise exception 'FAIL 11.5: an admin deleted movements directly';
  exception when insufficient_privilege then null;
  end;

  -- 11.6 attention: out and low per location, the summary, filters, and who may read.
  perform pg_temp.act_as('6f1e0000-0000-4000-8000-0000000000f5');
  perform public.set_stock(v_variant, v_main, null, 30);           -- level 30, holds 25 -> low
  select * into v_row from public.list_stock('Hex nut', v_main, 'all', 25, 0);
  if v_row.status <> 'low' or v_row.quantity <> 25 or v_row.reorder_level <> 30 then raise exception 'FAIL 11.6: expected low, got % (% of %)', v_row.status, v_row.quantity, v_row.reorder_level; end if;
  select * into v_row from public.list_stock('Hex nut', v_wh, 'all', 25, 0);
  if v_row.status <> 'ok' then raise exception 'FAIL 11.6: an untracked location with stock should be ok, got %', v_row.status; end if;
  perform public.set_stock(v_variant, v_main, 0);                  -- level 30, holds 0 -> out
  select * into v_row from public.list_stock('Hex nut', v_main, 'out', 25, 0);
  if v_row.status is distinct from 'out' then raise exception 'FAIL 11.6: expected out at the main store'; end if;
  select * into v_row from public.list_stock('Washer', v_main, 'all', 25, 0);
  if v_row.status <> 'out' then raise exception 'FAIL 11.6: a variant with no stock anywhere should be out, got %', v_row.status; end if;
  select out_variants, low_variants into v_row from public.stock_summary();
  if v_row.out_variants <> 2 or v_row.low_variants <> 0 then raise exception 'FAIL 11.6: summary says out %, low %', v_row.out_variants, v_row.low_variants; end if;
  if (select count(*) from public.list_stock('', null, 'out', 25, 0)) <> 3 then
    raise exception 'FAIL 11.6: the out filter returned the wrong rows';
  end if;
  perform pg_temp.act_as('6f1e0000-0000-4000-8000-0000000000f6');
  if (select count(*) from public.list_stock('', null, 'all', 200, 0)) = 0 then raise exception 'FAIL 11.6: a viewer cannot read stock'; end if;
  perform pg_temp.act_as('6f1e0000-0000-4000-8000-0000000000f7');
  if (select count(*) from public.list_stock('', null, 'all', 200, 0)) <> 0 then raise exception 'FAIL 11.6: someone without stock permissions read stock'; end if;
  perform pg_temp.act_as('6f1e0000-0000-4000-8000-0000000000e5');
  if exists (select 1 from public.list_stock('', null, 'all', 200, 0) where product_name = 'Hex nut') then
    raise exception 'FAIL 11.6: the other tenant saw the stock of tenant a';
  end if;
  perform pg_temp.act_as(null);
  reset role;
  set local role anon;
  begin
    perform public.list_stock();
    raise exception 'FAIL 11.6: anon called list_stock';
  exception when insufficient_privilege then null;
  end;
  reset role;

  -- 11.7 a location that holds stock cannot be deactivated or deleted, and only locations.manage may try.
  set local role authenticated;
  perform pg_temp.act_as('6f1e0000-0000-4000-8000-00000000000a');
  begin
    update public.locations set is_active = false where id = v_wh;
    raise exception 'FAIL 11.7: a location holding stock was deactivated';
  exception when others then
    if sqlerrm <> 'This location still holds stock. Move the stock to another location first.' then raise; end if;
  end;
  begin
    delete from public.locations where id = v_wh;
    raise exception 'FAIL 11.7: a location holding stock was deleted';
  exception when others then
    if sqlerrm <> 'This location still holds stock. Move the stock to another location first.' then raise; end if;
  end;
  perform public.transfer_stock(v_variant, v_wh, v_main, 15);
  update public.locations set is_active = false where id = v_wh;
  update public.locations set is_active = true where id = v_wh;
  perform pg_temp.act_as('6f1e0000-0000-4000-8000-0000000000f5');
  update public.locations set name = 'Renamed' where id = v_wh;
  get diagnostics v_changed = row_count;
  if v_changed <> 0 then raise exception 'FAIL 11.7: a stock manager edited a location'; end if;

  -- 11.8 unit names in the local language, and a unit defined as a multiple (1 dozen = 12 pieces).
  begin
    update public.product_units set local_name = repeat('x', 61) where id = v_unit_pc;
    raise exception 'FAIL 11.8: a 61 character local unit name was accepted';
  exception when check_violation then null;
  end;
  insert into public.product_units (name, symbol, local_name, base_unit_id, factor) values ('Dozen', 'dz', 'Darjan', v_unit_pc, 12);
  if not exists (select 1 from public.product_units where symbol = 'dz' and local_name = 'Darjan' and factor = 12) then
    raise exception 'FAIL 11.8: a dozen was not stored as 12 pieces';
  end if;
  reset role;

  -- 11.9 deleting a variant removes its stock rows and history.
  set local role authenticated;
  perform pg_temp.act_as('6f1e0000-0000-4000-8000-0000000000f5');
  perform public.delete_variant(v_variant);
  reset role;
  if exists (select 1 from public.stock_levels where variant_id = v_variant)
     or exists (select 1 from public.stock_movements where variant_id = v_variant) then
    raise exception 'FAIL 11.9: stock rows or history of a deleted variant remain';
  end if;
end $$;
-- Group 12: a person edits their own name, and nothing else.
do $$
declare
  v_role uuid;
  v_enabled boolean;
begin
  set local role authenticated;
  perform pg_temp.act_as('6f1e0000-0000-4000-8000-0000000000f5');
  select role_id, enabled into v_role, v_enabled from public.users where id = '6f1e0000-0000-4000-8000-0000000000f5';
  perform public.update_my_profile('  Renamed Stocker  ');
  if (select full_name from public.users where id = '6f1e0000-0000-4000-8000-0000000000f5') <> 'Renamed Stocker' then
    raise exception 'FAIL 12.1: own name was not saved trimmed';
  end if;
  if (select role_id from public.users where id = '6f1e0000-0000-4000-8000-0000000000f5') <> v_role
     or (select enabled from public.users where id = '6f1e0000-0000-4000-8000-0000000000f5') <> v_enabled then
    raise exception 'FAIL 12.1: updating the name changed the role or enabled flag';
  end if;
  begin
    perform public.update_my_profile('   ');
    raise exception 'FAIL 12.2: an empty name was accepted';
  exception when others then
    if sqlerrm <> 'Enter a name of 1 to 200 characters.' then raise; end if;
  end;
  begin
    perform public.update_my_profile(repeat('x', 201));
    raise exception 'FAIL 12.2: a 201 character name was accepted';
  exception when others then
    if sqlerrm <> 'Enter a name of 1 to 200 characters.' then raise; end if;
  end;
  perform pg_temp.act_as(null);
  begin
    perform public.update_my_profile('Nobody');
    raise exception 'FAIL 12.3: an anonymous caller changed a name';
  exception when others then
    if sqlerrm <> 'Your account is not active.' then raise; end if;
  end;
  reset role;
  set local role anon;
  begin
    perform public.update_my_profile('Nobody');
    raise exception 'FAIL 12.3: the anon role may call update_my_profile';
  exception when insufficient_privilege then null;
  end;
  reset role;
end $$;
rollback;
