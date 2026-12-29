-- Fresh schema, part 3: the product catalog. Units, products, variants, and the functions that save them.
-- Depends on 20261227010000_configs_and_public_api.sql (stamp_audit).
--
-- A product is a name ("Hex bolt"). A variant is something you sell and price ("M8 x 40 mm", unit: piece).
-- Prices and stock live on the variant. Units may be defined against another unit (a kilogram is 1000 grams).
-- People with products.view read the catalog. People with products.manage change it.

create table public.product_units (
  id uuid primary key default gen_random_uuid(),
  tenant_id uuid not null default public.current_tenant_id() references public.tenants (id) on delete cascade,
  name text not null,
  symbol text not null,
  -- Optional definition: 1 of this unit = factor of the base unit (kg: base g, factor 1000).
  base_unit_id uuid,
  factor numeric(14, 4),
  created_at timestamptz not null default now(),
  created_by uuid,
  updated_at timestamptz,
  updated_by uuid,
  unique (tenant_id, id),
  foreign key (tenant_id, base_unit_id) references public.product_units (tenant_id, id),
  constraint product_units_name_length check (char_length(btrim(name)) between 1 and 60),
  constraint product_units_symbol_length check (char_length(btrim(symbol)) between 1 and 12),
  constraint product_units_definition check ((base_unit_id is null) = (factor is null)),
  constraint product_units_factor_positive check (factor is null or factor > 0),
  constraint product_units_not_own_base check (base_unit_id is null or base_unit_id <> id)
);

create unique index product_units_symbol_idx on public.product_units (tenant_id, lower(symbol));
create index product_units_tenant_id_idx on public.product_units (tenant_id);

create table public.products (
  id uuid primary key default gen_random_uuid(),
  tenant_id uuid not null default public.current_tenant_id() references public.tenants (id) on delete cascade,
  name text not null,
  -- The same name in the shop's own language, shown next to the main name.
  local_name text,
  is_active boolean not null default true,
  created_at timestamptz not null default now(),
  created_by uuid,
  updated_at timestamptz,
  updated_by uuid,
  unique (tenant_id, id),
  constraint products_name_length check (char_length(btrim(name)) between 1 and 200),
  constraint products_local_name_length check (local_name is null or char_length(local_name) <= 200)
);

create unique index products_name_idx on public.products (tenant_id, lower(name));
create index products_tenant_id_idx on public.products (tenant_id);

create table public.product_variants (
  id uuid primary key default gen_random_uuid(),
  tenant_id uuid not null default public.current_tenant_id() references public.tenants (id) on delete cascade,
  product_id uuid not null,
  -- The shop's own item code or SKU. Optional, unique per tenant when set.
  code text,
  -- "M8 x 40 mm". Empty for a product that has only one variant.
  name text not null default '',
  unit_id uuid not null,
  stock numeric(14, 3) not null default 0,
  buy_price numeric(12, 2) not null default 0,
  wholesale_price numeric(12, 2) not null default 0,
  selling_price numeric(12, 2) not null default 0,
  on_sale boolean not null default false,
  sale_price numeric(12, 2) not null default 0,
  is_active boolean not null default true,
  created_at timestamptz not null default now(),
  created_by uuid,
  updated_at timestamptz,
  updated_by uuid,
  unique (tenant_id, id),
  foreign key (tenant_id, product_id) references public.products (tenant_id, id) on delete cascade,
  foreign key (tenant_id, unit_id) references public.product_units (tenant_id, id),
  constraint product_variants_code_length check (code is null or char_length(btrim(code)) between 1 and 60),
  constraint product_variants_name_length check (char_length(name) <= 200),
  constraint product_variants_stock_not_negative check (stock >= 0),
  constraint product_variants_prices_not_negative check (
    buy_price >= 0 and wholesale_price >= 0 and selling_price >= 0 and sale_price >= 0
  ),
  constraint product_variants_sale_needs_price check (not on_sale or sale_price > 0)
);

create unique index product_variants_code_idx on public.product_variants (tenant_id, lower(code)) where code is not null;
create unique index product_variants_name_idx on public.product_variants (product_id, lower(name));
create index product_variants_tenant_id_idx on public.product_variants (tenant_id);
create index product_variants_product_id_idx on public.product_variants (product_id);

create trigger product_units_stamp_audit before insert or update on public.product_units
  for each row execute function public.stamp_audit();
create trigger products_stamp_audit before insert or update on public.products
  for each row execute function public.stamp_audit();
create trigger product_variants_stamp_audit before insert or update on public.product_variants
  for each row execute function public.stamp_audit();

-- Row level security, the same on all three tables: a tenant guard, read with products.view or products.manage,
-- write with products.manage.
do $$
declare
  v_table text;
begin
  foreach v_table in array array['product_units', 'products', 'product_variants'] loop
    execute format('alter table public.%I enable row level security', v_table);
    execute format('revoke all on public.%I from anon', v_table);
    execute format('grant select, insert, update, delete on public.%I to authenticated', v_table);
    execute format($p$
      create policy %I on public.%I as restrictive for all to anon, authenticated
        using (tenant_id = (select public.current_tenant_id()))
        with check (tenant_id = (select public.current_tenant_id()))$p$, v_table || '_tenant_guard', v_table);
    execute format($p$
      create policy %I on public.%I for select to authenticated
        using ((select public.has_permission('products.view')) or (select public.has_permission('products.manage')))$p$,
      v_table || '_read', v_table);
    execute format($p$
      create policy %I on public.%I for all to authenticated
        using ((select public.has_permission('products.manage')))
        with check ((select public.has_permission('products.manage')))$p$, v_table || '_write', v_table);
  end loop;
end $$;

-- Every new tenant starts with the units a hardware shop uses most. They can be edited or removed.
create or replace function public.seed_tenant_units()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_gram uuid;
begin
  insert into public.product_units (tenant_id, name, symbol) values
    (new.id, 'Piece', 'pc'),
    (new.id, 'Metre', 'm'),
    (new.id, 'Litre', 'l');
  insert into public.product_units (tenant_id, name, symbol) values (new.id, 'Gram', 'g') returning id into v_gram;
  insert into public.product_units (tenant_id, name, symbol, base_unit_id, factor) values (new.id, 'Kilogram', 'kg', v_gram, 1000);
  return new;
end;
$$;

create trigger tenants_seed_units
  after insert on public.tenants
  for each row execute function public.seed_tenant_units();

-- Saves one variant, creating its product when the name is new. Runs as the caller, so row level security applies.
-- p_variant_id null adds a variant. Otherwise the variant is updated, and a changed product name renames its product
-- (when this is the only variant) or moves the variant to the product with that name.
-- A blank local name clears it when editing, and leaves it alone when adding.
-- Returns the variant id. Errors are plain sentences the app shows.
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
      v_product, v_code, v_variant_name, p_unit_id, coalesce(p_stock, 0), coalesce(p_buy_price, 0),
      coalesce(p_wholesale_price, 0), coalesce(p_selling_price, 0), coalesce(p_on_sale, false),
      coalesce(p_sale_price, 0), coalesce(p_is_active, true)
    ) returning id into v_variant;
  else
    update public.product_variants as v
       set product_id = v_product, code = v_code, name = v_variant_name, unit_id = p_unit_id,
           stock = coalesce(p_stock, 0), buy_price = coalesce(p_buy_price, 0),
           wholesale_price = coalesce(p_wholesale_price, 0), selling_price = coalesce(p_selling_price, 0),
           on_sale = coalesce(p_on_sale, false), sale_price = coalesce(p_sale_price, 0),
           is_active = coalesce(p_is_active, true)
     where v.id = p_variant_id
    returning v.id into v_variant;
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

-- Imports a sheet of variants in one transaction: every row is saved, or none is and the error names the row.
-- Each element: { row, product, localName, code, variant, unit (the unit symbol), stock, buyPrice, wholesalePrice,
-- sellingPrice, onSale, salePrice }. A product name already in the catalog gets another variant, a new name makes a product.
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
      perform public.save_variant(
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

-- Saves a role and its permissions together. p_role_id null creates a role. Runs as the caller, so row level
-- security applies: only roles.manage, never the locked Admin role, and only permissions the caller holds.
create or replace function public.save_role(
  p_role_id uuid,
  p_name text,
  p_description text,
  p_permissions text[]
)
returns uuid
language plpgsql
set search_path = ''
as $$
declare
  v_role uuid := p_role_id;
  v_name text := btrim(coalesce(p_name, ''));
begin
  if not public.has_permission('roles.manage') then
    raise exception 'You are not allowed to change roles.';
  end if;
  if v_name = '' then
    raise exception 'Role name is required.';
  end if;
  if v_role is null then
    insert into public.roles (name, description) values (v_name, btrim(coalesce(p_description, ''))) returning id into v_role;
  else
    if exists (select 1 from public.roles as r where r.id = v_role and r.is_system) then
      raise exception 'The Admin role cannot be changed.';
    end if;
    update public.roles as r set name = v_name, description = btrim(coalesce(p_description, '')) where r.id = v_role;
    if not found then
      raise exception 'That role no longer exists.';
    end if;
  end if;

  delete from public.role_permissions as rp
   where rp.role_id = v_role and not (rp.permission_code = any (coalesce(p_permissions, array[]::text[])));
  -- Only permissions the role does not have yet are inserted, so keeping one you do not hold yourself is fine.
  insert into public.role_permissions (role_id, permission_code)
  select v_role, code
    from unnest(coalesce(p_permissions, array[]::text[])) as code
   where not exists (
     select 1 from public.role_permissions as rp where rp.role_id = v_role and rp.permission_code = code
   );

  return v_role;
exception
  when unique_violation then
    raise exception 'A role called "%" already exists.', v_name;
  when insufficient_privilege then
    raise exception 'You can only give permissions you hold yourself.';
end;
$$;
revoke execute on function public.save_role(uuid, text, text, text[]) from public, anon;
grant execute on function public.save_role(uuid, text, text, text[]) to authenticated;

-- One page of the catalog for the Products screen: variants with their product and unit names, searched by product
-- name, local name, variant name or code, ordered by product then variant. total_count is the number of matches
-- before paging. Runs as the caller, so row level security applies.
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
  buy_price numeric,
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
  select v.id, p.id, p.name, p.local_name, p.is_active, v.code, v.name, u.id, u.symbol, v.stock, v.buy_price,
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

-- Deletes one variant, and its product too when that was the last variant. Runs as the caller, so row level
-- security applies. Returns true when a variant was deleted.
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
