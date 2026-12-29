-- The Excel import can carry a tax rate (percent) per row. It was a catalog-only import before tax rates existed.
-- Each element: { row, product, localName, code, variant, unit (the unit symbol), stock, buyPrice, wholesalePrice,
-- sellingPrice, onSale, salePrice, taxRate (percent, optional) }. A product name already in the catalog gets another variant, a new name makes a product.
-- Runs as the caller, so row level security applies. At most 2000 rows per call.
create or replace function public.import_products(p_rows jsonb)
returns jsonb
language plpgsql
set search_path = ''
as $$
declare
  v_row jsonb;
  v_number text;
  v_unit uuid;
  v_variant uuid;
  v_tax numeric;
  v_count int := 0;
begin
  if not public.has_permission('products.manage') then
    raise exception 'You are not allowed to change products.';
  end if;
  if p_rows is null or jsonb_typeof(p_rows) <> 'array' or jsonb_array_length(p_rows) = 0 then
    raise exception 'The file has no rows to import.';
  end if;
  if jsonb_array_length(p_rows) > 2000 then
    raise exception 'Import at most 2000 rows at a time.';
  end if;

  for v_row in select * from jsonb_array_elements(p_rows) loop
    v_number := coalesce(v_row ->> 'row', '?');
    begin
      select u.id into v_unit from public.product_units as u where lower(u.symbol) = lower(btrim(coalesce(v_row ->> 'unit', '')));
      if v_unit is null then
        raise exception 'The unit "%" does not exist. Add it on the Units page first.', coalesce(v_row ->> 'unit', '');
      end if;
      v_tax := coalesce((v_row ->> 'taxRate')::numeric, 0);
      v_variant := public.save_variant(
        null,
        v_row ->> 'product',
        v_row ->> 'localName',
        v_row ->> 'code',
        v_row ->> 'variant',
        v_unit,
        (v_row ->> 'stock')::numeric,
        (v_row ->> 'buyPrice')::numeric,
        (v_row ->> 'wholesalePrice')::numeric,
        (v_row ->> 'sellingPrice')::numeric,
        coalesce((v_row ->> 'onSale')::boolean, false),
        (v_row ->> 'salePrice')::numeric,
        true
      );
      -- A new variant starts at 0 percent, so only a rate above 0 needs setting. A bad rate fails the whole file.
      if v_tax <> 0 then
        perform public.set_variant_tax_rate(v_variant, v_tax);
      end if;
      v_count := v_count + 1;
    exception
      when others then
        raise exception 'Row %: %', v_number, sqlerrm;
    end;
  end loop;

  return jsonb_build_object('variants', v_count);
end;
$$;
revoke execute on function public.import_products(jsonb) from public, anon;
grant execute on function public.import_products(jsonb) to authenticated;
