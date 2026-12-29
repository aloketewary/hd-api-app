-- Tenant isolation: tenant_id on every business table, enforced by row level security.
-- Depends on 20261226000000_tenants.sql.
-- Tables covered: users, user_roles, products, product_unit, configs. The roles table stays shared and read-only.
-- Existing rows move to the first tenant. If rows exist and no tenant does, a 'legacy' tenant is created.
-- A user belongs to exactly one tenant, because Supabase Auth has one account per email.
-- A tenant has at most one ROLE_ADMIN. Only that admin may write users, user_roles, configs, products
-- and product_unit. Other users read their own tenant's products and units.

-- Rows of these used_for values in configs are public: anyone who knows the slug can read them through
-- get_tenant, before login. Every other used_for is private to the tenant. Never store secrets in public rows.
create or replace function public.is_public_config(p_used_for text)
returns boolean
language sql
immutable
set search_path = ''
as $$
  select p_used_for in ('BRANDING', 'PREFERENCE');
$$;
grant execute on function public.is_public_config(text) to anon, authenticated;

-- 1. users.tenant_id first, because current_tenant_id() reads it.
alter table public.users
  add column if not exists tenant_id uuid references public.tenants (id) on delete cascade;

-- The tenant of the signed-in user, or null for anon, for users without a row, and for suspended tenants.
-- Security definer, so it reads users without going through the users policies.
create or replace function public.current_tenant_id()
returns uuid
language sql
stable
security definer
set search_path = ''
as $$
  select u.tenant_id
    from public.users as u
    join public.tenants as t on t.id = u.tenant_id
   where u.id = auth.uid()::text
     and t.status = 'active';
$$;
revoke execute on function public.current_tenant_id() from public;
grant execute on function public.current_tenant_id() to anon, authenticated;

do $$
declare
  v_tables text[] := array['users', 'user_roles', 'products', 'product_unit', 'configs'];
  v_table text;
  v_rows bigint;
  v_total bigint := 0;
  v_default uuid;
begin
  -- 2. The tenant that receives existing rows.
  select t.id into v_default from public.tenants as t order by t.created_at limit 1;
  if v_default is null then
    foreach v_table in array v_tables loop
      execute format('select count(*) from public.%I', v_table) into v_rows;
      v_total := v_total + v_rows;
    end loop;
    if v_total > 0 then
      insert into public.tenants (slug, name) values ('legacy', 'Legacy') returning id into v_default;
      raise notice 'Existing rows moved to the "legacy" tenant. Rename it in public.tenants if needed.';
    end if;
  end if;

  -- 3. Column, backfill, default, not null, index. Every table gets the same treatment.
  foreach v_table in array v_tables loop
    execute format(
      'alter table public.%I add column if not exists tenant_id uuid references public.tenants (id) on delete cascade',
      v_table);
    if v_default is not null then
      execute format('update public.%I set tenant_id = $1 where tenant_id is null', v_table) using v_default;
    end if;
    execute format('alter table public.%I alter column tenant_id set default public.current_tenant_id()', v_table);
    execute format('alter table public.%I alter column tenant_id set not null', v_table);
    execute format('create index if not exists %I on public.%I (tenant_id)', v_table || '_tenant_id_idx', v_table);

    -- 4. Row level security on. The restrictive policy is ANDed with every other policy, so an older permissive
    -- policy cannot widen access. Anon sees nothing because current_tenant_id() is null for anon.
    execute format('alter table public.%I enable row level security', v_table);
    execute format('revoke all on public.%I from anon', v_table);
    execute format('grant select, insert, update, delete on public.%I to authenticated', v_table);
    execute format('drop policy if exists tenant_isolation_guard on public.%I', v_table);
    execute format($p$
      create policy tenant_isolation_guard on public.%I
        as restrictive for all to anon, authenticated
        using (tenant_id = (select public.current_tenant_id()))
        with check (tenant_id = (select public.current_tenant_id()))$p$, v_table);
  end loop;
end $$;

-- Rows made without an id (the Excel import, the config screen) get one. It is a UUID, so ids cannot
-- collide across tenants.
alter table public.products alter column id set default gen_random_uuid()::text;
alter table public.product_unit alter column id set default gen_random_uuid()::text;
alter table public.configs alter column id set default gen_random_uuid()::text;

-- True when the signed-in user holds ROLE_ADMIN in its own tenant.
create or replace function public.is_tenant_admin()
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select exists (
    select 1
      from public.user_roles as ur
      join public.roles as r on r.id = ur.role_id
     where ur.user_id = auth.uid()::text
       and ur.tenant_id = (select public.current_tenant_id())
       and r.name = 'ROLE_ADMIN'
  );
$$;
revoke execute on function public.is_tenant_admin() from public;
grant execute on function public.is_tenant_admin() to anon, authenticated;

-- 5. Who may do what inside a tenant. These permissive policies sit under the tenant guard above.
alter table public.roles enable row level security;
revoke all on public.roles from anon;
grant select on public.roles to authenticated;
drop policy if exists roles_read on public.roles;
create policy roles_read on public.roles for select to authenticated using (true);

-- users and user_roles: each user reads its own rows. The tenant admin reads and writes all of its tenant.
drop policy if exists users_read on public.users;
create policy users_read on public.users for select to authenticated
  using (id = auth.uid()::text or (select public.is_tenant_admin()));
drop policy if exists users_admin_write on public.users;
create policy users_admin_write on public.users for all to authenticated
  using ((select public.is_tenant_admin())) with check ((select public.is_tenant_admin()));

drop policy if exists user_roles_read on public.user_roles;
create policy user_roles_read on public.user_roles for select to authenticated
  using (user_id = auth.uid()::text or (select public.is_tenant_admin()));
drop policy if exists user_roles_admin_write on public.user_roles;
create policy user_roles_admin_write on public.user_roles for all to authenticated
  using ((select public.is_tenant_admin())) with check ((select public.is_tenant_admin()));

-- products and product_unit: every tenant user reads, the tenant admin writes.
drop policy if exists products_read on public.products;
create policy products_read on public.products for select to authenticated using (true);
drop policy if exists products_admin_write on public.products;
create policy products_admin_write on public.products for all to authenticated
  using ((select public.is_tenant_admin())) with check ((select public.is_tenant_admin()));

drop policy if exists product_unit_read on public.product_unit;
create policy product_unit_read on public.product_unit for select to authenticated using (true);
drop policy if exists product_unit_admin_write on public.product_unit;
create policy product_unit_admin_write on public.product_unit for all to authenticated
  using ((select public.is_tenant_admin())) with check ((select public.is_tenant_admin()));

-- configs: tenant users read the public rows, the tenant admin reads and writes all rows.
drop policy if exists configs_read on public.configs;
create policy configs_read on public.configs for select to authenticated
  using (public.is_public_config(used_for) or (select public.is_tenant_admin()));
drop policy if exists configs_admin_write on public.configs;
create policy configs_admin_write on public.configs for all to authenticated
  using ((select public.is_tenant_admin())) with check ((select public.is_tenant_admin()));

-- 6. At most one ROLE_ADMIN per tenant. To hand a workspace to a new admin, remove the old link first.
create or replace function public.enforce_single_admin()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  if exists (select 1 from public.roles as r where r.id = new.role_id and r.name = 'ROLE_ADMIN')
     and exists (
       select 1 from public.user_roles as ur
        where ur.tenant_id = new.tenant_id
          and ur.role_id = new.role_id
          and ur.user_id <> new.user_id
     ) then
    raise exception 'a workspace has exactly one admin';
  end if;
  return new;
end;
$$;
drop trigger if exists user_roles_single_admin on public.user_roles;
create trigger user_roles_single_admin
  before insert or update on public.user_roles
  for each row execute function public.enforce_single_admin();

-- 7. created_by and modified_by come from the session, not from the client. Calls without a session
-- (the service role, the SQL editor) keep the values they pass.
create or replace function public.stamp_audit()
returns trigger
language plpgsql
set search_path = ''
as $$
begin
  if tg_op = 'INSERT' then
    new.created_by := coalesce(auth.uid()::text, new.created_by);
    new.created_date := coalesce(new.created_date, now());
  else
    new.created_by := old.created_by;
    new.created_date := old.created_date;
    new.modified_by := coalesce(auth.uid()::text, new.modified_by);
    new.modified_date := now();
  end if;
  return new;
end;
$$;
drop trigger if exists configs_stamp_audit on public.configs;
create trigger configs_stamp_audit before insert or update on public.configs
  for each row execute function public.stamp_audit();
drop trigger if exists product_unit_stamp_audit on public.product_unit;
create trigger product_unit_stamp_audit before insert or update on public.product_unit
  for each row execute function public.stamp_audit();
drop trigger if exists products_stamp_audit on public.products;
create trigger products_stamp_audit before insert or update on public.products
  for each row execute function public.stamp_audit();
