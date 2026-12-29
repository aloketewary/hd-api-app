-- list_stock gets one more status filter, 'attention': the rows that are out of stock or low. The notifications menu and
-- page in the app use it to list what needs a person's action in one paged list. Same columns, order and grants as before.
-- Depends on 20261230000000_locations_and_stock.sql (list_stock) and 20270101000300_location_scoped_stock.sql (stock_rows).
create or replace function public.list_stock(
  p_search text default '',
  p_location_id uuid default null,
  p_status text default 'all',
  p_limit int default 25,
  p_offset int default 0
)
returns table (
  variant_id uuid,
  product_name text,
  local_name text,
  variant_name text,
  code text,
  unit_symbol text,
  location_id uuid,
  location_name text,
  location_kind text,
  quantity numeric,
  reorder_level numeric,
  status text,
  total_count bigint
)
language sql
stable
set search_path = ''
as $$
  select r.variant_id, r.product_name, r.local_name, r.variant_name, r.code, r.unit_symbol, r.location_id,
         r.location_name, r.location_kind, r.quantity, r.reorder_level, r.status, count(*) over ()
    from public.stock_rows() as r
   where (p_location_id is null or r.location_id = p_location_id)
     and (coalesce(p_status, 'all') in ('all', '')
          or r.status = p_status
          or (p_status = 'attention' and r.status in ('out', 'low')))
     and (btrim(coalesce(p_search, '')) = ''
          or r.product_name ilike '%' || btrim(p_search) || '%'
          or r.local_name ilike '%' || btrim(p_search) || '%'
          or r.variant_name ilike '%' || btrim(p_search) || '%'
          or r.code ilike '%' || btrim(p_search) || '%')
   order by case r.status when 'out' then 0 when 'low' then 1 else 2 end,
            lower(r.product_name), lower(r.variant_name), lower(r.location_name)
   limit greatest(1, least(coalesce(p_limit, 25), 200))
  offset greatest(0, coalesce(p_offset, 0));
$$;
revoke execute on function public.list_stock(text, uuid, text, int, int) from public, anon;
grant execute on function public.list_stock(text, uuid, text, int, int) to authenticated;
