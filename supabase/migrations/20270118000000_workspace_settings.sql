-- Workspace settings beyond branding: how dates, times and numbers are shown, the details printed on bills, and the
-- default validity of a quotation. Depends on 20261227010000_configs_and_public_api.sql (configs, get_tenant).
--
-- They are stored as PREFERENCE rows of configs, like the branding rows, so the app has them as soon as the workspace
-- opens and people without settings.manage (billers who print a bill) can read them. PREFERENCE rows are public: anyone
-- who knows the workspace address can read them through get_tenant. Nothing secret goes in them.
--
-- 1. The values the Settings page writes are checked here as well, so a hand-made request cannot store text the app
--    does not expect. Other PREFERENCE keys stay free.
alter table public.configs add constraint configs_preference_values check (
  used_for <> 'PREFERENCE'
  or case key
       when 'DATE_FORMAT' then value in ('dmy', 'mdy', 'ymd', 'dmon')
       when 'TIME_FORMAT' then value in ('12h', '24h')
       when 'NUMBER_FORMAT' then value in ('indian', 'international')
       when 'CURRENCY_SYMBOL' then char_length(value) between 1 and 5
       when 'QUOTE_VALID_DAYS' then value in ('3', '7', '15', '30')
       when 'BUSINESS_PHONE' then char_length(value) <= 30
       when 'BUSINESS_EMAIL' then char_length(value) <= 120
       when 'BUSINESS_ADDRESS' then char_length(value) <= 300
       when 'BILL_FOOTER' then char_length(value) <= 200
       when 'BILL_TERMS' then char_length(value) <= 1000
       else true
     end
);
-- 2. The public lookup also returns the time zone, so the app can show bill times in the workspace's own time zone.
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
    'timezone', t.timezone,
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
