-- Stock rules: sell below zero stock (optional), a default reorder level for new stock rows, and the settings keys the
-- Settings page writes for them and for idle sign-out. Depends on 20270108000000_quotes.sql (_make_bill),
-- 20270102000000_dashboard_metrics.sql and 20270118000000_workspace_settings.sql (configs_preference_values).
--
-- 1. Reading one preference of a workspace from inside the database. Preferences are PREFERENCE rows of configs.
create or replace function public.preference_of(p_tenant uuid, p_key text)
returns text
language sql
stable
security definer
set search_path = ''
as $$
  select c.value from public.configs as c
   where c.tenant_id = p_tenant and c.used_for = 'PREFERENCE' and c.key = p_key and c.is_active;
$$;
revoke execute on function public.preference_of(uuid, text) from public, anon, authenticated;
-- 2. The values of the new keys are checked as well. This replaces the check from 20270118000000.
alter table public.configs drop constraint configs_preference_values;
alter table public.configs add constraint configs_preference_values check (
  used_for <> 'PREFERENCE'
  or case key
       when 'DATE_FORMAT' then value in ('dmy', 'mdy', 'ymd', 'dmon')
       when 'TIME_FORMAT' then value in ('12h', '24h')
       when 'NUMBER_FORMAT' then value in ('indian', 'international')
       when 'CURRENCY_SYMBOL' then char_length(value) between 1 and 5
       when 'QUOTE_VALID_DAYS' then value in ('3', '7', '15', '30')
       when 'BUSINESS_PHONE' then char_length(value) <= 30
       when 'BUSINESS_EMAIL' then char_length(value) <= 120
       when 'BUSINESS_ADDRESS' then char_length(value) <= 300
       when 'BILL_FOOTER' then char_length(value) <= 200
       when 'BILL_TERMS' then char_length(value) <= 1000
       when 'ALLOW_NEGATIVE_STOCK' then value = 'yes'
       when 'DEFAULT_REORDER_LEVEL' then value ~ '^[0-9]{1,9}(\.[0-9]{1,3})?$'
       when 'IDLE_SIGNOUT_MINUTES' then value in ('15', '30', '60', '120', '480')
       else true
     end
);
-- 3. Stock may go below zero only when the workspace allows it. The two table checks are replaced by one guard that looks
--    at the preference. While it is off, nothing can newly go below zero. A row that is already below zero (from the time
--    it was on) may rise towards zero but not fall further.
alter table public.stock_levels drop constraint stock_levels_quantity_not_negative;
alter table public.product_variants drop constraint product_variants_stock_not_negative;
create or replace function public.guard_negative_stock()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  if new.quantity < 0
     and (tg_op = 'INSERT' or new.quantity < old.quantity)
     and coalesce(public.preference_of(new.tenant_id, 'ALLOW_NEGATIVE_STOCK'), '') <> 'yes' then
    raise exception 'Stock cannot go below zero.' using errcode = '23514';
  end if;
  return new;
end;
$$;
revoke execute on function public.guard_negative_stock() from public, anon, authenticated;
create trigger stock_levels_guard_negative
  before insert or update of quantity on public.stock_levels
  for each row execute function public.guard_negative_stock();
-- 4. A new stock row starts at the workspace's default reorder level when it has one. Zero still means "not tracked".
create or replace function public.default_reorder_level()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_default text := public.preference_of(new.tenant_id, 'DEFAULT_REORDER_LEVEL');
begin
  if new.reorder_level = 0 and v_default ~ '^[0-9]{1,9}(\.[0-9]{1,3})?$' then
    new.reorder_level := v_default::numeric;
  end if;
  return new;
end;
$$;
revoke execute on function public.default_reorder_level() from public, anon, authenticated;
create trigger stock_levels_default_reorder
  before insert on public.stock_levels
  for each row execute function public.default_reorder_level();
-- Gives the default to the rows that have no level yet. Returns how many changed. Only for people who manage settings.
create or replace function public.apply_default_reorder_level()
returns int
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_tenant uuid := public.current_tenant_id();
  v_default text;
  v_n int;
begin
  if v_tenant is null or not public.has_permission('settings.manage') then
    raise exception 'You are not allowed to change settings.';
  end if;
  v_default := public.preference_of(v_tenant, 'DEFAULT_REORDER_LEVEL');
  if v_default is null or v_default::numeric <= 0 then
    raise exception 'Save a default reorder level first.';
  end if;
  update public.stock_levels as s
     set reorder_level = v_default::numeric, updated_at = now(), updated_by = auth.uid()
   where s.tenant_id = v_tenant and s.reorder_level = 0;
  get diagnostics v_n = row_count;
  return v_n;
end;
$$;
revoke execute on function public.apply_default_reorder_level() from public, anon;
grant execute on function public.apply_default_reorder_level() to authenticated;
-- 5. Making a bill. Same as 20270108000000 except for the stock rule: when the workspace allows it, an item with too little
--    stock can still be sold, and the stock row is made if it did not exist.
create or replace function public._make_bill(
  p_request_id uuid,
  p_location_id uuid,
  p_party_id uuid,
  p_lines jsonb,
  p_payments jsonb,
  p_quote_id uuid
)
returns uuid
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_tenant uuid := public.current_tenant_id();
  v_existing uuid;
  v_tz text;
  v_fy_start int;
  v_fy text;
  v_cap numeric;
  v_override boolean;
  v_apply boolean;
  v_bill uuid;
  v_number text;
  v_short text[] := '{}';
  v_count int;
  v_distinct int;
  r record;
  v_held numeric;
  v_name text;
  v_unit text;
  v_price numeric;
  v_gross numeric;
  v_disc numeric;
  v_tax numeric;
  v_subtotal numeric := 0;
  v_discount_total numeric := 0;
  v_tax_total numeric := 0;
  v_grand numeric := 0;
  v_paid numeric := 0;
  v_pay record;
  v_allow_neg boolean;
begin
  -- The public functions (create_bill, bill_from_quote) check who may call. This one only needs a workspace.
  if v_tenant is null then
    raise exception 'You are not allowed to create bills.';
  end if;
  if p_request_id is null then
    raise exception 'The bill has no request id.';
  end if;
  select b.id into v_existing from public.bills as b where b.tenant_id = v_tenant and b.request_id = p_request_id;
  if v_existing is not null then
    return v_existing;
  end if;
  if not exists (
    select 1 from public.locations as l where l.id = p_location_id and l.tenant_id = v_tenant and l.is_active
  ) then
    raise exception 'Choose an active store or warehouse.';
  end if;
  if not public.has_location_access(p_location_id) then
    raise exception 'You do not have access to that location.';
  end if;
  if p_party_id is not null and not exists (
    select 1 from public.parties as p where p.id = p_party_id and p.tenant_id = v_tenant and p.is_active and p.is_customer
  ) then
    raise exception 'Choose an active customer.';
  end if;
  -- The lines.
  if p_lines is null or jsonb_typeof(p_lines) <> 'array' or jsonb_array_length(p_lines) not between 1 and 100 then
    raise exception 'A bill needs 1 to 100 items.';
  end if;
  begin
    perform (e.value ->> 'variant_id')::uuid, (e.value ->> 'quantity')::numeric, coalesce((e.value ->> 'discount')::numeric, 0)
       from jsonb_array_elements(p_lines) as e;
  exception when others then
    raise exception 'An item on the bill is not valid.';
  end;
  select count(*), count(distinct (e.value ->> 'variant_id')) into v_count, v_distinct from jsonb_array_elements(p_lines) as e;
  if v_count <> v_distinct then
    raise exception 'Each item can be on the bill once. Change its quantity instead.';
  end if;
  select coalesce(max(ro.max_discount_pct), 0) into v_cap
    from public.users as u join public.roles as ro on ro.id = u.role_id where u.id = auth.uid();
  v_override := public.has_permission('discounts.override');
  v_apply := public.has_permission('discounts.apply') or v_override;
  -- A workspace can choose to sell what the shelf does not show yet (Settings, Stock). Stock then goes below zero.
  v_allow_neg := coalesce(public.preference_of(v_tenant, 'ALLOW_NEGATIVE_STOCK'), '') = 'yes';
  -- Pass 1: lock the stock of every item (in a fixed order, so two bills cannot wait on each other) and list shortages.
  for r in
    select (e.value ->> 'variant_id')::uuid as variant_id, (e.value ->> 'quantity')::numeric as quantity
      from jsonb_array_elements(p_lines) as e
     order by 1
  loop
    if r.quantity is null or r.quantity <= 0 or r.quantity > 1000000000 or r.quantity <> round(r.quantity, 3) then
      raise exception 'Quantities must be above zero, with up to 3 decimals.';
    end if;
    select p.name || case when v.name <> '' then ' ' || v.name else '' end, u.symbol
      into v_name, v_unit
      from public.product_variants as v
      join public.products as p on p.id = v.product_id
      join public.product_units as u on u.id = v.unit_id
     where v.id = r.variant_id and v.tenant_id = v_tenant and v.is_active and p.is_active;
    if v_name is null then
      raise exception 'An item on the bill is no longer available.';
    end if;
    select s.quantity into v_held from public.stock_levels as s
     where s.variant_id = r.variant_id and s.location_id = p_location_id for update;
    if not v_allow_neg and coalesce(v_held, 0) < r.quantity then
      v_short := v_short || (v_name || ' (' || trim_scale(coalesce(v_held, 0))::text || ' ' || v_unit || ' here)');
    end if;
  end loop;
  if cardinality(v_short) > 0 then
    raise exception 'Not enough stock for: %.', (select string_agg(x, ', ' order by x) from unnest(v_short) as x);
  end if;
  -- Number and header.
  select t.timezone, t.fy_start_month into v_tz, v_fy_start from public.tenants as t where t.id = v_tenant;
  v_fy := public.financial_year_label((now() at time zone v_tz)::date, v_fy_start);
  v_number := public.take_document_number(v_tenant, p_location_id, v_fy, 'invoice');
  insert into public.bills (tenant_id, location_id, number, party_id, request_id, created_by, quote_id)
  values (v_tenant, p_location_id, v_number, p_party_id, p_request_id, auth.uid(), p_quote_id)
  returning id into v_bill;
  -- Pass 2: price every line from the database, apply the discount, take the stock.
  for r in
    select (e.value ->> 'variant_id')::uuid as variant_id, (e.value ->> 'quantity')::numeric as quantity,
           round(coalesce((e.value ->> 'discount')::numeric, 0), 2) as discount, e.ord::int as line_no,
           (e.value ->> 'unit_price')::numeric as quote_price, (e.value ->> 'tax_rate_pct')::numeric as quote_tax
      from jsonb_array_elements(p_lines) with ordinality as e(value, ord)
     order by 1
  loop
    select p.name as product_name, v.name as variant_name, u.symbol as unit_symbol, v.buy_price, v.tax_rate_pct,
           case when v.on_sale and v.sale_price > 0 then v.sale_price else v.selling_price end as price
      into strict v_pay
      from public.product_variants as v
      join public.products as p on p.id = v.product_id
      join public.product_units as u on u.id = v.unit_id
     where v.id = r.variant_id;
    -- A bill made from an approved quotation keeps the price and tax rate that were quoted. Any other bill is priced from the variant.
    v_price := case when p_quote_id is not null then r.quote_price else v_pay.price end;
    if v_price <= 0 then
      raise exception '% has no selling price. Set one on the Products page first.',
        v_pay.product_name || case when v_pay.variant_name <> '' then ' ' || v_pay.variant_name else '' end;
    end if;
    v_gross := round(r.quantity * v_price, 2);
    v_disc := r.discount;
    if v_disc < 0 or v_disc > v_gross then
      raise exception 'The discount on % cannot be more than the item total.', v_pay.product_name;
    end if;
    if v_disc > 0 then
      if p_quote_id is null and not v_apply then
        raise exception 'You are not allowed to give discounts.';
      end if;
      if p_quote_id is null and not v_override and v_disc * 100 > v_gross * v_cap then
        raise exception 'The discount on % is above your limit of % percent.', v_pay.product_name, v_cap;
      end if;
    end if;
    v_tax := round((v_gross - v_disc) * (case when p_quote_id is not null then r.quote_tax else v_pay.tax_rate_pct end) / 100, 2);
    insert into public.bill_items (
      tenant_id, bill_id, line_no, variant_id, product_name, variant_name, unit_symbol, quantity, unit_price,
      line_gross, line_discount, tax_rate_pct, line_tax, line_total, unit_cost
    ) values (
      v_tenant, v_bill, r.line_no, r.variant_id, v_pay.product_name, v_pay.variant_name, v_pay.unit_symbol, r.quantity,
      v_price, v_gross, v_disc, (case when p_quote_id is not null then r.quote_tax else v_pay.tax_rate_pct end), v_tax, v_gross - v_disc + v_tax, v_pay.buy_price
    );
    update public.stock_levels as s
       set quantity = s.quantity - r.quantity, updated_at = now(), updated_by = auth.uid()
     where s.variant_id = r.variant_id and s.location_id = p_location_id
    returning s.quantity into v_held;
    if not found then
      -- Only reachable when the workspace sells stock it has not counted: without the rule, pass 1 refused the bill. An
      -- upsert is not used because the guard trigger would see the negative value of the insert before the conflict.
      insert into public.stock_levels (tenant_id, variant_id, location_id, quantity, updated_by)
      values (v_tenant, r.variant_id, p_location_id, -r.quantity, auth.uid())
      returning quantity into v_held;
    end if;
    insert into public.stock_movements (tenant_id, variant_id, location_id, change, quantity_after, reason, note, created_by, bill_id)
    values (v_tenant, r.variant_id, p_location_id, -r.quantity, v_held, 'sale', v_number, auth.uid(), v_bill);
    v_subtotal := v_subtotal + v_gross;
    v_discount_total := v_discount_total + v_disc;
    v_tax_total := v_tax_total + v_tax;
    v_grand := v_grand + (v_gross - v_disc + v_tax);
  end loop;
  -- Payments. What is left is credit.
  if p_payments is not null and jsonb_typeof(p_payments) <> 'array' then
    raise exception 'A payment is not valid.';
  end if;
  for v_pay in
    select e.value ->> 'mode' as mode, round((e.value ->> 'amount')::numeric, 2) as amount,
           nullif(btrim(coalesce(e.value ->> 'reference', '')), '') as reference
      from jsonb_array_elements(coalesce(p_payments, '[]'::jsonb)) as e
  loop
    if v_pay.mode not in ('cash', 'card', 'upi', 'bank') or v_pay.amount is null or v_pay.amount <= 0
       or char_length(coalesce(v_pay.reference, '')) > 60 then
      raise exception 'A payment is not valid.';
    end if;
    insert into public.bill_payments (tenant_id, bill_id, mode, amount, reference)
    values (v_tenant, v_bill, v_pay.mode, v_pay.amount, v_pay.reference);
    v_paid := v_paid + v_pay.amount;
  end loop;
  if v_paid > v_grand then
    raise exception 'The payments are more than the bill total.';
  end if;
  if v_paid < v_grand and p_party_id is null then
    raise exception 'Choose a customer to sell on credit, or take the full payment.';
  end if;
  update public.bills as b
     set subtotal = v_subtotal, discount_total = v_discount_total, tax_total = v_tax_total, grand_total = v_grand,
         paid_total = v_paid, balance = v_grand - v_paid
   where b.id = v_bill;
  return v_bill;
exception
  when unique_violation then
    -- Two taps at once: the other one made the bill.
    select b.id into v_existing from public.bills as b where b.tenant_id = v_tenant and b.request_id = p_request_id;
    if v_existing is not null then
      return v_existing;
    end if;
    raise;
end;
$$;
revoke execute on function public._make_bill(uuid, uuid, uuid, jsonb, jsonb, uuid) from public, anon, authenticated;
-- 6. Stock valued in money counts only what is on the shelf, so selling ahead of a count does not lower the value.
create or replace function public.dashboard_kpis()
returns table (
  products bigint,
  products_added_30d bigint,
  variants bigint,
  locations bigint,
  stock_value numeric,
  low_variants bigint,
  out_variants bigint
)
language sql
stable
set search_path = ''
as $$
  with can_stock as (
    select (select public.has_permission('stock.view')) or (select public.has_permission('stock.manage')) as ok
  )
  select
    (select count(*) from public.products as p where p.is_active),
    (select count(*) from public.products as p where p.is_active and p.created_at >= now() - interval '30 days'),
    case when c.ok then s.variants end,
    case when c.ok then s.locations end,
    case when c.ok then (
      select coalesce(sum(greatest(l.quantity, 0) * v.selling_price), 0)
        from public.stock_levels as l
        join public.product_variants as v on v.id = l.variant_id
        join public.products as p on p.id = v.product_id
        join public.locations as loc on loc.id = l.location_id
       where v.is_active and p.is_active and loc.is_active
    ) end,
    case when c.ok then s.low_variants end,
    case when c.ok then s.out_variants end
  from can_stock as c
  cross join public.stock_summary() as s;
$$;
create or replace function public.stock_cost_value()
returns numeric
language plpgsql
stable
security definer
set search_path = ''
as $$
begin
  if not public.has_permission('products.cost.view')
     or not (public.has_permission('stock.view') or public.has_permission('stock.manage')) then
    return null;
  end if;
  return (
    select coalesce(sum(greatest(l.quantity, 0) * v.buy_price), 0)
      from public.stock_levels as l
      join public.product_variants as v on v.id = l.variant_id
      join public.products as p on p.id = v.product_id
      join public.locations as loc on loc.id = l.location_id
     where l.tenant_id = public.current_tenant_id()
       and public.has_location_access(l.location_id)
       and v.is_active and p.is_active and loc.is_active
  );
end;
$$;
