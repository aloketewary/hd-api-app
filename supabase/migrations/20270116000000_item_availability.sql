-- Counter: show where else an item is in stock when it is out at the location being sold from.
-- Depends on 20270108000000_quotes.sql (the current search_sellable_items) and 20270101000200_user_locations.sql.
--
-- Only locations the caller may use are counted or listed (has_location_access), so a person scoped to one store never
-- learns the stock of another. Inactive locations are left out. Quantities only; never cost.
--
-- 1. The counter lookup gains `elsewhere`: the total in stock at the caller's other active locations. The result type
--    changes, so the function is dropped and made again.
drop function public.search_sellable_items(uuid, text, int);
create function public.search_sellable_items(p_location_id uuid, p_search text default '', p_limit int default 20)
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
  available numeric,
  elsewhere numeric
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
  if v_tenant is null or not (public.has_permission('bills.create') or public.has_permission('quotes.create')) then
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
           v.selling_price, (v.on_sale and v.sale_price > 0), v.tax_rate_pct, coalesce(s.quantity, 0),
           coalesce((
             select sum(o.quantity)
               from public.stock_levels as o
               join public.locations as ol on ol.id = o.location_id
              where o.variant_id = v.id and o.location_id <> p_location_id and o.quantity > 0
                and ol.tenant_id = v_tenant and ol.is_active and public.has_location_access(ol.id)
           ), 0)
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
-- 2. Where one item is in stock: the locations the caller may use that hold some of it, most first.
create or replace function public.item_availability(p_variant_id uuid)
returns table (location_id uuid, location_name text, kind text, quantity numeric)
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  v_tenant uuid := public.current_tenant_id();
begin
  if v_tenant is null or not (public.has_permission('bills.create') or public.has_permission('quotes.create')) then
    raise exception 'You are not allowed to create bills.';
  end if;
  if not exists (select 1 from public.product_variants as v where v.id = p_variant_id and v.tenant_id = v_tenant) then
    raise exception 'That item was not found.';
  end if;
  return query
    select l.id, l.name, l.kind::text, s.quantity
      from public.stock_levels as s
      join public.locations as l on l.id = s.location_id
     where s.variant_id = p_variant_id and s.quantity > 0
       and l.tenant_id = v_tenant and l.is_active and public.has_location_access(l.id)
     order by s.quantity desc, lower(l.name), l.id;
end;
$$;
revoke execute on function public.item_availability(uuid) from public, anon;
grant execute on function public.item_availability(uuid) to authenticated;
