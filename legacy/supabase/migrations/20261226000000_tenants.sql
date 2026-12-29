-- Tenants: one row per company, plus the platform admins who manage them.
-- Depends on 20261225012845_first_run_setup.sql (app_settings, read once for the backfill).
-- Additive: no existing table is altered here. 20261226010000_tenant_isolation.sql adds tenant_id and RLS
-- to the business tables, and 20261226020000_tenant_platform.sql adds the public lookup and platform functions.
-- Workspaces are created by a platform admin through the create-tenant Edge Function, not by visitors.

-- Path words the app routes use. A tenant slug can never be one of them.
-- Keep in sync with RESERVED_TENANT_SLUGS in src/app/shared/util/tenant-slug.ts.
create or replace function public.is_reserved_tenant_slug(p_slug text)
returns boolean
language sql
immutable
set search_path = ''
as $$
  select p_slug in ('platform', 'setup', 'status-error', 'workspace-not-found', 'auth', 'home', 'admin',
                    'api', 'assets', 'login', 'logout', 'null', 'undefined');
$$;

create table if not exists public.tenants (
  id uuid primary key default gen_random_uuid(),
  slug text not null unique,
  name text not null,
  status text not null default 'active',
  created_at timestamptz not null default now(),
  constraint tenants_slug_format check (
    slug ~ '^[a-z0-9]+(-[a-z0-9]+)*$' and char_length(slug) between 3 and 40
  ),
  constraint tenants_slug_not_reserved check (not public.is_reserved_tenant_slug(slug)),
  constraint tenants_status_known check (status in ('active', 'suspended'))
);

alter table public.tenants enable row level security;
revoke all on public.tenants from anon, authenticated;

-- People who run the platform. They are not tenant users: they have no users row, no role in public.roles,
-- and no access to tenant data through RLS. Only the database owner and the service role can change this table.
create table if not exists public.platform_admins (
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

-- A project that finished the old single-company setup keeps its company as the first tenant.
do $$
declare
  v_name text;
  v_slug text;
begin
  if exists (select 1 from public.tenants) then
    return;
  end if;
  select s.company_name
    into v_name
    from public.app_settings as s
   where s.id = true
     and s.setup_completed
     and s.company_name is not null;
  if v_name is null then
    return;
  end if;
  v_slug := btrim(left(btrim(regexp_replace(lower(btrim(v_name)), '[^a-z0-9]+', '-', 'g'), '-'), 40), '-');
  if v_slug = '' then
    v_slug := 'company';
  elsif char_length(v_slug) < 3 then
    v_slug := v_slug || '-co';
  end if;
  if public.is_reserved_tenant_slug(v_slug) then
    v_slug := v_slug || '-co';
  end if;
  insert into public.tenants (slug, name) values (v_slug, v_name);
end $$;
