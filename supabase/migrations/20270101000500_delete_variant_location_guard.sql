-- Foundation part 6: delete_variant may not remove stock or history at a location the caller cannot use.
-- Depends on 20261227020000_catalog.sql and 20261230000000_locations_and_stock.sql.
--
-- delete_variant runs as the caller. Its cascade deletes stock_levels and stock_movements rows, and row level security
-- does not apply to foreign key cascades. A person with products.manage but only Store two access could therefore
-- delete the Main store count and its history. This migration refuses the delete in that case.

-- 1. True when the variant has any stock or movement row, in the caller's workspace, at a location the caller cannot
--    use. Security definer, because invoker row level security hides the rows of other locations.
--    Clients may call it, but it answers only for the caller's own workspace, so it reveals nothing else.
create or replace function public.variant_has_stock_outside_access(p_variant_id uuid)
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select exists (
    select 1
      from public.stock_levels as s
     where s.variant_id = p_variant_id
       and s.tenant_id = public.current_tenant_id()
       and not public.has_location_access(s.location_id)
  ) or exists (
    select 1
      from public.stock_movements as m
     where m.variant_id = p_variant_id
       and m.tenant_id = public.current_tenant_id()
       and not public.has_location_access(m.location_id)
  );
$$;
revoke execute on function public.variant_has_stock_outside_access(uuid) from public, anon;
grant execute on function public.variant_has_stock_outside_access(uuid) to authenticated;

-- 2. Same body as 20261227020000_catalog.sql, with the location check after the permission check.
create or replace function public.delete_variant(p_variant_id uuid)
returns boolean
language plpgsql
set search_path = ''
as $$
declare
  v_product uuid;
begin
  if not public.has_permission('products.manage') then
    raise exception 'You are not allowed to change products.';
  end if;
  if public.variant_has_stock_outside_access(p_variant_id) then
    raise exception 'This variant has stock or history at a location you cannot change. Ask someone with access to that location.';
  end if;
  delete from public.product_variants as v where v.id = p_variant_id returning v.product_id into v_product;
  if v_product is null then
    return false;
  end if;
  delete from public.products as p
   where p.id = v_product
     and not exists (select 1 from public.product_variants as v where v.product_id = p.id);
  return true;
end;
$$;
revoke execute on function public.delete_variant(uuid) from public, anon;
grant execute on function public.delete_variant(uuid) to authenticated;
