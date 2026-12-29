-- Fresh schema, part 7: stores and warehouses, stock per location, a history of stock movements, finer permissions
-- for inventory, a local-language name for units, and protection for admins.
-- Depends on 20261227020000_catalog.sql.
--
-- Stock model: product_variants.stock stays, and from now on it is the TOTAL over all locations. A trigger keeps it
-- equal to the sum of stock_levels, so the Products screen and exports keep working. Nobody writes stock_levels
-- directly: set_stock, transfer_stock and add_opening_stock check the permission, write the level and log a movement.

-- 1. Permissions. Admin roles get every permission already (they are seeded from this table). Existing roles that may
--    manage products may also manage stock, and roles that may view products may also view stock.
insert into public.permissions (code, group_name, description, sort_order) values
  ('stock.view', 'Inventory', 'See stock in every store and warehouse, and what needs restocking.', 6),
  ('stock.manage', 'Inventory', 'Count stock, move it between locations and set reorder levels.', 7),
  ('locations.manage', 'Inventory', 'Add, edit and deactivate stores and warehouses.', 8)
on conflict (code) do nothing;

insert into public.role_permissions (tenant_id, role_id, permission_code)
select r.tenant_id, r.id, p.code
  from public.roles as r
  cross join public.permissions as p
 where r.is_system
   and p.code in ('stock.view', 'stock.manage', 'locations.manage')
on conflict do nothing;

insert into public.role_permissions (tenant_id, role_id, permission_code)
select rp.tenant_id, rp.role_id, 'stock.view'
  from public.role_permissions as rp
 where rp.permission_code = 'products.view'
on conflict do nothing;

insert into public.role_permissions (tenant_id, role_id, permission_code)
select rp.tenant_id, rp.role_id, 'stock.manage'
  from public.role_permissions as rp
 where rp.permission_code = 'products.manage'
on conflict do nothing;

-- New tenants: Manager may manage stock, Staff may view it. Admin still gets every permission.
create or replace function public.seed_tenant_roles()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_admin uuid;
  v_manager uuid;
  v_staff uuid;
begin
  insert into public.roles (tenant_id, name, description, is_system)
  values (new.id, 'Admin', 'Full access. This role cannot be changed or deleted.', true)
  returning id into v_admin;
  insert into public.roles (tenant_id, name, description)
  values (new.id, 'Manager', 'Edits products, prices and stock.')
  returning id into v_manager;
  insert into public.roles (tenant_id, name, description)
  values (new.id, 'Staff', 'Looks up products, prices and stock.')
  returning id into v_staff;
  insert into public.role_permissions (tenant_id, role_id, permission_code)
  select new.id, v_admin, p.code from public.permissions as p;
  insert into public.role_permissions (tenant_id, role_id, permission_code) values
    (new.id, v_manager, 'products.view'),
    (new.id, v_manager, 'products.manage'),
    (new.id, v_manager, 'stock.view'),
    (new.id, v_manager, 'stock.manage'),
    (new.id, v_staff, 'products.view'),
    (new.id, v_staff, 'stock.view');
  return new;
end;
$$;

-- 2. A local-language name for a unit, shown beside the main name ("Dozen" and its local word). A unit that is a
--    multiple of another one ("1 dozen = 12 pieces") already exists as base_unit_id and factor.
alter table public.product_units add column local_name text;
alter table public.product_units add constraint product_units_local_name_length
  check (local_name is null or char_length(local_name) <= 60);

-- 3. Locations: the stores and warehouses of a tenant.
create table public.locations (
  id uuid primary key default gen_random_uuid(),
  tenant_id uuid not null default public.current_tenant_id() references public.tenants (id) on delete cascade,
  name text not null,
  kind text not null default 'store',
  address text not null default '',
  city text not null default '',
  is_active boolean not null default true,
  created_at timestamptz not null default now(),
  created_by uuid,
  updated_at timestamptz,
  updated_by uuid,
  unique (tenant_id, id),
  constraint locations_name_length check (char_length(btrim(name)) between 1 and 80),
  constraint locations_kind_known check (kind in ('store', 'warehouse')),
  constraint locations_address_length check (char_length(address) <= 300),
  constraint locations_city_length check (char_length(city) <= 100)
);
create unique index locations_name_idx on public.locations (tenant_id, lower(name));
create index locations_tenant_id_idx on public.locations (tenant_id);

create trigger locations_stamp_audit before insert or update on public.locations
  for each row execute function public.stamp_audit();

-- 4. Stock per variant and location, and the log of every change.
create table public.stock_levels (
  tenant_id uuid not null references public.tenants (id) on delete cascade,
  variant_id uuid not null,
  location_id uuid not null,
  quantity numeric(14, 3) not null default 0,
  -- Restock when the quantity falls to this level. Zero means the shop does not track a level here.
  reorder_level numeric(14, 3) not null default 0,
  updated_at timestamptz not null default now(),
  updated_by uuid,
  primary key (variant_id, location_id),
  foreign key (tenant_id, variant_id) references public.product_variants (tenant_id, id) on delete cascade,
  foreign key (tenant_id, location_id) references public.locations (tenant_id, id),
  constraint stock_levels_quantity_not_negative check (quantity >= 0),
  constraint stock_levels_reorder_not_negative check (reorder_level >= 0)
);
create index stock_levels_tenant_id_idx on public.stock_levels (tenant_id);
create index stock_levels_location_idx on public.stock_levels (location_id);

create table public.stock_movements (
  id uuid primary key default gen_random_uuid(),
  tenant_id uuid not null references public.tenants (id) on delete cascade,
  variant_id uuid not null,
  location_id uuid not null,
  change numeric(14, 3) not null,
  quantity_after numeric(14, 3) not null,
  reason text not null,
  note text not null default '',
  created_at timestamptz not null default now(),
  created_by uuid,
  foreign key (tenant_id, variant_id) references public.product_variants (tenant_id, id) on delete cascade,
  foreign key (tenant_id, location_id) references public.locations (tenant_id, id),
  constraint stock_movements_reason_known check (reason in ('opening', 'count', 'transfer_in', 'transfer_out', 'sale', 'purchase')),
  constraint stock_movements_note_length check (char_length(note) <= 300)
);
create index stock_movements_tenant_id_idx on public.stock_movements (tenant_id);
create index stock_movements_variant_idx on public.stock_movements (variant_id, created_at desc);

-- 5. Every new tenant starts with one store, and tenants that exist now get one that holds today's stock.
create or replace function public.seed_tenant_location()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  insert into public.locations (tenant_id, name, kind) values (new.id, 'Main store', 'store');
  return new;
end;
$$;
revoke execute on function public.seed_tenant_location() from public, anon, authenticated;

create trigger tenants_seed_location
  after insert on public.tenants
  for each row execute function public.seed_tenant_location();

insert into public.locations (tenant_id, name, kind)
select t.id, 'Main store', 'store'
  from public.tenants as t
 where not exists (select 1 from public.locations as l where l.tenant_id = t.id);

insert into public.stock_levels (tenant_id, variant_id, location_id, quantity)
select v.tenant_id, v.id, (
         select l.id from public.locations as l where l.tenant_id = v.tenant_id order by l.created_at, l.id limit 1
       ), v.stock
  from public.product_variants as v
 where v.stock > 0;

insert into public.stock_movements (tenant_id, variant_id, location_id, change, quantity_after, reason, note)
select s.tenant_id, s.variant_id, s.location_id, s.quantity, s.quantity, 'opening', 'Stock before locations were added'
  from public.stock_levels as s;

-- The total on the variant follows the levels. Created after the backfill above, which already matches it.
create or replace function public.sync_variant_stock()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_variant uuid := coalesce(new.variant_id, old.variant_id);
begin
  update public.product_variants as v
     set stock = coalesce((select sum(s.quantity) from public.stock_levels as s where s.variant_id = v_variant), 0)
   where v.id = v_variant;
  return null;
end;
$$;
revoke execute on function public.sync_variant_stock() from public, anon, authenticated;

create trigger stock_levels_sync_variant_stock
  after insert or update of quantity or delete on public.stock_levels
  for each row execute function public.sync_variant_stock();

-- A location that still holds stock cannot be deactivated or deleted. Move the stock out first.
create or replace function public.keep_stocked_location()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  -- Deleting the whole tenant removes its locations too, and that is allowed: the tenant row is gone by then.
  if (tg_op = 'DELETE' or (old.is_active and not new.is_active))
     and exists (select 1 from public.tenants as t where t.id = old.tenant_id)
     and exists (select 1 from public.stock_levels as s where s.location_id = old.id and s.quantity > 0) then
    raise exception 'This location still holds stock. Move the stock to another location first.';
  end if;
  if tg_op = 'DELETE' then
    return old;
  end if;
  return new;
end;
$$;
revoke execute on function public.keep_stocked_location() from public, anon, authenticated;

create trigger locations_keep_stocked
  before update or delete on public.locations
  for each row execute function public.keep_stocked_location();

-- 6. Row level security. Clients read; only the functions below write stock.
do $$
declare
  v_table text;
begin
  foreach v_table in array array['locations', 'stock_levels', 'stock_movements'] loop
    execute format('alter table public.%I enable row level security', v_table);
    execute format('revoke all on public.%I from anon', v_table);
    execute format($p$
      create policy %I on public.%I as restrictive for all to anon, authenticated
        using (tenant_id = (select public.current_tenant_id()))
        with check (tenant_id = (select public.current_tenant_id()))$p$, v_table || '_tenant_guard', v_table);
    execute format($p$
      create policy %I on public.%I for select to authenticated
        using ((select public.has_permission('stock.view')) or (select public.has_permission('stock.manage'))
               or (select public.has_permission('locations.manage')))$p$, v_table || '_read', v_table);
  end loop;
end $$;

revoke all on public.stock_levels, public.stock_movements from authenticated;
grant select on public.stock_levels, public.stock_movements to authenticated;
grant select, insert, update, delete on public.locations to authenticated;

create policy locations_write on public.locations for all to authenticated
  using ((select public.has_permission('locations.manage')))
  with check ((select public.has_permission('locations.manage')));

-- 7. Writing stock. Each function checks the caller itself, because it runs with the rights of its owner.

-- The store or warehouse that takes opening stock when a variant is added without choosing one.
create or replace function public.default_location_id()
returns uuid
language sql
stable
security definer
set search_path = ''
as $$
  select l.id
    from public.locations as l
   where l.tenant_id = public.current_tenant_id() and l.is_active
   order by l.created_at, l.id
   limit 1;
$$;
revoke execute on function public.default_location_id() from public, anon;
grant execute on function public.default_location_id() to authenticated;

-- Opening stock of a brand new variant, which has no stock anywhere yet. Called by save_variant.
create or replace function public.add_opening_stock(p_variant_id uuid, p_quantity numeric)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_tenant uuid := public.current_tenant_id();
  v_location uuid := public.default_location_id();
begin
  if not (public.has_permission('products.manage') or public.has_permission('stock.manage')) then
    raise exception 'You are not allowed to change stock.';
  end if;
  if p_quantity is null or p_quantity <= 0 then
    return;
  end if;
  if v_location is null then
    raise exception 'Add a store or warehouse before entering stock.';
  end if;
  if not exists (select 1 from public.product_variants as v where v.id = p_variant_id and v.tenant_id = v_tenant) then
    raise exception 'That variant no longer exists.';
  end if;
  if exists (select 1 from public.stock_levels as s where s.variant_id = p_variant_id) then
    raise exception 'This variant already has stock. Change it on the Stock page.';
  end if;
  insert into public.stock_levels (tenant_id, variant_id, location_id, quantity, updated_by)
  values (v_tenant, p_variant_id, v_location, p_quantity, auth.uid());
  insert into public.stock_movements (tenant_id, variant_id, location_id, change, quantity_after, reason, note, created_by)
  values (v_tenant, p_variant_id, v_location, p_quantity, p_quantity, 'opening', 'Opening stock', auth.uid());
end;
$$;
revoke execute on function public.add_opening_stock(uuid, numeric) from public, anon;
grant execute on function public.add_opening_stock(uuid, numeric) to authenticated;

-- Sets the counted quantity of a variant at a location, and optionally its reorder level. A null quantity keeps the
-- current one and a null level keeps the current one. Returns the quantity now held.
create or replace function public.set_stock(
  p_variant_id uuid,
  p_location_id uuid,
  p_quantity numeric,
  p_reorder_level numeric default null,
  p_note text default ''
)
returns numeric
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_tenant uuid := public.current_tenant_id();
  v_old numeric;
  v_new numeric;
begin
  if not public.has_permission('stock.manage') then
    raise exception 'You are not allowed to change stock.';
  end if;
  if (p_quantity is not null and p_quantity < 0) or (p_reorder_level is not null and p_reorder_level < 0) then
    raise exception 'Stock and reorder levels cannot be negative.';
  end if;
  if not exists (select 1 from public.product_variants as v where v.id = p_variant_id and v.tenant_id = v_tenant) then
    raise exception 'That variant no longer exists.';
  end if;
  if not exists (select 1 from public.locations as l where l.id = p_location_id and l.tenant_id = v_tenant and l.is_active) then
    raise exception 'Choose an active store or warehouse.';
  end if;
  insert into public.stock_levels (tenant_id, variant_id, location_id)
  values (v_tenant, p_variant_id, p_location_id)
  on conflict (variant_id, location_id) do nothing;
  select s.quantity into v_old from public.stock_levels as s
   where s.variant_id = p_variant_id and s.location_id = p_location_id for update;
  v_new := coalesce(p_quantity, v_old);
  update public.stock_levels as s
     set quantity = v_new,
         reorder_level = coalesce(p_reorder_level, s.reorder_level),
         updated_at = now(),
         updated_by = auth.uid()
   where s.variant_id = p_variant_id and s.location_id = p_location_id;
  if v_new <> v_old then
    insert into public.stock_movements (tenant_id, variant_id, location_id, change, quantity_after, reason, note, created_by)
    values (v_tenant, p_variant_id, p_location_id, v_new - v_old, v_new, 'count', left(btrim(coalesce(p_note, '')), 300), auth.uid());
  end if;
  return v_new;
end;
$$;
revoke execute on function public.set_stock(uuid, uuid, numeric, numeric, text) from public, anon;
grant execute on function public.set_stock(uuid, uuid, numeric, numeric, text) to authenticated;

-- Moves stock from one location to another, for example from the warehouse to a store.
create or replace function public.transfer_stock(
  p_variant_id uuid,
  p_from_location uuid,
  p_to_location uuid,
  p_quantity numeric,
  p_note text default ''
)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_tenant uuid := public.current_tenant_id();
  v_held numeric;
  v_note text := left(btrim(coalesce(p_note, '')), 300);
begin
  if not public.has_permission('stock.manage') then
    raise exception 'You are not allowed to change stock.';
  end if;
  if p_quantity is null or p_quantity <= 0 then
    raise exception 'Enter a quantity above zero.';
  end if;
  if p_from_location = p_to_location then
    raise exception 'Choose two different locations.';
  end if;
  if not exists (select 1 from public.product_variants as v where v.id = p_variant_id and v.tenant_id = v_tenant) then
    raise exception 'That variant no longer exists.';
  end if;
  if (select count(*) from public.locations as l
       where l.tenant_id = v_tenant and l.is_active and l.id in (p_from_location, p_to_location)) <> 2 then
    raise exception 'Choose active stores or warehouses.';
  end if;
  select s.quantity into v_held from public.stock_levels as s
   where s.variant_id = p_variant_id and s.location_id = p_from_location for update;
  if v_held is null or v_held < p_quantity then
    raise exception 'Not enough stock at the source. It holds %.', coalesce(v_held, 0);
  end if;
  update public.stock_levels as s
     set quantity = s.quantity - p_quantity, updated_at = now(), updated_by = auth.uid()
   where s.variant_id = p_variant_id and s.location_id = p_from_location;
  insert into public.stock_levels (tenant_id, variant_id, location_id, quantity, updated_by)
  values (v_tenant, p_variant_id, p_to_location, p_quantity, auth.uid())
  on conflict (variant_id, location_id)
    do update set quantity = public.stock_levels.quantity + excluded.quantity, updated_at = now(), updated_by = auth.uid();
  insert into public.stock_movements (tenant_id, variant_id, location_id, change, quantity_after, reason, note, created_by)
  values
    (v_tenant, p_variant_id, p_from_location, -p_quantity, v_held - p_quantity, 'transfer_out', v_note, auth.uid()),
    (v_tenant, p_variant_id, p_to_location, p_quantity,
     (select s.quantity from public.stock_levels as s where s.variant_id = p_variant_id and s.location_id = p_to_location),
     'transfer_in', v_note, auth.uid());
end;
$$;
revoke execute on function public.transfer_stock(uuid, uuid, uuid, numeric, text) from public, anon;
grant execute on function public.transfer_stock(uuid, uuid, uuid, numeric, text) to authenticated;

-- 8. save_variant: stock is no longer typed over. A new variant may bring opening stock, which goes to the default
--    location. Changing stock later happens on the Stock page, so it is counted and logged per location.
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
      v_product, v_code, v_variant_name, p_unit_id, 0, coalesce(p_buy_price, 0),
      coalesce(p_wholesale_price, 0), coalesce(p_selling_price, 0), coalesce(p_on_sale, false),
      coalesce(p_sale_price, 0), coalesce(p_is_active, true)
    ) returning id into v_variant;
    perform public.add_opening_stock(v_variant, p_stock);
  else
    update public.product_variants as v
       set product_id = v_product, code = v_code, name = v_variant_name, unit_id = p_unit_id,
           buy_price = coalesce(p_buy_price, 0),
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

-- 9. Reading stock. Both run as the caller, so row level security decides what is visible.
--
-- One row per active variant and active location. Status:
--   out  nothing here, and either a reorder level is set or the variant has no stock anywhere
--   low  something here, at or under the reorder level (a level of zero means "not tracked")
--   ok   everything else, including an empty location the shop does not track for that variant
create or replace function public.stock_rows()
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
  status text
)
language sql
stable
set search_path = ''
as $$
  select r.variant_id, r.product_name, r.local_name, r.variant_name, r.code, r.unit_symbol, r.location_id,
         r.location_name, r.location_kind, r.quantity, r.reorder_level,
         case
           when r.quantity <= 0 and (r.reorder_level > 0 or r.total <= 0) then 'out'
           when r.quantity > 0 and r.reorder_level > 0 and r.quantity <= r.reorder_level then 'low'
           else 'ok'
         end
    from (
      select v.id as variant_id, p.name as product_name, p.local_name, v.name as variant_name, v.code, u.symbol as unit_symbol,
             l.id as location_id, l.name as location_name, l.kind as location_kind,
             coalesce(s.quantity, 0) as quantity, coalesce(s.reorder_level, 0) as reorder_level, v.stock as total
        from public.product_variants as v
        join public.products as p on p.id = v.product_id
        join public.product_units as u on u.id = v.unit_id
        cross join public.locations as l
        left join public.stock_levels as s on s.variant_id = v.id and s.location_id = l.id
       where v.is_active and p.is_active and l.is_active
    ) as r;
$$;
revoke execute on function public.stock_rows() from public, anon;
grant execute on function public.stock_rows() to authenticated;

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
     and (coalesce(p_status, 'all') in ('all', '') or r.status = p_status)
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

-- Counts for the dashboard: variants that need attention, and how many variants and locations exist.
create or replace function public.stock_summary()
returns table (out_variants bigint, low_variants bigint, variants bigint, locations bigint)
language sql
stable
set search_path = ''
as $$
  select
    count(distinct r.variant_id) filter (where r.status = 'out'),
    count(distinct r.variant_id) filter (where r.status = 'low'),
    count(distinct r.variant_id),
    count(distinct r.location_id)
  from public.stock_rows() as r;
$$;
revoke execute on function public.stock_summary() from public, anon;
grant execute on function public.stock_summary() to authenticated;

-- 10. Admins protect each other. Disabling or removing a person who holds the Admin role is refused: change their
--     role first (downgrade them, or give the Admin role to someone else), then they can be disabled. The workspace
--     still always keeps one enabled admin.
create or replace function public.keep_one_admin()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_was_admin boolean := exists (select 1 from public.roles as r where r.id = old.role_id and r.is_system);
  v_is_admin boolean;
begin
  -- A delete that comes from deleting the tenant itself is allowed: the tenant row is gone by then.
  if old.enabled and v_was_admin and exists (select 1 from public.tenants as t where t.id = old.tenant_id) then
    if tg_op = 'DELETE' then
      raise exception 'Change this admin''s role first. An admin cannot be removed directly.';
    end if;
    v_is_admin := exists (select 1 from public.roles as r where r.id = new.role_id and r.is_system);
    if v_is_admin and not new.enabled then
      raise exception 'Change this admin''s role first. An admin cannot be disabled directly.';
    end if;
    -- Moving an admin to another role (the migrate or downgrade path) needs another enabled admin to remain.
    if not v_is_admin and not exists (
         select 1
           from public.users as u
           join public.roles as r on r.id = u.role_id and r.is_system
          where u.tenant_id = old.tenant_id
            and u.enabled
            and u.id <> old.id
       ) then
      raise exception 'a workspace needs at least one enabled admin';
    end if;
  end if;
  if tg_op = 'DELETE' then
    return old;
  end if;
  return new;
end;
$$;
