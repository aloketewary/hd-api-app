-- Billing settings you can edit from the app: workspace GST number, financial year start and time zone (tenants), and the
-- tax rate of a variant. See billing_design.md. Depends on 20270104000000_bills.sql.
-- 1. Workspace billing settings. The tenants table is closed to clients, so both functions run as the owner and check
--    settings.manage themselves.
create or replace function public.get_billing_settings()
returns table (gstin text, fy_start_month int, timezone text)
language plpgsql
stable
security definer
set search_path = ''
as $$
begin
  if not public.has_permission('settings.manage') then
    raise exception 'You are not allowed to change settings.';
  end if;
  return query
    select t.gstin, t.fy_start_month::int, t.timezone
      from public.tenants as t
     where t.id = public.current_tenant_id();
end;
$$;
revoke execute on function public.get_billing_settings() from public, anon;
grant execute on function public.get_billing_settings() to authenticated;
create or replace function public.save_billing_settings(p_gstin text, p_fy_start_month int, p_timezone text)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_gstin text := nullif(upper(btrim(coalesce(p_gstin, ''))), '');
  v_tz text := btrim(coalesce(p_timezone, ''));
begin
  if not public.has_permission('settings.manage') then
    raise exception 'You are not allowed to change settings.';
  end if;
  if v_gstin is not null and v_gstin !~ '^[0-9]{2}[A-Z]{5}[0-9]{4}[A-Z][1-9A-Z]Z[0-9A-Z]$' then
    raise exception 'A GSTIN has 15 letters and digits, for example 27AAPFU0939F1ZV.';
  end if;
  if p_fy_start_month is null or p_fy_start_month not between 1 and 12 then
    raise exception 'Choose the month your financial year starts, from 1 to 12.';
  end if;
  if v_tz = '' or not exists (select 1 from pg_catalog.pg_timezone_names as z where z.name = v_tz) then
    raise exception 'Choose a time zone from the list, for example Asia/Kolkata.';
  end if;
  update public.tenants as t
     set gstin = v_gstin, fy_start_month = p_fy_start_month, timezone = v_tz
   where t.id = public.current_tenant_id();
end;
$$;
revoke execute on function public.save_billing_settings(text, int, text) from public, anon;
grant execute on function public.save_billing_settings(text, int, text) to authenticated;
-- 2. Tax rate of a variant. Tax is added on top of the price. Needs products.manage, like every catalog change.
create or replace function public.set_variant_tax_rate(p_variant_id uuid, p_pct numeric)
returns void
language plpgsql
set search_path = ''
as $$
begin
  if not public.has_permission('products.manage') then
    raise exception 'You are not allowed to change products.';
  end if;
  if p_pct is null or p_pct < 0 or p_pct > 100 then
    raise exception 'A tax rate is between 0 and 100 percent.';
  end if;
  update public.product_variants as v set tax_rate_pct = round(p_pct, 2) where v.id = p_variant_id;
  if not found then
    raise exception 'That variant no longer exists.';
  end if;
end;
$$;
revoke execute on function public.set_variant_tax_rate(uuid, numeric) from public, anon;
grant execute on function public.set_variant_tax_rate(uuid, numeric) to authenticated;
-- 3. The catalog list now carries the tax rate. The return type changes, so the function is dropped and created again.
drop function public.list_variants(text, int, int);
create or replace function public.list_variants(p_search text default '', p_limit int default 25, p_offset int default 0)
returns table (
  id uuid,
  product_id uuid,
  product_name text,
  local_name text,
  product_is_active boolean,
  code text,
  variant_name text,
  unit_id uuid,
  unit_symbol text,
  stock numeric,
  wholesale_price numeric,
  selling_price numeric,
  on_sale boolean,
  sale_price numeric,
  is_active boolean,
  total_count bigint,
  tax_rate_pct numeric
)
language sql
stable
set search_path = ''
as $$
  select v.id, p.id, p.name, p.local_name, p.is_active, v.code, v.name, u.id, u.symbol, v.stock,
         v.wholesale_price, v.selling_price, v.on_sale, v.sale_price, v.is_active, count(*) over (), v.tax_rate_pct
    from public.product_variants as v
    join public.products as p on p.id = v.product_id
    join public.product_units as u on u.id = v.unit_id
   where btrim(coalesce(p_search, '')) = ''
      or p.name ilike '%' || btrim(p_search) || '%'
      or p.local_name ilike '%' || btrim(p_search) || '%'
      or v.name ilike '%' || btrim(p_search) || '%'
      or v.code ilike '%' || btrim(p_search) || '%'
   order by lower(p.name), lower(v.name)
   limit greatest(1, least(coalesce(p_limit, 25), 200))
  offset greatest(0, coalesce(p_offset, 0));
$$;
revoke execute on function public.list_variants(text, int, int) from public, anon;
grant execute on function public.list_variants(text, int, int) to authenticated;
