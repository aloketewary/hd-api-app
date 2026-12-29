-- Foundation part 4: stock is shown and changed only at the locations a person may use.
-- Depends on 20270101000200_user_locations.sql (has_location_access) and 20261230000000_locations_and_stock.sql.
--
-- Reads: the stock policies, stock_rows() (so list_stock and stock_summary), and the default location.
-- Writes: clients have no write grant on stock_levels or stock_movements, so the write path is the functions. Each of
-- set_stock, transfer_stock and add_opening_stock now refuses a location the caller may not use. add_opening_stock
-- takes its location from default_location_id(), which is scoped, so it needs no change of its own.
-- Stock totals on product_variants.stock are still the sum over every location (see sync_variant_stock).

-- 1. Read policies. The tenant guard stays as it was. Only the location filter is new.
drop policy stock_levels_read on public.stock_levels;
create policy stock_levels_read on public.stock_levels for select to authenticated
  using (public.has_location_access(location_id)
         and ((select public.has_permission('stock.view')) or (select public.has_permission('stock.manage'))
              or (select public.has_permission('locations.manage'))));

drop policy stock_movements_read on public.stock_movements;
create policy stock_movements_read on public.stock_movements for select to authenticated
  using (public.has_location_access(location_id)
         and ((select public.has_permission('stock.view')) or (select public.has_permission('stock.manage'))
              or (select public.has_permission('locations.manage'))));

-- 2. The location a new variant's opening stock goes to: the oldest active location the caller may use.
create or replace function public.default_location_id()
returns uuid
language sql
stable
security definer
set search_path = ''
as $$
  select l.id
    from public.locations as l
   where l.tenant_id = public.current_tenant_id() and l.is_active and public.has_location_access(l.id)
   order by l.created_at, l.id
   limit 1;
$$;
revoke execute on function public.default_location_id() from public, anon;
grant execute on function public.default_location_id() to authenticated;

-- 3. Reading stock. Same columns and status rules as before, one row per variant and location the caller may use.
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
       where v.is_active and p.is_active and l.is_active and public.has_location_access(l.id)
    ) as r;
$$;
revoke execute on function public.stock_rows() from public, anon;
grant execute on function public.stock_rows() to authenticated;

-- 4. Setting a count. Refuses a location the caller may not use, after the usual checks.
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
  if not public.has_location_access(p_location_id) then
    raise exception 'You do not have access to that location.';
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

-- 5. Moving stock. Refuses when either end is a location the caller may not use.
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
  if not public.has_location_access(p_from_location) or not public.has_location_access(p_to_location) then
    raise exception 'You do not have access to that location.';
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
