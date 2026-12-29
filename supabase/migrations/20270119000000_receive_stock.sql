-- Receiving stock: goods bought from a supplier. One call adds the quantity at a location, remembers what that batch cost
-- per unit, and moves the item's buy price to the weighted average of everything on hand.
-- Depends on 20261230000000_locations_and_stock.sql, 20270101000300_location_scoped_stock.sql and
-- 20270101000400_cost_visibility.sql.
--
-- Example: 50 kg on hand at 40 per kg, then 50 kg arrive at 50 per kg. The buy price becomes 45 per kg. Each batch stays in
-- stock_movements (reason 'purchase') with its own unit cost, so the history shows 50 kg at 40, then 50 kg at 50.
-- Averaging is the costing method on purpose: a sale takes the buy price at the time of sale (bill_items.unit_cost), and
-- the shop does not track which batch a bolt came from.
-- 1. The unit cost of a batch. Only people with products.cost.view may read it, like product_variants.buy_price.
alter table public.stock_movements add column unit_cost numeric(12, 4);
alter table public.stock_movements add constraint stock_movements_unit_cost_not_negative check (unit_cost is null or unit_cost >= 0);
revoke select on public.stock_movements from authenticated;
grant select (
  id, tenant_id, variant_id, location_id, change, quantity_after, reason, note, created_at, created_by, bill_id, credit_note_id
) on public.stock_movements to authenticated;
-- 2. Receive a batch. Returns the quantity now held at the location, and the new buy price for a caller who may see cost.
--    p_unit_cost is the price of ONE unit (one kg, one piece), never the price of the whole batch. A null cost receives the
--    goods without touching the buy price. p_selling_price, when given, replaces the variant's selling price.
create or replace function public.receive_stock(
  p_variant_id uuid,
  p_location_id uuid,
  p_quantity numeric,
  p_unit_cost numeric default null,
  p_selling_price numeric default null,
  p_note text default ''
)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_tenant uuid := public.current_tenant_id();
  v_total numeric;
  v_buy numeric;
  v_new_buy numeric;
  v_new_quantity numeric;
  v_sees_cost boolean := public.has_permission('products.cost.view');
begin
  if not public.has_permission('stock.manage') then
    raise exception 'You are not allowed to change stock.';
  end if;
  if p_quantity is null or p_quantity <= 0 then
    raise exception 'Enter a quantity above zero.';
  end if;
  if p_unit_cost is not null and p_unit_cost < 0 then
    raise exception 'The cost cannot be negative.';
  end if;
  if p_unit_cost is not null and not v_sees_cost then
    raise exception 'You are not allowed to enter cost prices.';
  end if;
  if p_selling_price is not null and p_selling_price < 0 then
    raise exception 'The selling price cannot be negative.';
  end if;
  if p_selling_price is not null and not public.has_permission('products.manage') then
    raise exception 'You are not allowed to change prices.';
  end if;
  if not exists (select 1 from public.locations as l where l.id = p_location_id and l.tenant_id = v_tenant and l.is_active) then
    raise exception 'Choose an active store or warehouse.';
  end if;
  if not public.has_location_access(p_location_id) then
    raise exception 'You do not have access to that location.';
  end if;
  -- Lock the variant first, so two receipts at once cannot both average against the same old total.
  select v.stock, v.buy_price into v_total, v_buy
    from public.product_variants as v
   where v.id = p_variant_id and v.tenant_id = v_tenant
   for update;
  if not found then
    raise exception 'That variant no longer exists.';
  end if;
  insert into public.stock_levels (tenant_id, variant_id, location_id)
  values (v_tenant, p_variant_id, p_location_id)
  on conflict (variant_id, location_id) do nothing;
  update public.stock_levels as s
     set quantity = s.quantity + p_quantity, updated_at = now(), updated_by = auth.uid()
   where s.variant_id = p_variant_id and s.location_id = p_location_id
  returning s.quantity into v_new_quantity;
  insert into public.stock_movements (tenant_id, variant_id, location_id, change, quantity_after, reason, note, unit_cost, created_by)
  values (v_tenant, p_variant_id, p_location_id, p_quantity, v_new_quantity, 'purchase', left(btrim(coalesce(p_note, '')), 300),
          p_unit_cost, auth.uid());
  if p_unit_cost is not null then
    -- Stock that was oversold (a negative total) counts as nothing, so the new batch sets the price on its own.
    if v_total > 0 then
      v_new_buy := round((v_total * v_buy + p_quantity * p_unit_cost) / (v_total + p_quantity), 2);
    else
      v_new_buy := round(p_unit_cost, 2);
    end if;
    update public.product_variants as v set buy_price = v_new_buy, updated_at = now(), updated_by = auth.uid() where v.id = p_variant_id;
  end if;
  if p_selling_price is not null then
    update public.product_variants as v set selling_price = round(p_selling_price, 2), updated_at = now(), updated_by = auth.uid()
     where v.id = p_variant_id;
  end if;
  return jsonb_build_object('quantity', v_new_quantity, 'buyPrice', case when v_sees_cost then v_new_buy end);
end;
$$;
revoke execute on function public.receive_stock(uuid, uuid, numeric, numeric, numeric, text) from public, anon;
grant execute on function public.receive_stock(uuid, uuid, numeric, numeric, numeric, text) to authenticated;
-- 3. The latest batches received for a variant, newest first. The unit cost is null for a caller without products.cost.view.
create or replace function public.recent_receipts(p_variant_id uuid, p_limit int default 5)
returns table (received_at timestamptz, location_name text, quantity numeric, unit_cost numeric, note text)
language plpgsql
stable
security definer
set search_path = ''
as $$
begin
  if not (public.has_permission('stock.view') or public.has_permission('stock.manage')) then
    raise exception 'You are not allowed to see stock.';
  end if;
  return query
    select m.created_at, l.name, m.change, case when public.has_permission('products.cost.view') then m.unit_cost end, m.note
      from public.stock_movements as m
      join public.locations as l on l.id = m.location_id
     where m.variant_id = p_variant_id
       and m.tenant_id = public.current_tenant_id()
       and m.reason = 'purchase'
       and public.has_location_access(m.location_id)
     order by m.created_at desc, m.id desc
     limit least(greatest(coalesce(p_limit, 5), 1), 20);
end;
$$;
revoke execute on function public.recent_receipts(uuid, int) from public, anon;
grant execute on function public.recent_receipts(uuid, int) to authenticated;
