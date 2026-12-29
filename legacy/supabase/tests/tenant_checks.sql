-- =============================================================================
-- Tenant checks: data isolation, roles inside a tenant, platform admin, public lookup, logo storage.
--
-- Run after every file in supabase/migrations/ has run, in the Supabase SQL editor or with psql.
-- The whole script runs in one transaction and ends with ROLLBACK, so it leaves no data behind.
-- It needs ROLE_ADMIN and ROLE_USER rows in public.roles. Do not run it on a project that real customers
-- use anyway: it takes locks on the business tables for the length of the run.
--
-- Session simulation: the checks set request.jwt.claims and switch to the anon or authenticated role.
-- Supabase reads that setting in auth.uid() and auth.jwt().
-- Failure convention: each check raises 'FAIL <id>: <reason>' and stops the run. A run with no error passed.
-- With psql, add -v ON_ERROR_STOP=1 so the rollback after a failure does not hide the error.
-- =============================================================================
begin;

-- Fixtures, written as the database owner (which bypasses row level security):
--   tenant a: admin-a (ROLE_ADMIN), staff-a (ROLE_USER)     tenant b: admin-b (ROLE_ADMIN)
--   tenant c: suspended, with admin-c                        platform admin: pa
do $$
declare
  v_admin text;
  v_user text;
  v_a uuid;
  v_b uuid;
  v_c uuid;
begin
  select r.id into v_admin from public.roles as r where r.name = 'ROLE_ADMIN';
  select r.id into v_user from public.roles as r where r.name = 'ROLE_USER';
  if v_admin is null or v_user is null then
    raise exception 'FAIL 0.1: public.roles needs ROLE_ADMIN and ROLE_USER';
  end if;

  insert into public.tenants (slug, name) values ('check-a', 'Check A') returning id into v_a;
  insert into public.tenants (slug, name) values ('check-b', 'Check B') returning id into v_b;
  insert into public.tenants (slug, name, status) values ('check-c', 'Check C', 'suspended') returning id into v_c;

  insert into public.users (id, email, fullname, enabled, tenant_id) values
    ('6f1e0000-0000-4000-8000-00000000000a', 'admin-a@example.invalid', 'Admin A', true, v_a),
    ('6f1e0000-0000-4000-8000-0000000000a1', 'staff-a@example.invalid', 'Staff A', true, v_a),
    ('6f1e0000-0000-4000-8000-00000000000b', 'admin-b@example.invalid', 'Admin B', true, v_b),
    ('6f1e0000-0000-4000-8000-00000000000c', 'admin-c@example.invalid', 'Admin C', true, v_c);
  insert into public.user_roles (user_id, role_id, tenant_id) values
    ('6f1e0000-0000-4000-8000-00000000000a', v_admin, v_a),
    ('6f1e0000-0000-4000-8000-0000000000a1', v_user, v_a),
    ('6f1e0000-0000-4000-8000-00000000000b', v_admin, v_b),
    ('6f1e0000-0000-4000-8000-00000000000c', v_admin, v_c);

  insert into public.products (id, product_name, parent_id, variant, variant_name, unit, multi_text, tenant_id) values
    ('check-pa', 'Product A', '0', 'v', 'v', 'kg', 'm', v_a),
    ('check-pb', 'Product B', '0', 'v', 'v', 'kg', 'm', v_b);
  insert into public.product_unit (id, name, unit, multiple, tenant_id) values
    ('check-ua', 'box', 'box', 1, v_a),
    ('check-ub', 'box', 'box', 1, v_b);
  insert into public.configs (id, key, value, used_for, tenant_id) values
    ('check-ca1', 'PRIMARY_COLOR', '#336699', 'BRANDING', v_a),
    ('check-ca2', 'API_SECRET', 'secret-a', 'INTEGRATION', v_a),
    ('check-ca3', 'OLD_COLOR', '#000000', 'BRANDING', v_a),
    ('check-cb1', 'PRIMARY_COLOR', '#aa0000', 'BRANDING', v_b);
  update public.configs set is_active = false where id = 'check-ca3';

  insert into auth.users (id, email) values ('6f1e0000-0000-4000-8000-0000000000f1', 'pa@example.invalid');
  insert into public.platform_admins (user_id) values ('6f1e0000-0000-4000-8000-0000000000f1');
end $$;

-- -----------------------------------------------------------------------------
-- Group 1: tenant isolation.
-- -----------------------------------------------------------------------------
do $$
declare
  v_a uuid := (select id from public.tenants where slug = 'check-a');
  v_b uuid := (select id from public.tenants where slug = 'check-b');
  v_seen int;
  v_changed int;
  v_row public.products%rowtype;
begin
  -- 1.1 admin A sees only tenant A rows in every business table.
  set local role authenticated;
  perform set_config('request.jwt.claims', '{"sub":"6f1e0000-0000-4000-8000-00000000000a"}', true);
  select count(*) into v_seen from public.products where id like 'check-p%';
  if v_seen <> 1 then raise exception 'FAIL 1.1: products visible to A: %, expected 1', v_seen; end if;
  select count(*) into v_seen from public.product_unit where id like 'check-u%';
  if v_seen <> 1 then raise exception 'FAIL 1.1: units visible to A: %, expected 1', v_seen; end if;
  select count(*) into v_seen from public.users where email like '%@example.invalid' and tenant_id <> v_a;
  if v_seen <> 0 then raise exception 'FAIL 1.1: A sees users of another tenant'; end if;
  select count(*) into v_seen from public.user_roles where tenant_id <> v_a;
  if v_seen <> 0 then raise exception 'FAIL 1.1: A sees user_roles of another tenant'; end if;
  select count(*) into v_seen from public.configs where id like 'check-c%' and tenant_id <> v_a;
  if v_seen <> 0 then raise exception 'FAIL 1.1: A sees configs of another tenant'; end if;
  select count(*) into v_seen from public.configs where id like 'check-c%';
  if v_seen <> 3 then raise exception 'FAIL 1.1: admin A sees % own configs, expected 3', v_seen; end if;

  -- 1.2 an insert without id and tenant_id gets both, and the audit columns come from the session.
  insert into public.products (product_name, parent_id, variant, variant_name, unit, multi_text, created_by)
  values ('Product A2', '0', 'v', 'v', 'kg', 'm', 'someone-else')
  returning * into v_row;
  if v_row.id is null or v_row.id = '' then raise exception 'FAIL 1.2: no id was generated'; end if;
  if v_row.tenant_id is distinct from v_a then raise exception 'FAIL 1.2: default tenant_id is not the caller tenant'; end if;
  if v_row.created_by <> '6f1e0000-0000-4000-8000-00000000000a' then
    raise exception 'FAIL 1.2: created_by is % and not the session user', v_row.created_by;
  end if;

  -- 1.3 an insert into another tenant is refused.
  begin
    insert into public.products (product_name, parent_id, variant, variant_name, unit, multi_text, tenant_id)
    values ('X', '0', 'v', 'v', 'kg', 'm', v_b);
    raise exception 'FAIL 1.3: A inserted a row into tenant B';
  exception when insufficient_privilege then
    null;
  end;

  -- 1.4 A cannot update or delete B rows, and cannot move its own rows to B.
  update public.products set product_name = 'hacked' where id = 'check-pb';
  get diagnostics v_changed = row_count;
  if v_changed <> 0 then raise exception 'FAIL 1.4: A updated a tenant B product'; end if;
  delete from public.products where id = 'check-pb';
  get diagnostics v_changed = row_count;
  if v_changed <> 0 then raise exception 'FAIL 1.4: A deleted a tenant B product'; end if;
  begin
    update public.products set tenant_id = v_b where id = 'check-pa';
    raise exception 'FAIL 1.4: A moved its own product to tenant B';
  exception when insufficient_privilege then
    null;
  end;

  -- 1.5 the same product name and the same config key are fine in two tenants.
  insert into public.configs (key, value, used_for) values ('PRIMARY_COLOR', '#112233', 'PREFERENCE');
  reset role;

  -- 1.6 anon is refused outright.
  set local role anon;
  perform set_config('request.jwt.claims', '{}', true);
  begin
    perform 1 from public.products;
    raise exception 'FAIL 1.6: anon read public.products';
  exception when insufficient_privilege then
    null;
  end;
  reset role;

  -- 1.7 a signed-in account with no users row sees nothing.
  set local role authenticated;
  perform set_config('request.jwt.claims', '{"sub":"6f1e0000-0000-4000-8000-0000000000ff"}', true);
  select count(*) into v_seen from public.products;
  if v_seen <> 0 then raise exception 'FAIL 1.7: a user without a tenant sees % products', v_seen; end if;
  reset role;

  -- 1.8 users of a suspended tenant see nothing, and see everything again when it is active.
  set local role authenticated;
  perform set_config('request.jwt.claims', '{"sub":"6f1e0000-0000-4000-8000-00000000000c"}', true);
  select count(*) into v_seen from public.users;
  if v_seen <> 0 then raise exception 'FAIL 1.8: a suspended tenant user still sees % users', v_seen; end if;
  reset role;
  update public.tenants set status = 'active' where slug = 'check-c';
  set local role authenticated;
  select count(*) into v_seen from public.users;
  reset role;
  if v_seen <> 1 then raise exception 'FAIL 1.8: an active tenant admin sees % users, expected 1', v_seen; end if;
  update public.tenants set status = 'suspended' where slug = 'check-c';
end $$;

-- -----------------------------------------------------------------------------
-- Group 2: roles inside a tenant. Staff cannot write, and cannot make themselves admin.
-- -----------------------------------------------------------------------------
do $$
declare
  v_admin text := (select id from public.roles where name = 'ROLE_ADMIN');
  v_a uuid := (select id from public.tenants where slug = 'check-a');
  v_seen int;
  v_changed int;
begin
  set local role authenticated;
  perform set_config('request.jwt.claims', '{"sub":"6f1e0000-0000-4000-8000-0000000000a1"}', true);

  -- 2.1 staff reads products and units of the tenant.
  select count(*) into v_seen from public.products where id = 'check-pa';
  if v_seen <> 1 then raise exception 'FAIL 2.1: staff cannot read tenant products'; end if;

  -- 2.2 staff cannot insert, update or delete products.
  begin
    insert into public.products (product_name, parent_id, variant, variant_name, unit, multi_text)
    values ('Staff product', '0', 'v', 'v', 'kg', 'm');
    raise exception 'FAIL 2.2: staff inserted a product';
  exception when insufficient_privilege then
    null;
  end;
  update public.products set product_name = 'staff edit' where id = 'check-pa';
  get diagnostics v_changed = row_count;
  if v_changed <> 0 then raise exception 'FAIL 2.2: staff updated a product'; end if;
  delete from public.products where id = 'check-pa';
  get diagnostics v_changed = row_count;
  if v_changed <> 0 then raise exception 'FAIL 2.2: staff deleted a product'; end if;

  -- 2.3 staff cannot give itself the admin role. The single-admin trigger fires before the RLS check,
  -- so either error is a refusal. A plain role link is refused by RLS alone.
  begin
    insert into public.user_roles (user_id, role_id) values ('6f1e0000-0000-4000-8000-0000000000a1', v_admin);
    raise exception 'FAIL 2.3: staff inserted an admin role link';
  exception when others then
    if sqlstate <> '42501' and sqlerrm <> 'a workspace has exactly one admin' then raise; end if;
  end;
  begin
    insert into public.user_roles (user_id, role_id)
    values ('6f1e0000-0000-4000-8000-00000000000a', (select id from public.roles where name = 'ROLE_USER'));
    raise exception 'FAIL 2.3: staff inserted a role link for another user';
  exception when insufficient_privilege then
    null;
  end;

  -- 2.4 staff sees only its own users row and its own role links.
  select count(*) into v_seen from public.users;
  if v_seen <> 1 then raise exception 'FAIL 2.4: staff sees % users, expected 1', v_seen; end if;
  select count(*) into v_seen from public.user_roles;
  if v_seen <> 1 then raise exception 'FAIL 2.4: staff sees % role links, expected 1', v_seen; end if;

  -- 2.5 staff reads public configs only, and cannot write configs.
  select count(*) into v_seen from public.configs where used_for not in ('BRANDING', 'PREFERENCE');
  if v_seen <> 0 then raise exception 'FAIL 2.5: staff reads private configs'; end if;
  select count(*) into v_seen from public.configs where id = 'check-ca1';
  if v_seen <> 1 then raise exception 'FAIL 2.5: staff cannot read public configs'; end if;
  update public.configs set value = '#ffffff' where id = 'check-ca1';
  get diagnostics v_changed = row_count;
  if v_changed <> 0 then raise exception 'FAIL 2.5: staff updated a config'; end if;
  reset role;

  -- 2.6 the admin can add a staff member, and cannot add a second admin to the tenant.
  set local role authenticated;
  perform set_config('request.jwt.claims', '{"sub":"6f1e0000-0000-4000-8000-00000000000a"}', true);
  insert into public.users (id, email, fullname, enabled)
  values ('6f1e0000-0000-4000-8000-0000000000a2', 'staff-a2@example.invalid', 'Staff A2', true);
  insert into public.user_roles (user_id, role_id)
  values ('6f1e0000-0000-4000-8000-0000000000a2', (select id from public.roles where name = 'ROLE_USER'));
  begin
    insert into public.user_roles (user_id, role_id) values ('6f1e0000-0000-4000-8000-0000000000a1', v_admin);
    raise exception 'FAIL 2.6: a second admin was added';
  exception when others then
    if sqlerrm <> 'a workspace has exactly one admin' then raise; end if;
  end;
  reset role;

  -- 2.7 the new staff row belongs to tenant A.
  if (select tenant_id from public.users where id = '6f1e0000-0000-4000-8000-0000000000a2') is distinct from v_a then
    raise exception 'FAIL 2.7: a user created by admin A is not in tenant A';
  end if;

  -- 2.8 the admin of tenant B can also be admin of B only.
  begin
    insert into public.user_roles (user_id, role_id, tenant_id)
    values ('6f1e0000-0000-4000-8000-00000000000b', v_admin, v_a);
    raise exception 'FAIL 2.8: the owner inserted a second admin into tenant A';
  exception when others then
    if sqlerrm <> 'a workspace has exactly one admin' then raise; end if;
  end;
end $$;

-- -----------------------------------------------------------------------------
-- Group 3: public lookup (get_tenant).
-- -----------------------------------------------------------------------------
do $$
declare
  v_tenant jsonb;
begin
  set local role anon;
  perform set_config('request.jwt.claims', '{}', true);
  v_tenant := public.get_tenant('Check-A');
  reset role;

  -- 3.1 anon reads the tenant by slug, ignoring case.
  if v_tenant is null or v_tenant ->> 'slug' <> 'check-a' or v_tenant ->> 'status' <> 'active' then
    raise exception 'FAIL 3.1: get_tenant did not return tenant check-a (got %)', v_tenant;
  end if;
  -- 3.2 only active public configs are in branding.
  if jsonb_array_length(v_tenant -> 'branding') <> 2 then
    raise exception 'FAIL 3.2: branding has % rows, expected 2 (BRANDING and PREFERENCE, active only)', jsonb_array_length(v_tenant -> 'branding');
  end if;
  if v_tenant::text like '%secret-a%' or v_tenant::text like '%INTEGRATION%' then
    raise exception 'FAIL 3.2: a private config leaked through get_tenant';
  end if;
  if v_tenant::text like '%aa0000%' then
    raise exception 'FAIL 3.2: a config of another tenant leaked through get_tenant';
  end if;
  -- 3.3 an unknown slug returns null.
  if public.get_tenant('no-such-tenant') is not null then
    raise exception 'FAIL 3.3: get_tenant returned a tenant for an unknown slug';
  end if;
  -- 3.4 a suspended tenant is returned with its status, so the app can refuse it.
  if public.get_tenant('check-c') ->> 'status' <> 'suspended' then
    raise exception 'FAIL 3.4: suspended status not returned';
  end if;
end $$;

-- -----------------------------------------------------------------------------
-- Group 4: tenants table, slugs and platform admins.
-- -----------------------------------------------------------------------------
do $$
declare
  v_seen int;
  v_list int;
begin
  -- 4.1 clients cannot read the tenants or platform_admins tables.
  set local role authenticated;
  perform set_config('request.jwt.claims', '{"sub":"6f1e0000-0000-4000-8000-00000000000a"}', true);
  begin
    perform 1 from public.tenants;
    raise exception 'FAIL 4.1: a client read public.tenants';
  exception when insufficient_privilege then
    null;
  end;
  begin
    perform 1 from public.platform_admins;
    raise exception 'FAIL 4.1: a client read public.platform_admins';
  exception when insufficient_privilege then
    null;
  end;

  -- 4.2 a tenant admin is not a platform admin, and cannot use platform functions.
  if public.is_platform_admin() then raise exception 'FAIL 4.2: a tenant admin counts as platform admin'; end if;
  begin
    perform public.platform_list_tenants();
    raise exception 'FAIL 4.2: a tenant admin listed tenants';
  exception when others then
    if sqlerrm <> 'not allowed' then raise; end if;
  end;
  begin
    perform public.platform_set_tenant_status('check-a', 'suspended');
    raise exception 'FAIL 4.2: a tenant admin changed a tenant status';
  exception when others then
    if sqlerrm <> 'not allowed' then raise; end if;
  end;
  reset role;

  -- 4.3 the platform admin lists tenants and changes status, but sees no tenant data.
  set local role authenticated;
  perform set_config('request.jwt.claims', '{"sub":"6f1e0000-0000-4000-8000-0000000000f1"}', true);
  if not public.is_platform_admin() then raise exception 'FAIL 4.3: platform admin not recognized'; end if;
  select count(*) into v_list from public.platform_list_tenants() where slug like 'check-%';
  if v_list <> 3 then raise exception 'FAIL 4.3: platform admin lists % check tenants, expected 3', v_list; end if;
  if (select admin_email from public.platform_list_tenants() where slug = 'check-a') <> 'admin-a@example.invalid' then
    raise exception 'FAIL 4.3: tenant admin email missing from the list';
  end if;
  perform public.platform_set_tenant_status('check-c', 'active');
  select count(*) into v_seen from public.products;
  if v_seen <> 0 then raise exception 'FAIL 4.3: the platform admin reads % tenant products', v_seen; end if;
  begin
    perform public.platform_set_tenant_status('check-c', 'deleted');
    raise exception 'FAIL 4.3: an unknown status was accepted';
  exception when others then
    if sqlerrm <> 'unknown status' then raise; end if;
  end;
  reset role;
  if (select status from public.tenants where slug = 'check-c') <> 'active' then
    raise exception 'FAIL 4.3: status change not stored';
  end if;

  -- 4.4 reserved and badly shaped slugs are refused by the table.
  begin
    insert into public.tenants (slug, name) values ('platform', 'X');
    raise exception 'FAIL 4.4: reserved slug accepted';
  exception when check_violation then
    null;
  end;
  begin
    insert into public.tenants (slug, name) values ('Bad Slug', 'X');
    raise exception 'FAIL 4.4: slug with a space accepted';
  exception when check_violation then
    null;
  end;
  begin
    insert into public.tenants (slug, name) values ('ab', 'X');
    raise exception 'FAIL 4.4: short slug accepted';
  exception when check_violation then
    null;
  end;
end $$;

-- -----------------------------------------------------------------------------
-- Group 5: logo storage. Skipped when the project has no storage schema.
-- -----------------------------------------------------------------------------
do $$
declare
  v_a uuid := (select id from public.tenants where slug = 'check-a');
  v_b uuid := (select id from public.tenants where slug = 'check-b');
begin
  if to_regclass('storage.objects') is null then
    raise notice 'storage schema not found, group 5 skipped';
    return;
  end if;
  -- 5.1 bucket settings.
  if not exists (select 1 from storage.buckets where id = 'tenant-assets' and public and file_size_limit = 1048576
                   and not ('image/svg+xml' = any (allowed_mime_types))) then
    raise exception 'FAIL 5.1: bucket tenant-assets is missing or has wrong limits';
  end if;

  -- 5.2 the admin writes inside its own tenant folder only.
  set local role authenticated;
  perform set_config('request.jwt.claims', '{"sub":"6f1e0000-0000-4000-8000-00000000000a"}', true);
  insert into storage.objects (bucket_id, name) values ('tenant-assets', v_a::text || '/logo.png');
  begin
    insert into storage.objects (bucket_id, name) values ('tenant-assets', v_b::text || '/logo.png');
    raise exception 'FAIL 5.2: admin A wrote into the folder of tenant B';
  exception when insufficient_privilege then
    null;
  end;
  begin
    insert into storage.objects (bucket_id, name) values ('tenant-assets', 'logo.png');
    raise exception 'FAIL 5.2: admin A wrote outside a tenant folder';
  exception when insufficient_privilege then
    null;
  end;

  -- 5.3 staff cannot write.
  perform set_config('request.jwt.claims', '{"sub":"6f1e0000-0000-4000-8000-0000000000a1"}', true);
  begin
    insert into storage.objects (bucket_id, name) values ('tenant-assets', v_a::text || '/staff.png');
    raise exception 'FAIL 5.3: staff wrote a logo';
  exception when insufficient_privilege then
    null;
  end;
  reset role;
end $$;

rollback;
