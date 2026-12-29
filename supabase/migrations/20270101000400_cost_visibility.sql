-- Foundation part 5: buy price (cost) is visible only to people with products.cost.view, enforced in the database.
-- Depends on 20261227020000_catalog.sql and 20261230000000_locations_and_stock.sql.
--
-- The authenticated role loses SELECT on product_variants.buy_price. Cost is read through get_variant_costs(), which
-- checks the permission. Writes still work for people without the permission:
--   * save_variant on an update keeps the stored buy price.
--   * save_variant on an insert stores 0.
--   * import_products calls save_variant, so it follows the same rule.
-- Known gap, not closed here: a person with products.manage can still write buy_price with a direct UPDATE on
-- product_variants, because that grant covers the whole table.

-- 1. Column privilege. Table-level SELECT goes, and every other column is granted back. A column revoke alone would do
--    nothing while the table-level grant stands. The insert, update and delete grants stay.
revoke select on public.product_variants from authenticated;
grant select (
  id, tenant_id, product_id, code, name, unit_id, stock, wholesale_price, selling_price, on_sale, sale_price,
  is_active, created_at, created_by, updated_at, updated_by
) on public.product_variants to authenticated;

-- 2. The only place cost is read. It returns the variants of the caller's tenant only.
create or replace function public.get_variant_costs(p_variant_ids uuid[])
returns table (variant_id uuid, buy_price numeric)
language plpgsql
stable
security definer
set search_path = ''
as $$
begin
  if not public.has_permission('products.cost.view') then
    raise exception 'You are not allowed to see cost prices.';
  end if;
  if coalesce(cardinality(p_variant_ids), 0) > 200 then
    raise exception 'Ask for at most 200 variants at a time.';
  end if;
  return query
    select v.id, v.buy_price
      from public.product_variants as v
     where v.id = any(p_variant_ids) and v.tenant_id = public.current_tenant_id();
end;
$$;
revoke execute on function public.get_variant_costs(uuid[]) from public, anon;
grant execute on function public.get_variant_costs(uuid[]) to authenticated;

-- 3. The catalog list without the cost column. The return type changes, so the function is dropped and created again.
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
  total_count bigint
)
language sql
stable
set search_path = ''
as $$
  select v.id, p.id, p.name, p.local_name, p.is_active, v.code, v.name, u.id, u.symbol, v.stock,
         v.wholesale_price, v.selling_price, v.on_sale, v.sale_price, v.is_active, count(*) over ()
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

-- 4. save_variant. Same signature and rules as before. Only the buy price handling changes.
--    A caller without products.cost.view never names buy_price in an UPDATE, so no SELECT on it is needed.
create or replace function public.save_variant(
  p_variant_id uuid,
  p_product_name text,
  p_local_name text,
  p_code text,
  p_variant_name text,
  p_unit_id uuid,
  p_stock numeric,
  p_buy_price numeric,
  p_wholesale_price numeric,
  p_selling_price numeric,
  p_on_sale boolean,
  p_sale_price numeric,
  p_is_active boolean default true
)
returns uuid
language plpgsql
set search_path = ''
as $$
declare
  v_name text := btrim(coalesce(p_product_name, ''));
  v_local text := nullif(btrim(coalesce(p_local_name, '')), '');
  v_code text := nullif(btrim(coalesce(p_code, '')), '');
  v_variant_name text := btrim(coalesce(p_variant_name, ''));
  v_old_product uuid;
  v_product uuid;
  v_variant uuid;
begin
  if not public.has_permission('products.manage') then
    raise exception 'You are not allowed to change products.';
  end if;
  if v_name = '' then
    raise exception 'Product name is required.';
  end if;
  if p_unit_id is null then
    raise exception 'Choose a unit.';
  end if;
  if coalesce(p_stock, 0) < 0 then
    raise exception 'Prices and stock cannot be negative.';
  end if;
  select p.id into v_product from public.products as p where lower(p.name) = lower(v_name);
  if p_variant_id is not null then
    select v.product_id into v_old_product from public.product_variants as v where v.id = p_variant_id;
    if v_old_product is null then
      raise exception 'That variant no longer exists.';
    end if;
  end if;
  if v_product is null then
    if v_old_product is not null
       and (select count(*) from public.product_variants as v where v.product_id = v_old_product) = 1 then
      update public.products as p set name = v_name, local_name = v_local where p.id = v_old_product;
      v_product := v_old_product;
    else
      insert into public.products (name, local_name) values (v_name, v_local) returning id into v_product;
    end if;
  elsif p_variant_id is not null or v_local is not null then
    -- Editing sets the local name as given (blank clears it). Adding a variant or importing a row only sets it
    -- when one is given, so a blank cell never wipes the name another row set.
    update public.products as p set local_name = v_local where p.id = v_product and p.local_name is distinct from v_local;
  end if;
  if p_variant_id is null then
    insert into public.product_variants (
      product_id, code, name, unit_id, stock, buy_price, wholesale_price, selling_price, on_sale, sale_price, is_active
    ) values (
      v_product, v_code, v_variant_name, p_unit_id, 0,
      case when public.has_permission('products.cost.view') then coalesce(p_buy_price, 0) else 0 end,
      coalesce(p_wholesale_price, 0), coalesce(p_selling_price, 0), coalesce(p_on_sale, false),
      coalesce(p_sale_price, 0), coalesce(p_is_active, true)
    ) returning id into v_variant;
    perform public.add_opening_stock(v_variant, p_stock);
  else
    if public.has_permission('products.cost.view') then
      update public.product_variants as v
         set product_id = v_product, code = v_code, name = v_variant_name, unit_id = p_unit_id,
             buy_price = coalesce(p_buy_price, 0),
             wholesale_price = coalesce(p_wholesale_price, 0), selling_price = coalesce(p_selling_price, 0),
             on_sale = coalesce(p_on_sale, false), sale_price = coalesce(p_sale_price, 0),
             is_active = coalesce(p_is_active, true)
       where v.id = p_variant_id
      returning v.id into v_variant;
    else
      update public.product_variants as v
         set product_id = v_product, code = v_code, name = v_variant_name, unit_id = p_unit_id,
             wholesale_price = coalesce(p_wholesale_price, 0), selling_price = coalesce(p_selling_price, 0),
             on_sale = coalesce(p_on_sale, false), sale_price = coalesce(p_sale_price, 0),
             is_active = coalesce(p_is_active, true)
       where v.id = p_variant_id
      returning v.id into v_variant;
    end if;
    if v_old_product <> v_product
       and not exists (select 1 from public.product_variants as v where v.product_id = v_old_product) then
      delete from public.products as p where p.id = v_old_product;
    end if;
  end if;
  return v_variant;
exception
  when unique_violation then
    if sqlerrm like '%product_variants_code_idx%' then
      raise exception 'The code "%" is already used by another variant.', v_code;
    elsif sqlerrm like '%product_variants_name_idx%' then
      raise exception 'This product already has a variant called "%".', v_variant_name;
    end if;
    raise;
  when check_violation then
    if sqlerrm like '%sale_needs_price%' then
      raise exception 'A variant on sale needs a sale price above zero.';
    elsif sqlerrm like '%not_negative%' then
      raise exception 'Prices and stock cannot be negative.';
    end if;
    raise;
end;
$$;
revoke execute on function public.save_variant(uuid, text, text, text, text, uuid, numeric, numeric, numeric, numeric, boolean, numeric, boolean) from public, anon;
grant execute on function public.save_variant(uuid, text, text, text, text, uuid, numeric, numeric, numeric, numeric, boolean, numeric, boolean) to authenticated;
