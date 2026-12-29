-- Fresh schema, part 2: per-tenant configs, the public tenant lookup and the platform admin functions.
-- Depends on 20261227000000_tenants_roles_users.sql.

-- Rows of these used_for values are public: anyone who knows the slug can read them through get_tenant,
-- before login. Every other used_for is private to people with settings.manage. Never store secrets in public rows.
create or replace function public.is_public_config(p_used_for text)
returns boolean
language sql
immutable
set search_path = ''
as $$
  select p_used_for in ('BRANDING', 'PREFERENCE');
$$;
grant execute on function public.is_public_config(text) to anon, authenticated;

-- created_by and updated_by come from the session. Calls without a session (the service role, the SQL editor)
-- keep the values they pass. The tenant and creation fields cannot be changed by an update.
create or replace function public.stamp_audit()
returns trigger
language plpgsql
set search_path = ''
as $$
begin
  if tg_op = 'INSERT' then
    new.created_by := coalesce(auth.uid(), new.created_by);
    new.created_at := coalesce(new.created_at, now());
  else
    new.tenant_id := old.tenant_id;
    new.created_by := old.created_by;
    new.created_at := old.created_at;
    new.updated_by := coalesce(auth.uid(), new.updated_by);
    new.updated_at := now();
  end if;
  return new;
end;
$$;

-- One row per setting. Branding uses used_for = 'BRANDING' with keys PRIMARY_COLOR, APP_NAME and LOGO_URL.
create table public.configs (
  id uuid primary key default gen_random_uuid(),
  tenant_id uuid not null default public.current_tenant_id() references public.tenants (id) on delete cascade,
  used_for text not null,
  key text not null,
  value text not null,
  is_active boolean not null default true,
  created_at timestamptz not null default now(),
  created_by uuid,
  updated_at timestamptz,
  updated_by uuid,
  unique (tenant_id, used_for, key),
  constraint configs_used_for_length check (char_length(used_for) between 1 and 100),
  constraint configs_key_length check (char_length(key) between 1 and 100),
  constraint configs_value_length check (char_length(value) <= 2000),
  -- The app writes the colour into CSS and the logo into an img tag, so both are checked here as well.
  constraint configs_primary_color_format check (
    not (used_for = 'BRANDING' and key = 'PRIMARY_COLOR') or value ~ '^#[0-9a-fA-F]{6}$'
  ),
  constraint configs_logo_in_tenant_folder check (
    not (used_for = 'BRANDING' and key = 'LOGO_URL')
    or value like '%/storage/v1/object/public/tenant-assets/' || tenant_id::text || '/%'
  )
);

create index configs_tenant_id_idx on public.configs (tenant_id);

create trigger configs_stamp_audit
  before insert or update on public.configs
  for each row execute function public.stamp_audit();

-- Tenant users read the public rows. People with settings.manage read and write every row of the tenant.
alter table public.configs enable row level security;
revoke all on public.configs from anon;
grant select, insert, update, delete on public.configs to authenticated;

create policy configs_tenant_guard on public.configs
  as restrictive for all to anon, authenticated
  using (tenant_id = (select public.current_tenant_id()))
  with check (tenant_id = (select public.current_tenant_id()));

create policy configs_read on public.configs for select to authenticated
  using (public.is_public_config(used_for) or (select public.has_permission('settings.manage')));

create policy configs_write on public.configs for all to authenticated
  using ((select public.has_permission('settings.manage')))
  with check ((select public.has_permission('settings.manage')));

-- Public lookup by slug, for the login page before anyone signs in. Returns null when no tenant has that slug.
-- branding holds only active configs rows whose used_for is public.
create or replace function public.get_tenant(p_slug text)
returns jsonb
language sql
stable
security definer
set search_path = ''
as $$
  select jsonb_build_object(
    'id', t.id,
    'slug', t.slug,
    'name', t.name,
    'status', t.status,
    'branding', coalesce((
      select jsonb_agg(jsonb_build_object('key', c.key, 'value', c.value, 'usedFor', c.used_for) order by c.used_for, c.key)
        from public.configs as c
       where c.tenant_id = t.id
         and c.is_active
         and public.is_public_config(c.used_for)
    ), '[]'::jsonb)
  )
  from public.tenants as t
  where t.slug = lower(btrim(p_slug));
$$;
revoke execute on function public.get_tenant(text) from public;
grant execute on function public.get_tenant(text) to anon, authenticated;

-- Platform dashboard: every tenant with its first admin and user count.
create or replace function public.platform_list_tenants()
returns table (
  id uuid,
  slug text,
  name text,
  status text,
  created_at timestamptz,
  admin_email text,
  user_count bigint
)
language plpgsql
stable
security definer
set search_path = ''
as $$
begin
  if not public.is_platform_admin() then
    raise exception 'not allowed';
  end if;
  return query
    select t.id, t.slug, t.name, t.status, t.created_at,
           (select u.email
              from public.users as u
              join public.roles as r on r.id = u.role_id and r.is_system
             where u.tenant_id = t.id
             order by u.created_at
             limit 1)::text,
           (select count(*) from public.users as u where u.tenant_id = t.id)
      from public.tenants as t
     order by t.created_at desc;
end;
$$;
revoke execute on function public.platform_list_tenants() from public, anon;
grant execute on function public.platform_list_tenants() to authenticated;

-- Suspending a tenant locks its data at once, because current_tenant_id() returns null for it.
create or replace function public.platform_set_tenant_status(p_slug text, p_status text)
returns void
language plpgsql
security definer
set search_path = ''
as $$
begin
  if not public.is_platform_admin() then
    raise exception 'not allowed';
  end if;
  if p_status not in ('active', 'suspended') then
    raise exception 'unknown status';
  end if;
  update public.tenants as t set status = p_status where t.slug = lower(btrim(p_slug));
  if not found then
    raise exception 'workspace not found';
  end if;
end;
$$;
revoke execute on function public.platform_set_tenant_status(text, text) from public, anon;
grant execute on function public.platform_set_tenant_status(text, text) to authenticated;
