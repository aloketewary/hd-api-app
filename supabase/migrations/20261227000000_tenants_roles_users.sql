-- Fresh schema, part 1: tenants, platform admins, permissions, roles and users.
-- Written for an EMPTY Supabase project. The old schema (legacy/supabase) used different table shapes under the
-- same names (users, roles, configs), so do not apply this to the project that holds the old tables.
--
-- Model:
--   * A tenant is one company. Its people sign in at /<slug>/auth/login.
--   * A user belongs to exactly one tenant and has exactly one role. Supabase Auth has one account per email.
--   * Roles belong to a tenant and are edited by the tenant. A role is a name plus a set of permissions taken from
--     the fixed catalog in public.permissions. Every tenant gets a locked "Admin" role (all permissions) plus
--     "Manager" and "Staff" roles that it may change or delete.
--   * Nobody can grant a permission they do not hold themselves, and nobody can change their own role.
--   * A workspace always keeps at least one enabled user with the Admin role.
--   * Platform admins run the service. They are not tenant users and RLS shows them no tenant data.

-- Path words the app routes use. A tenant slug can never be one of them.
-- Keep in sync with RESERVED_TENANT_SLUGS in src/app/core/tenant/tenant-slug.ts.
create or replace function public.is_reserved_tenant_slug(p_slug text)
returns boolean
language sql
immutable
set search_path = ''
as $$
  select p_slug in ('platform', 'status-error', 'auth', 'home', 'admin', 'set-password',
                    'api', 'assets', 'login', 'logout', 'null', 'undefined');
$$;

create table public.tenants (
  id uuid primary key default gen_random_uuid(),
  slug text not null unique,
  name text not null,
  status text not null default 'active',
  created_at timestamptz not null default now(),
  constraint tenants_slug_format check (
    slug ~ '^[a-z0-9]+(-[a-z0-9]+)*$' and char_length(slug) between 3 and 40
  ),
  constraint tenants_slug_not_reserved check (not public.is_reserved_tenant_slug(slug)),
  constraint tenants_name_length check (char_length(btrim(name)) between 1 and 200),
  constraint tenants_status_known check (status in ('active', 'suspended'))
);

alter table public.tenants enable row level security;
revoke all on public.tenants from anon, authenticated;

-- People who run the platform. Only the database owner and the service role can change this table.
create table public.platform_admins (
  user_id uuid primary key references auth.users (id) on delete cascade,
  created_at timestamptz not null default now()
);

alter table public.platform_admins enable row level security;
revoke all on public.platform_admins from anon, authenticated;

create or replace function public.is_platform_admin()
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select exists (select 1 from public.platform_admins as p where p.user_id = auth.uid());
$$;
revoke execute on function public.is_platform_admin() from public;
grant execute on function public.is_platform_admin() to anon, authenticated;

-- The fixed catalog of things a role can allow. New features add rows here in a later migration.
create table public.permissions (
  code text primary key,
  group_name text not null,
  description text not null,
  sort_order int not null
);

insert into public.permissions (code, group_name, description, sort_order) values
  ('products.view', 'Products', 'See products, variants, prices and units.', 1),
  ('products.manage', 'Products', 'Add, edit, import and remove products, variants and units.', 2),
  ('users.manage', 'People', 'See everyone in the workspace, add users, change their role and disable them.', 3),
  ('roles.manage', 'People', 'Create, edit and delete roles.', 4),
  ('settings.manage', 'Workspace', 'Change the workspace name, colour and logo.', 5);

alter table public.permissions enable row level security;
revoke all on public.permissions from anon;
grant select on public.permissions to authenticated;
create policy permissions_read on public.permissions for select to authenticated using (true);

create table public.roles (
  id uuid primary key default gen_random_uuid(),
  tenant_id uuid not null references public.tenants (id) on delete cascade,
  name text not null,
  description text not null default '',
  -- The locked Admin role. It holds every permission and cannot be edited or deleted.
  is_system boolean not null default false,
  created_at timestamptz not null default now(),
  -- Lets other tables point at (tenant_id, id), so a row can never reference another tenant's role.
  unique (tenant_id, id),
  constraint roles_name_length check (char_length(btrim(name)) between 1 and 60),
  constraint roles_description_length check (char_length(description) <= 300)
);

create unique index roles_name_idx on public.roles (tenant_id, lower(name));
create unique index roles_one_system_idx on public.roles (tenant_id) where is_system;

create table public.role_permissions (
  tenant_id uuid not null,
  role_id uuid not null,
  permission_code text not null references public.permissions (code),
  primary key (role_id, permission_code),
  foreign key (tenant_id, role_id) references public.roles (tenant_id, id) on delete cascade
);

create index role_permissions_tenant_id_idx on public.role_permissions (tenant_id);

create table public.users (
  id uuid primary key references auth.users (id) on delete cascade,
  tenant_id uuid not null references public.tenants (id) on delete cascade,
  email text not null unique,
  full_name text not null,
  role_id uuid not null,
  enabled boolean not null default true,
  created_at timestamptz not null default now(),
  created_by uuid,
  foreign key (tenant_id, role_id) references public.roles (tenant_id, id),
  constraint users_email_lower check (email = lower(email)),
  constraint users_full_name_length check (char_length(btrim(full_name)) between 1 and 200)
);

create index users_tenant_id_idx on public.users (tenant_id);
create index users_role_id_idx on public.users (role_id);

-- Every new tenant gets its three starting roles. Admin is locked and holds every permission.
create or replace function public.seed_tenant_roles()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_admin uuid;
  v_manager uuid;
  v_staff uuid;
begin
  insert into public.roles (tenant_id, name, description, is_system)
  values (new.id, 'Admin', 'Full access. This role cannot be changed or deleted.', true)
  returning id into v_admin;
  insert into public.roles (tenant_id, name, description)
  values (new.id, 'Manager', 'Edits products, prices and stock.')
  returning id into v_manager;
  insert into public.roles (tenant_id, name, description)
  values (new.id, 'Staff', 'Looks up products and prices.')
  returning id into v_staff;

  insert into public.role_permissions (tenant_id, role_id, permission_code)
  select new.id, v_admin, p.code from public.permissions as p;
  insert into public.role_permissions (tenant_id, role_id, permission_code) values
    (new.id, v_manager, 'products.view'),
    (new.id, v_manager, 'products.manage'),
    (new.id, v_staff, 'products.view');
  return new;
end;
$$;

create trigger tenants_seed_roles
  after insert on public.tenants
  for each row execute function public.seed_tenant_roles();

-- Does this user hold a permission right now? False for unknown users, disabled users and suspended tenants.
-- Internal: clients call has_permission() below, which asks about themselves.
create or replace function public.user_has_permission(p_user uuid, p_permission text)
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select exists (
    select 1
      from public.users as u
      join public.tenants as t on t.id = u.tenant_id and t.status = 'active'
      join public.role_permissions as rp on rp.role_id = u.role_id and rp.tenant_id = u.tenant_id
     where u.id = p_user
       and u.enabled
       and rp.permission_code = p_permission
  );
$$;
revoke execute on function public.user_has_permission(uuid, text) from public, anon, authenticated;

create or replace function public.has_permission(p_permission text)
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select public.user_has_permission(auth.uid(), p_permission);
$$;
revoke execute on function public.has_permission(text) from public;
grant execute on function public.has_permission(text) to anon, authenticated;

-- Does the user hold every permission the role carries? Nobody may hand out more than they hold.
create or replace function public.holds_all_permissions_of(p_user uuid, p_role_id uuid)
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select not exists (
    select 1
      from public.role_permissions as rp
     where rp.role_id = p_role_id
       and not public.user_has_permission(p_user, rp.permission_code)
  );
$$;
revoke execute on function public.holds_all_permissions_of(uuid, uuid) from public, anon, authenticated;

create or replace function public.can_give_role(p_role_id uuid)
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select public.holds_all_permissions_of(auth.uid(), p_role_id);
$$;
revoke execute on function public.can_give_role(uuid) from public;
grant execute on function public.can_give_role(uuid) to anon, authenticated;

-- The tenant of the signed-in user, or null for anon, for users without a row, for disabled users,
-- and for suspended tenants. Every tenant policy keys off this, so disabling a user or suspending a
-- tenant locks the data at once. Security definer, so it reads users without going through the users policies.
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
   where u.id = auth.uid()
     and u.enabled
     and t.status = 'active';
$$;
revoke execute on function public.current_tenant_id() from public;
grant execute on function public.current_tenant_id() to anon, authenticated;

-- The signed-in user as the app needs it: name, role and permissions. Null when the user is disabled,
-- has no row, or belongs to a suspended tenant. Security invoker, so row level security applies.
create or replace function public.my_profile()
returns jsonb
language sql
stable
set search_path = ''
as $$
  select jsonb_build_object(
    'id', u.id,
    'email', u.email,
    'fullName', u.full_name,
    'roleId', u.role_id,
    'roleName', r.name,
    'tenantId', u.tenant_id,
    'permissions', coalesce((
      select jsonb_agg(rp.permission_code order by rp.permission_code)
        from public.role_permissions as rp
       where rp.role_id = u.role_id
    ), '[]'::jsonb)
  )
  from public.users as u
  join public.roles as r on r.id = u.role_id
  where u.id = auth.uid();
$$;
revoke execute on function public.my_profile() from public, anon;
grant execute on function public.my_profile() to authenticated;

-- Row level security: roles.
--   * restrictive guard: every statement stays inside the caller's own tenant.
--   * select: every member reads the roles of the workspace.
--   * write: roles.manage, never on the locked Admin role, and only the name and description columns.
alter table public.roles enable row level security;
revoke all on public.roles from anon;
revoke all on public.roles from authenticated;
grant select on public.roles to authenticated;
grant insert (name, description) on public.roles to authenticated;
grant update (name, description) on public.roles to authenticated;
grant delete on public.roles to authenticated;

-- tenant_id defaults to the caller's tenant for rows made by clients.
alter table public.roles alter column tenant_id set default public.current_tenant_id();

create policy roles_tenant_guard on public.roles
  as restrictive for all to anon, authenticated
  using (tenant_id = (select public.current_tenant_id()))
  with check (tenant_id = (select public.current_tenant_id()));

create policy roles_read on public.roles for select to authenticated using (true);

create policy roles_insert on public.roles for insert to authenticated
  with check (not is_system and (select public.has_permission('roles.manage')));

create policy roles_update on public.roles for update to authenticated
  using (not is_system and (select public.has_permission('roles.manage')))
  with check (not is_system and (select public.has_permission('roles.manage')));

create policy roles_delete on public.roles for delete to authenticated
  using (not is_system and (select public.has_permission('roles.manage')));

-- Row level security: role_permissions. A permission can be added to a role only by someone who holds it.
alter table public.role_permissions enable row level security;
revoke all on public.role_permissions from anon;
revoke all on public.role_permissions from authenticated;
grant select on public.role_permissions to authenticated;
grant insert (tenant_id, role_id, permission_code) on public.role_permissions to authenticated;
grant delete on public.role_permissions to authenticated;

alter table public.role_permissions alter column tenant_id set default public.current_tenant_id();

create policy role_permissions_tenant_guard on public.role_permissions
  as restrictive for all to anon, authenticated
  using (tenant_id = (select public.current_tenant_id()))
  with check (tenant_id = (select public.current_tenant_id()));

create policy role_permissions_read on public.role_permissions for select to authenticated using (true);

create policy role_permissions_insert on public.role_permissions for insert to authenticated
  with check (
    (select public.has_permission('roles.manage'))
    and (select public.has_permission(permission_code))
    and not exists (select 1 from public.roles as r where r.id = role_id and r.is_system)
  );

create policy role_permissions_delete on public.role_permissions for delete to authenticated
  using (
    (select public.has_permission('roles.manage'))
    and not exists (select 1 from public.roles as r where r.id = role_id and r.is_system)
  );

-- Row level security: users.
--   * select: a user reads its own row, users.manage reads the whole tenant.
--   * update: users.manage, never on your own row, only on users whose current role you fully cover, and only to a
--     role whose permissions you all hold. So nobody can demote, disable or promote someone above their own access.
--     Only full_name, role_id and enabled can change (column grant).
--   * no insert or delete for clients. Users are created by the Edge Functions, which also create the sign-in account.
alter table public.users enable row level security;
revoke all on public.users from anon;
revoke all on public.users from authenticated;
grant select on public.users to authenticated;
grant update (full_name, role_id, enabled) on public.users to authenticated;

create policy users_tenant_guard on public.users
  as restrictive for all to anon, authenticated
  using (tenant_id = (select public.current_tenant_id()))
  with check (tenant_id = (select public.current_tenant_id()));

create policy users_read on public.users for select to authenticated
  using (id = auth.uid() or (select public.has_permission('users.manage')));

create policy users_update on public.users for update to authenticated
  using (id <> auth.uid() and (select public.has_permission('users.manage')) and (select public.can_give_role(role_id)))
  with check ((select public.has_permission('users.manage')) and (select public.can_give_role(role_id)));

-- A workspace always keeps at least one enabled user with the Admin role. Demoting, disabling or deleting the
-- last one is refused. A delete that comes from deleting the tenant itself is allowed: the tenant row is gone by then.
create or replace function public.keep_one_admin()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  if old.enabled
     and exists (select 1 from public.roles as r where r.id = old.role_id and r.is_system)
     and (tg_op = 'DELETE'
          or not exists (select 1 from public.roles as r where r.id = new.role_id and r.is_system)
          or not new.enabled)
     and exists (select 1 from public.tenants as t where t.id = old.tenant_id)
     and not exists (
       select 1
         from public.users as u
         join public.roles as r on r.id = u.role_id and r.is_system
        where u.tenant_id = old.tenant_id
          and u.enabled
          and u.id <> old.id
     ) then
    raise exception 'a workspace needs at least one enabled admin';
  end if;
  if tg_op = 'DELETE' then
    return old;
  end if;
  return new;
end;
$$;

create trigger users_keep_one_admin
  before update or delete on public.users
  for each row execute function public.keep_one_admin();

-- Called by the create-user Edge Function (service role only) to decide, before any invitation email goes out,
-- whether the actor may add a user with this role. Returns null when it is fine, otherwise a short reason.
create or replace function public.member_request_problem(p_actor uuid, p_role_id uuid)
returns text
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  v_tenant uuid;
begin
  select u.tenant_id
    into v_tenant
    from public.users as u
    join public.tenants as t on t.id = u.tenant_id and t.status = 'active'
   where u.id = p_actor and u.enabled;
  if v_tenant is null or not public.user_has_permission(p_actor, 'users.manage') then
    return 'You are not allowed to add users.';
  end if;
  if not exists (select 1 from public.roles as r where r.id = p_role_id and r.tenant_id = v_tenant) then
    return 'Choose a valid role.';
  end if;
  if not public.holds_all_permissions_of(p_actor, p_role_id) then
    return 'You can only give a role that has no more access than your own.';
  end if;
  return null;
end;
$$;
revoke execute on function public.member_request_problem(uuid, uuid) from public, anon, authenticated;

-- Called by the create-user Edge Function (service role only) once the sign-in account exists.
create or replace function public.create_member(
  p_actor uuid,
  p_user_id uuid,
  p_email text,
  p_full_name text,
  p_role_id uuid
)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_problem text;
begin
  v_problem := public.member_request_problem(p_actor, p_role_id);
  if v_problem is not null then
    raise exception '%', v_problem;
  end if;
  insert into public.users (id, tenant_id, email, full_name, role_id, created_by)
  select p_user_id, u.tenant_id, lower(btrim(p_email)), btrim(p_full_name), p_role_id, p_actor
    from public.users as u
   where u.id = p_actor;
end;
$$;
revoke execute on function public.create_member(uuid, uuid, text, text, uuid) from public, anon, authenticated;
