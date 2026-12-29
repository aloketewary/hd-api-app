-- Public tenant lookup and the platform admin functions.
-- Depends on 20261226010000_tenant_isolation.sql.
-- Also drops the single-company first-run setup functions. Workspaces are now created by a platform admin
-- (see supabase/functions/create-tenant). public.app_settings is no longer read by anything and is left in place.

drop function if exists public.get_setup_status();
drop function if exists public.begin_setup(text, text, text, text);
drop function if exists public.complete_setup();
drop function if exists public.generate_setup_code();

-- Public lookup by slug, for the login page before anyone signs in. Returns null when no tenant has that slug.
-- branding holds only active configs rows whose used_for is public (is_public_config).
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
      select jsonb_agg(jsonb_build_object('key', c.key, 'value', c.value, 'usedFor', c.used_for) order by c.key)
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

-- Platform dashboard: every tenant with its admin and user count.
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
              from public.user_roles as ur
              join public.roles as r on r.id = ur.role_id and r.name = 'ROLE_ADMIN'
              join public.users as u on u.id = ur.user_id
             where ur.tenant_id = t.id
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
