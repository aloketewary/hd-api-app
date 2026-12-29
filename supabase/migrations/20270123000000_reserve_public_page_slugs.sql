-- The public pages /about, /contact, /privacy and /terms are routed before a workspace address,
-- so no workspace may use those words. Keep in sync with RESERVED_TENANT_SLUGS in src/app/core/tenant/tenant-slug.ts.
-- The check constraint only runs on insert and update, so a workspace that already holds one of these words keeps working
-- in the database but is shadowed by the page. Rename such a workspace before applying this.
create or replace function public.is_reserved_tenant_slug(p_slug text)
returns boolean
language sql
immutable
set search_path = ''
as $$
  select p_slug in ('platform', 'status-error', 'auth', 'home', 'admin', 'set-password',
                    'api', 'assets', 'login', 'logout', 'null', 'undefined',
                    'about', 'contact', 'privacy', 'terms');
$$;
