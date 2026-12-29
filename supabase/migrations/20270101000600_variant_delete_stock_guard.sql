-- Foundation part 7: a direct delete of a variant or product may not remove stock or history at a location the caller
-- cannot use. Depends on 20270101000500_delete_variant_location_guard.sql, which added variant_has_stock_outside_access.
--
-- 20270101000500 guards only the delete_variant RPC. Authenticated keeps delete grants on product_variants and products
-- (20261227020000_catalog.sql), and the products.manage policy allows those deletes. Deleting a product cascades to its
-- variants, and the cascades into stock_levels and stock_movements bypass row level security. This trigger runs on every
-- variant delete, including the cascade from a product, so the guard holds on every path.

-- 1. Runs before each variant row is deleted. Raises when the variant has stock or history at a location the caller
--    cannot use. The caller is the signed-in user, so tenant deletes that run without a user are not blocked.
create or replace function public.keep_variant_stock_access()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  if public.variant_has_stock_outside_access(old.id) then
    raise exception 'This variant has stock or history at a location you cannot change. Ask someone with access to that location.';
  end if;
  return old;
end;
$$;
revoke execute on function public.keep_variant_stock_access() from public, anon, authenticated;

-- 2. Trigger functions run without an EXECUTE check at delete time, so the revoke above does not stop the trigger.
create trigger product_variants_keep_stock_access
  before delete on public.product_variants
  for each row execute function public.keep_variant_stock_access();
