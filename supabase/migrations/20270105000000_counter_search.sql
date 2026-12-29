-- Billing slice 2: item lookup for the counter. See billing_design.md.
-- Depends on 20270104000000_bills.sql.
--
-- The stock list needs stock.view, which a Billing role does not hold, so the counter has its own lookup. It returns
-- what a bill needs and nothing more: the price the bill will use, the tax rate, and how much is here. Never cost.
create or replace function public.search_sellable_items(p_location_id uuid, p_search text default '', p_limit int default 20)
returns table (
  variant_id uuid,
  product_name text,
  local_name text,
  variant_name text,
  code text,
  unit_symbol text,
  unit_price numeric,
  list_price numeric,
  on_sale boolean,
  tax_rate_pct numeric,
  available numeric
)
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  v_tenant uuid := public.current_tenant_id();
  v_term text := btrim(coalesce(p_search, ''));
begin
  if v_tenant is null or not public.has_permission('bills.create') then
    raise exception 'You are not allowed to create bills.';
  end if;
  if not exists (
    select 1 from public.locations as l where l.id = p_location_id and l.tenant_id = v_tenant and l.is_active
  ) then
    raise exception 'Choose an active store or warehouse.';
  end if;
  if not public.has_location_access(p_location_id) then
    raise exception 'You do not have access to that location.';
  end if;
  return query
    select v.id, p.name, p.local_name, v.name, v.code, u.symbol,
           case when v.on_sale and v.sale_price > 0 then v.sale_price else v.selling_price end,
           v.selling_price, (v.on_sale and v.sale_price > 0), v.tax_rate_pct, coalesce(s.quantity, 0)
      from public.product_variants as v
      join public.products as p on p.id = v.product_id
      join public.product_units as u on u.id = v.unit_id
      left join public.stock_levels as s on s.variant_id = v.id and s.location_id = p_location_id
     where v.tenant_id = v_tenant and v.is_active and p.is_active
       and (v_term = ''
            or p.name ilike '%' || v_term || '%'
            or p.local_name ilike '%' || v_term || '%'
            or v.name ilike '%' || v_term || '%'
            or v.code ilike '%' || v_term || '%')
     order by (lower(coalesce(v.code, '')) = lower(v_term) and v_term <> '') desc, lower(p.name), lower(v.name), v.id
     limit greatest(1, least(coalesce(p_limit, 20), 50));
end;
$$;
revoke execute on function public.search_sellable_items(uuid, text, int) from public, anon;
grant execute on function public.search_sellable_items(uuid, text, int) to authenticated;
