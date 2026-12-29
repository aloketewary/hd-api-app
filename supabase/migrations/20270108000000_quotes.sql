-- Quotations. See billing_design.md. Depends on 20270104000000_bills.sql, 20270105000000_counter_search.sql and
-- 20270107000000_billing_settings.sql.
--
-- A salesperson makes a quotation (quotes.create). Someone with quotes.approve approves or rejects it. Billing turns an
-- approved quotation into a bill at the quoted prices (bills.create). A quotation holds no stock. Stock is checked when it
-- is billed. A quotation expires on its valid-until date. Hidden referral fees are not part of this step.
-- 1. Numbering. Quotations have their own series, so they never share a number with a tax invoice. Their numbers start
--    with Q, for example QMS/2026-27/00001.
alter table public.invoice_series drop constraint invoice_series_doc_type_known;
alter table public.invoice_series add constraint invoice_series_doc_type_known check (doc_type in ('invoice', 'quote'));
create or replace function public.take_document_number(p_tenant uuid, p_location uuid, p_fy text, p_doc_type text)
returns text
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_base text;
  v_prefix text;
  v_try int := 0;
  v_n bigint;
begin
  if not exists (
    select 1 from public.invoice_series as s
     where s.tenant_id = p_tenant and s.location_id = p_location and s.financial_year = p_fy and s.doc_type = p_doc_type
  ) then
    select coalesce(nullif(upper(string_agg(left(w, 1), '')), ''), 'INV')
      into v_base
      from regexp_split_to_table((select l.name from public.locations as l where l.id = p_location), '[^A-Za-z0-9]+') as w
     where w <> '';
    v_base := left(v_base, 4);
    v_prefix := v_base;
    while exists (
      select 1 from public.invoice_series as s
       where s.tenant_id = p_tenant and s.financial_year = p_fy and s.doc_type = p_doc_type and s.prefix = v_prefix
    ) loop
      v_try := v_try + 1;
      v_prefix := v_base || v_try::text;
    end loop;
    insert into public.invoice_series (tenant_id, location_id, financial_year, doc_type, prefix)
    values (p_tenant, p_location, p_fy, p_doc_type, v_prefix)
    on conflict do nothing;
  end if;
  update public.invoice_series as s
     set next_number = s.next_number + 1
   where s.tenant_id = p_tenant and s.location_id = p_location and s.financial_year = p_fy and s.doc_type = p_doc_type
  returning s.prefix, s.next_number - 1 into v_prefix, v_n;
  return (case when p_doc_type = 'quote' then 'Q' else '' end) || v_prefix || '/' || p_fy || '/' || lpad(v_n::text, 5, '0');
end;
$$;
revoke execute on function public.take_document_number(uuid, uuid, text, text) from public, anon, authenticated;
-- 2. Tables.
create table public.quotes (
  id uuid primary key default gen_random_uuid(),
  tenant_id uuid not null references public.tenants (id) on delete cascade,
  location_id uuid not null,
  number text not null,
  status text not null default 'pending',
  party_id uuid not null,
  request_id uuid not null,
  subtotal numeric(14, 2) not null default 0,
  discount_total numeric(14, 2) not null default 0,
  tax_total numeric(14, 2) not null default 0,
  grand_total numeric(14, 2) not null default 0,
  valid_until date not null,
  note text,
  created_at timestamptz not null default now(),
  created_by uuid,
  approved_at timestamptz,
  approved_by uuid,
  rejected_at timestamptz,
  rejected_by uuid,
  cancelled_at timestamptz,
  cancelled_by uuid,
  -- The reason given when a quotation is rejected or cancelled.
  closing_reason text,
  billed_at timestamptz,
  unique (tenant_id, id),
  unique (tenant_id, number),
  unique (tenant_id, request_id),
  foreign key (tenant_id, location_id) references public.locations (tenant_id, id),
  foreign key (tenant_id, party_id) references public.parties (tenant_id, id),
  constraint quotes_status_known check (status in ('pending', 'approved', 'rejected', 'cancelled', 'billed')),
  constraint quotes_totals_not_negative check (subtotal >= 0 and discount_total >= 0 and tax_total >= 0 and grand_total >= 0),
  constraint quotes_note_length check (note is null or char_length(note) <= 300),
  constraint quotes_reason_length check (closing_reason is null or char_length(closing_reason) <= 300),
  constraint quotes_closed_has_reason check (status not in ('rejected', 'cancelled') or char_length(btrim(closing_reason)) > 0)
);
create index quotes_tenant_created_idx on public.quotes (tenant_id, created_at desc);
create index quotes_location_idx on public.quotes (location_id);
create index quotes_party_idx on public.quotes (party_id);
create table public.quote_items (
  id uuid primary key default gen_random_uuid(),
  tenant_id uuid not null references public.tenants (id) on delete cascade,
  quote_id uuid not null,
  line_no int not null,
  variant_id uuid not null,
  product_name text not null,
  variant_name text not null default '',
  unit_symbol text not null,
  quantity numeric(14, 3) not null,
  unit_price numeric(12, 2) not null,
  line_gross numeric(14, 2) not null,
  line_discount numeric(14, 2) not null default 0,
  tax_rate_pct numeric(5, 2) not null default 0,
  line_tax numeric(14, 2) not null default 0,
  line_total numeric(14, 2) not null,
  unique (quote_id, line_no),
  foreign key (tenant_id, quote_id) references public.quotes (tenant_id, id) on delete cascade,
  foreign key (tenant_id, variant_id) references public.product_variants (tenant_id, id),
  constraint quote_items_quantity_positive check (quantity > 0),
  constraint quote_items_amounts_valid check (
    unit_price > 0 and line_gross >= 0 and line_discount >= 0 and line_discount <= line_gross and line_tax >= 0
    and line_total = line_gross - line_discount + line_tax
  )
);
create index quote_items_tenant_id_idx on public.quote_items (tenant_id);
create index quote_items_variant_idx on public.quote_items (variant_id);
alter table public.bills add column quote_id uuid;
alter table public.bills add foreign key (tenant_id, quote_id) references public.quotes (tenant_id, id);
create unique index bills_quote_idx on public.bills (quote_id) where quote_id is not null and status = 'final';
-- 3. Row level security: reads only. Quotations are written by the functions below.
do $$
declare
  v_table text;
begin
  foreach v_table in array array['quotes', 'quote_items'] loop
    execute format('alter table public.%I enable row level security', v_table);
    execute format('revoke all on public.%I from anon, authenticated', v_table);
    execute format($p$
      create policy %I on public.%I as restrictive for all to anon, authenticated
        using (tenant_id = (select public.current_tenant_id()))
        with check (tenant_id = (select public.current_tenant_id()))$p$, v_table || '_tenant_guard', v_table);
  end loop;
end $$;
create policy quotes_read on public.quotes for select to authenticated
  using (public.has_location_access(location_id)
         and ((select public.has_permission('quotes.create')) or (select public.has_permission('quotes.approve'))
              or (select public.has_permission('bills.create')) or (select public.has_permission('bills.view'))));
create policy quote_items_read on public.quote_items for select to authenticated
  using (exists (select 1 from public.quotes as q where q.id = quote_id));
grant select on public.quotes, public.quote_items to authenticated;
-- Quotation people read the location list too (a quotation shows where it was made).
drop policy locations_read on public.locations;
create policy locations_read on public.locations for select to authenticated
  using ((select public.has_permission('stock.view')) or (select public.has_permission('stock.manage'))
         or (select public.has_permission('locations.manage')) or (select public.has_permission('bills.create'))
         or (select public.has_permission('bills.view')) or (select public.has_permission('bills.void'))
         or (select public.has_permission('quotes.create')) or (select public.has_permission('quotes.approve')));
-- People who read bills and quotations see the customer on them, so they may read the contact list too.
drop policy parties_read on public.parties;
create policy parties_read on public.parties for select to authenticated
  using ((select public.has_permission('parties.manage')) or (select public.has_permission('bills.create'))
         or (select public.has_permission('quotes.create')) or (select public.has_permission('quotes.approve'))
         or (select public.has_permission('bills.view')) or (select public.has_permission('bills.void')));
-- 4. Bills come through one internal function. create_bill prices from the catalogue as before. A bill made from an
--    approved quotation keeps the quoted prices, tax rates and discounts. No client can send a price to either.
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
    if coalesce(v_held, 0) < r.quantity then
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
create or replace function public.create_bill(
  p_request_id uuid,
  p_location_id uuid,
  p_party_id uuid,
  p_lines jsonb,
  p_payments jsonb default '[]'::jsonb
)
returns uuid
language plpgsql
security definer
set search_path = ''
as $$
begin
  if public.current_tenant_id() is null or not public.has_permission('bills.create') then
    raise exception 'You are not allowed to create bills.';
  end if;
  if p_lines is null or jsonb_typeof(p_lines) <> 'array' then
    raise exception 'A bill needs 1 to 100 items.';
  end if;
  -- Only the variant, quantity and discount of each line are passed on. A price sent by the client is dropped here.
  return public._make_bill(
    p_request_id, p_location_id, p_party_id,
    (select coalesce(jsonb_agg(jsonb_build_object(
        'variant_id', e.value -> 'variant_id', 'quantity', e.value -> 'quantity', 'discount', e.value -> 'discount')), '[]'::jsonb)
       from jsonb_array_elements(p_lines) as e),
    p_payments, null);
end;
$$;
revoke execute on function public.create_bill(uuid, uuid, uuid, jsonb, jsonb) from public, anon;
grant execute on function public.create_bill(uuid, uuid, uuid, jsonb, jsonb) to authenticated;
drop function public.take_bill_number(uuid, uuid, text);
-- 5. The counter lookup also serves quotations.
create or replace function public.search_sellable_items(p_location_id uuid, p_search text default '', p_limit int default 20)
returns table (
  variant_id uuid,
  product_name text,
  local_name text,
  variant_name text,
  code text,
  unit_symbol text,
  unit_price numeric,
  list_price numeric,
  on_sale boolean,
  tax_rate_pct numeric,
  available numeric
)
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  v_tenant uuid := public.current_tenant_id();
  v_term text := btrim(coalesce(p_search, ''));
begin
  if v_tenant is null or not (public.has_permission('bills.create') or public.has_permission('quotes.create')) then
    raise exception 'You are not allowed to create bills.';
  end if;
  if not exists (
    select 1 from public.locations as l where l.id = p_location_id and l.tenant_id = v_tenant and l.is_active
  ) then
    raise exception 'Choose an active store or warehouse.';
  end if;
  if not public.has_location_access(p_location_id) then
    raise exception 'You do not have access to that location.';
  end if;
  return query
    select v.id, p.name, p.local_name, v.name, v.code, u.symbol,
           case when v.on_sale and v.sale_price > 0 then v.sale_price else v.selling_price end,
           v.selling_price, (v.on_sale and v.sale_price > 0), v.tax_rate_pct, coalesce(s.quantity, 0)
      from public.product_variants as v
      join public.products as p on p.id = v.product_id
      join public.product_units as u on u.id = v.unit_id
      left join public.stock_levels as s on s.variant_id = v.id and s.location_id = p_location_id
     where v.tenant_id = v_tenant and v.is_active and p.is_active
       and (v_term = ''
            or p.name ilike '%' || v_term || '%'
            or p.local_name ilike '%' || v_term || '%'
            or v.name ilike '%' || v_term || '%'
            or v.code ilike '%' || v_term || '%')
     order by (lower(coalesce(v.code, '')) = lower(v_term) and v_term <> '') desc, lower(p.name), lower(v.name), v.id
     limit greatest(1, least(coalesce(p_limit, 20), 50));
end;
$$;
revoke execute on function public.search_sellable_items(uuid, text, int) from public, anon;
grant execute on function public.search_sellable_items(uuid, text, int) to authenticated;
-- 6. Helpers for reading.
-- A quotation that is pending or approved past its valid-until date shows as expired.
create or replace function public.quote_shown_status(p_status text, p_valid_until date)
returns text
language sql
stable
set search_path = ''
as $$
  select case
    when p_status in ('pending', 'approved')
         and p_valid_until < (now() at time zone coalesce(public.current_tenant_timezone(), 'UTC'))::date then 'expired'
    else p_status
  end;
$$;
revoke execute on function public.quote_shown_status(text, date) from public, anon;
grant execute on function public.quote_shown_status(text, date) to authenticated;
-- The name of a person in the caller's own workspace, for "made by" and "approved by".
create or replace function public.person_name(p_user uuid)
returns text
language sql
stable
security definer
set search_path = ''
as $$
  select nullif(btrim(u.full_name), '')
    from public.users as u
   where u.id = p_user and u.tenant_id = public.current_tenant_id();
$$;
revoke execute on function public.person_name(uuid) from public, anon;
grant execute on function public.person_name(uuid) to authenticated;
-- 7. Making a quotation. Same pricing and discount rules as a bill, but no stock is checked or held.
create or replace function public.create_quote(
  p_request_id uuid,
  p_location_id uuid,
  p_party_id uuid,
  p_lines jsonb,
  p_valid_days int default 7,
  p_note text default ''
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
  v_quote uuid;
  v_number text;
  v_note text := nullif(btrim(coalesce(p_note, '')), '');
  v_count int;
  v_distinct int;
  r record;
  v_row record;
  v_price numeric;
  v_gross numeric;
  v_disc numeric;
  v_tax numeric;
  v_subtotal numeric := 0;
  v_discount_total numeric := 0;
  v_tax_total numeric := 0;
  v_grand numeric := 0;
begin
  if v_tenant is null or not public.has_permission('quotes.create') then
    raise exception 'You are not allowed to create quotations.';
  end if;
  if p_request_id is null then
    raise exception 'The quotation has no request id.';
  end if;
  select q.id into v_existing from public.quotes as q where q.tenant_id = v_tenant and q.request_id = p_request_id;
  if v_existing is not null then
    return v_existing;
  end if;
  if not exists (select 1 from public.locations as l where l.id = p_location_id and l.tenant_id = v_tenant and l.is_active) then
    raise exception 'Choose an active store or warehouse.';
  end if;
  if not public.has_location_access(p_location_id) then
    raise exception 'You do not have access to that location.';
  end if;
  if p_party_id is null or not exists (
    select 1 from public.parties as p where p.id = p_party_id and p.tenant_id = v_tenant and p.is_active and p.is_customer
  ) then
    raise exception 'Choose an active customer.';
  end if;
  if p_valid_days is null or p_valid_days not between 1 and 90 then
    raise exception 'A quotation can be valid for 1 to 90 days.';
  end if;
  if char_length(coalesce(v_note, '')) > 300 then
    raise exception 'A note can have 300 characters at most.';
  end if;
  if p_lines is null or jsonb_typeof(p_lines) <> 'array' or jsonb_array_length(p_lines) not between 1 and 100 then
    raise exception 'A quotation needs 1 to 100 items.';
  end if;
  begin
    perform (e.value ->> 'variant_id')::uuid, (e.value ->> 'quantity')::numeric, coalesce((e.value ->> 'discount')::numeric, 0)
       from jsonb_array_elements(p_lines) as e;
  exception when others then
    raise exception 'An item on the quotation is not valid.';
  end;
  select count(*), count(distinct (e.value ->> 'variant_id')) into v_count, v_distinct from jsonb_array_elements(p_lines) as e;
  if v_count <> v_distinct then
    raise exception 'Each item can be on the quotation once. Change its quantity instead.';
  end if;
  select coalesce(max(ro.max_discount_pct), 0) into v_cap
    from public.users as u join public.roles as ro on ro.id = u.role_id where u.id = auth.uid();
  v_override := public.has_permission('discounts.override');
  v_apply := public.has_permission('discounts.apply') or v_override;
  select t.timezone, t.fy_start_month into v_tz, v_fy_start from public.tenants as t where t.id = v_tenant;
  v_fy := public.financial_year_label((now() at time zone v_tz)::date, v_fy_start);
  v_number := public.take_document_number(v_tenant, p_location_id, v_fy, 'quote');
  insert into public.quotes (tenant_id, location_id, number, party_id, request_id, valid_until, note, created_by)
  values (v_tenant, p_location_id, v_number, p_party_id, p_request_id, (now() at time zone v_tz)::date + p_valid_days, v_note, auth.uid())
  returning id into v_quote;
  for r in
    select (e.value ->> 'variant_id')::uuid as variant_id, (e.value ->> 'quantity')::numeric as quantity,
           round(coalesce((e.value ->> 'discount')::numeric, 0), 2) as discount, e.ord::int as line_no
      from jsonb_array_elements(p_lines) with ordinality as e(value, ord)
     order by e.ord
  loop
    if r.quantity is null or r.quantity <= 0 or r.quantity > 1000000000 or r.quantity <> round(r.quantity, 3) then
      raise exception 'Quantities must be above zero, with up to 3 decimals.';
    end if;
    select p.name as product_name, v.name as variant_name, u.symbol as unit_symbol, v.tax_rate_pct,
           case when v.on_sale and v.sale_price > 0 then v.sale_price else v.selling_price end as price
      into v_row
      from public.product_variants as v
      join public.products as p on p.id = v.product_id
      join public.product_units as u on u.id = v.unit_id
     where v.id = r.variant_id and v.tenant_id = v_tenant and v.is_active and p.is_active;
    if not found then
      raise exception 'An item on the quotation is no longer available.';
    end if;
    v_price := v_row.price;
    if v_price <= 0 then
      raise exception '% has no selling price. Set one on the Products page first.',
        v_row.product_name || case when v_row.variant_name <> '' then ' ' || v_row.variant_name else '' end;
    end if;
    v_gross := round(r.quantity * v_price, 2);
    v_disc := r.discount;
    if v_disc < 0 or v_disc > v_gross then
      raise exception 'The discount on % cannot be more than the item total.', v_row.product_name;
    end if;
    if v_disc > 0 then
      if not v_apply then
        raise exception 'You are not allowed to give discounts.';
      end if;
      if not v_override and v_disc * 100 > v_gross * v_cap then
        raise exception 'The discount on % is above your limit of % percent.', v_row.product_name, v_cap;
      end if;
    end if;
    v_tax := round((v_gross - v_disc) * v_row.tax_rate_pct / 100, 2);
    insert into public.quote_items (
      tenant_id, quote_id, line_no, variant_id, product_name, variant_name, unit_symbol, quantity, unit_price,
      line_gross, line_discount, tax_rate_pct, line_tax, line_total
    ) values (
      v_tenant, v_quote, r.line_no, r.variant_id, v_row.product_name, v_row.variant_name, v_row.unit_symbol, r.quantity,
      v_price, v_gross, v_disc, v_row.tax_rate_pct, v_tax, v_gross - v_disc + v_tax
    );
    v_subtotal := v_subtotal + v_gross;
    v_discount_total := v_discount_total + v_disc;
    v_tax_total := v_tax_total + v_tax;
    v_grand := v_grand + (v_gross - v_disc + v_tax);
  end loop;
  update public.quotes as q
     set subtotal = v_subtotal, discount_total = v_discount_total, tax_total = v_tax_total, grand_total = v_grand
   where q.id = v_quote;
  return v_quote;
exception
  when unique_violation then
    select q.id into v_existing from public.quotes as q where q.tenant_id = v_tenant and q.request_id = p_request_id;
    if v_existing is not null then
      return v_existing;
    end if;
    raise;
end;
$$;
revoke execute on function public.create_quote(uuid, uuid, uuid, jsonb, int, text) from public, anon;
grant execute on function public.create_quote(uuid, uuid, uuid, jsonb, int, text) to authenticated;
-- 8. Approving, rejecting and cancelling.
create or replace function public.approve_quote(p_quote_id uuid)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_tenant uuid := public.current_tenant_id();
  v_quote public.quotes;
begin
  if v_tenant is null or not public.has_permission('quotes.approve') then
    raise exception 'You are not allowed to approve quotations.';
  end if;
  select * into v_quote from public.quotes as q where q.id = p_quote_id and q.tenant_id = v_tenant for update;
  if not found or not public.has_location_access(v_quote.location_id) then
    raise exception 'That quotation no longer exists.';
  end if;
  if v_quote.status <> 'pending' then
    raise exception 'Only a quotation that is waiting for approval can be approved.';
  end if;
  if public.quote_shown_status(v_quote.status, v_quote.valid_until) = 'expired' then
    raise exception 'This quotation has expired. Make a new one.';
  end if;
  update public.quotes as q set status = 'approved', approved_at = now(), approved_by = auth.uid() where q.id = p_quote_id;
end;
$$;
revoke execute on function public.approve_quote(uuid) from public, anon;
grant execute on function public.approve_quote(uuid) to authenticated;
create or replace function public.reject_quote(p_quote_id uuid, p_reason text)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_tenant uuid := public.current_tenant_id();
  v_quote public.quotes;
  v_reason text := btrim(coalesce(p_reason, ''));
begin
  if v_tenant is null or not public.has_permission('quotes.approve') then
    raise exception 'You are not allowed to approve quotations.';
  end if;
  if char_length(v_reason) not between 1 and 300 then
    raise exception 'Give a reason of 1 to 300 characters.';
  end if;
  select * into v_quote from public.quotes as q where q.id = p_quote_id and q.tenant_id = v_tenant for update;
  if not found or not public.has_location_access(v_quote.location_id) then
    raise exception 'That quotation no longer exists.';
  end if;
  if v_quote.status <> 'pending' then
    raise exception 'Only a quotation that is waiting for approval can be rejected.';
  end if;
  update public.quotes as q
     set status = 'rejected', rejected_at = now(), rejected_by = auth.uid(), closing_reason = v_reason
   where q.id = p_quote_id;
end;
$$;
revoke execute on function public.reject_quote(uuid, text) from public, anon;
grant execute on function public.reject_quote(uuid, text) to authenticated;
-- The person who made a quotation, or an approver, can cancel it while it has not been billed.
create or replace function public.cancel_quote(p_quote_id uuid, p_reason text)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_tenant uuid := public.current_tenant_id();
  v_quote public.quotes;
  v_reason text := btrim(coalesce(p_reason, ''));
begin
  if v_tenant is null or not (public.has_permission('quotes.create') or public.has_permission('quotes.approve')) then
    raise exception 'You are not allowed to cancel quotations.';
  end if;
  if char_length(v_reason) not between 1 and 300 then
    raise exception 'Give a reason of 1 to 300 characters.';
  end if;
  select * into v_quote from public.quotes as q where q.id = p_quote_id and q.tenant_id = v_tenant for update;
  if not found or not public.has_location_access(v_quote.location_id) then
    raise exception 'That quotation no longer exists.';
  end if;
  if v_quote.created_by is distinct from auth.uid() and not public.has_permission('quotes.approve') then
    raise exception 'Only the person who made a quotation, or an approver, can cancel it.';
  end if;
  if v_quote.status not in ('pending', 'approved') then
    raise exception 'Only a quotation that is not yet billed can be cancelled.';
  end if;
  update public.quotes as q
     set status = 'cancelled', cancelled_at = now(), cancelled_by = auth.uid(), closing_reason = v_reason
   where q.id = p_quote_id;
end;
$$;
revoke execute on function public.cancel_quote(uuid, text) from public, anon;
grant execute on function public.cancel_quote(uuid, text) to authenticated;
-- 9. Billing an approved quotation. The bill keeps the quoted prices, tax rates and discounts. Stock is checked now.
--    Asking again with the same request id returns the bill already made.
create or replace function public.bill_from_quote(p_request_id uuid, p_quote_id uuid, p_payments jsonb default '[]'::jsonb)
returns uuid
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_tenant uuid := public.current_tenant_id();
  v_quote public.quotes;
  v_existing uuid;
  v_bill uuid;
begin
  if v_tenant is null or not public.has_permission('bills.create') then
    raise exception 'You are not allowed to create bills.';
  end if;
  if p_request_id is null then
    raise exception 'The bill has no request id.';
  end if;
  select * into v_quote from public.quotes as q where q.id = p_quote_id and q.tenant_id = v_tenant for update;
  if not found or not public.has_location_access(v_quote.location_id) then
    raise exception 'That quotation no longer exists.';
  end if;
  select b.id into v_existing from public.bills as b where b.tenant_id = v_tenant and b.request_id = p_request_id;
  if v_existing is not null then
    return v_existing;
  end if;
  if v_quote.status = 'billed' then
    raise exception 'That quotation has already been billed.';
  end if;
  if v_quote.status = 'pending' then
    raise exception 'This quotation has not been approved yet.';
  end if;
  if v_quote.status in ('rejected', 'cancelled') then
    raise exception 'This quotation was %.', v_quote.status;
  end if;
  if public.quote_shown_status(v_quote.status, v_quote.valid_until) = 'expired' then
    raise exception 'This quotation has expired. Make a new one.';
  end if;
  v_bill := public._make_bill(
    p_request_id, v_quote.location_id, v_quote.party_id,
    (select jsonb_agg(jsonb_build_object(
        'variant_id', i.variant_id, 'quantity', i.quantity, 'discount', i.line_discount,
        'unit_price', i.unit_price, 'tax_rate_pct', i.tax_rate_pct) order by i.line_no)
       from public.quote_items as i where i.quote_id = p_quote_id),
    p_payments, p_quote_id);
  update public.quotes as q set status = 'billed', billed_at = now() where q.id = p_quote_id;
  return v_bill;
end;
$$;
revoke execute on function public.bill_from_quote(uuid, uuid, jsonb) from public, anon;
grant execute on function public.bill_from_quote(uuid, uuid, jsonb) to authenticated;
-- 10. Reading. They run with the caller's rights, so row level security limits them to their locations.
create or replace function public.list_quotes(
  p_search text default '',
  p_status text default 'all',
  p_from date default null,
  p_to date default null,
  p_limit int default 25,
  p_offset int default 0
)
returns table (
  id uuid,
  number text,
  created_at timestamptz,
  status text,
  valid_until date,
  location_name text,
  party_name text,
  item_count bigint,
  grand_total numeric,
  total_count bigint
)
language sql
stable
set search_path = ''
as $$
  with tz as (select coalesce(public.current_tenant_timezone(), 'UTC') as name),
  rows as (
    select q.id, q.number, q.created_at, public.quote_shown_status(q.status, q.valid_until) as shown, q.valid_until,
           l.name as location_name, p.name as party_name,
           (select count(*) from public.quote_items as i where i.quote_id = q.id) as item_count, q.grand_total, tz.name as tz
      from public.quotes as q
      join public.locations as l on l.id = q.location_id
      left join public.parties as p on p.id = q.party_id
      cross join tz
  )
  select r.id, r.number, r.created_at, r.shown, r.valid_until, r.location_name, r.party_name, r.item_count, r.grand_total,
         count(*) over ()
    from rows as r
   where (coalesce(p_status, 'all') = 'all' or r.shown = p_status)
     and (p_from is null or (r.created_at at time zone r.tz)::date >= p_from)
     and (p_to is null or (r.created_at at time zone r.tz)::date <= p_to)
     and (btrim(coalesce(p_search, '')) = ''
          or r.number ilike '%' || btrim(p_search) || '%'
          or r.party_name ilike '%' || btrim(p_search) || '%')
   order by r.created_at desc, r.id
   limit greatest(1, least(coalesce(p_limit, 25), 200))
  offset greatest(0, coalesce(p_offset, 0));
$$;
revoke execute on function public.list_quotes(text, text, date, date, int, int) from public, anon;
grant execute on function public.list_quotes(text, text, date, date, int, int) to authenticated;
create or replace function public.get_quote(p_quote_id uuid)
returns jsonb
language sql
stable
set search_path = ''
as $$
  select jsonb_build_object(
    'id', q.id,
    'number', q.number,
    'status', public.quote_shown_status(q.status, q.valid_until),
    'storedStatus', q.status,
    'createdAt', q.created_at,
    'createdBy', public.person_name(q.created_by),
    'madeByYou', q.created_by is not distinct from auth.uid(),
    'validUntil', q.valid_until,
    'note', q.note,
    'approvedAt', q.approved_at,
    'approvedBy', public.person_name(q.approved_by),
    'closedAt', coalesce(q.rejected_at, q.cancelled_at),
    'closedBy', public.person_name(coalesce(q.rejected_by, q.cancelled_by)),
    'closingReason', q.closing_reason,
    'bill', case when b.id is null then null else jsonb_build_object('id', b.id, 'number', b.number) end,
    'location', jsonb_build_object('id', l.id, 'name', l.name, 'address', l.address, 'city', l.city),
    'party', jsonb_build_object('id', p.id, 'name', p.name, 'phone', p.phone, 'gstin', p.gstin, 'address', p.address, 'city', p.city),
    'subtotal', q.subtotal,
    'discountTotal', q.discount_total,
    'taxTotal', q.tax_total,
    'grandTotal', q.grand_total,
    'items', coalesce((
      select jsonb_agg(jsonb_build_object(
        'lineNo', i.line_no, 'variantId', i.variant_id, 'productName', i.product_name, 'variantName', i.variant_name,
        'unitSymbol', i.unit_symbol, 'quantity', i.quantity, 'unitPrice', i.unit_price, 'lineGross', i.line_gross,
        'lineDiscount', i.line_discount, 'taxRatePct', i.tax_rate_pct, 'lineTax', i.line_tax, 'lineTotal', i.line_total
      ) order by i.line_no)
      from public.quote_items as i where i.quote_id = q.id), '[]'::jsonb)
  )
  from public.quotes as q
  join public.locations as l on l.id = q.location_id
  left join public.parties as p on p.id = q.party_id
  left join public.bills as b on b.quote_id = q.id and b.status = 'final'
  where q.id = p_quote_id;
$$;
revoke execute on function public.get_quote(uuid) from public, anon;
grant execute on function public.get_quote(uuid) to authenticated;
-- Counts and value for the dashboard: waiting for approval, and approved but not yet billed. Expired ones are left out.
create or replace function public.quotes_summary()
returns table (pending_count bigint, pending_value numeric, approved_count bigint, approved_value numeric)
language sql
stable
set search_path = ''
as $$
  select count(*) filter (where public.quote_shown_status(q.status, q.valid_until) = 'pending'),
         coalesce(sum(q.grand_total) filter (where public.quote_shown_status(q.status, q.valid_until) = 'pending'), 0),
         count(*) filter (where public.quote_shown_status(q.status, q.valid_until) = 'approved'),
         coalesce(sum(q.grand_total) filter (where public.quote_shown_status(q.status, q.valid_until) = 'approved'), 0)
    from public.quotes as q;
$$;
revoke execute on function public.quotes_summary() from public, anon;
grant execute on function public.quotes_summary() to authenticated;
-- 11. A bill shows the quotation it came from.
create or replace function public.get_bill(p_bill_id uuid)
returns jsonb
language sql
stable
set search_path = ''
as $$
  select jsonb_build_object(
    'id', b.id,
    'number', b.number,
    'status', b.status,
    'createdAt', b.created_at,
    'voidedAt', b.voided_at,
    'voidReason', b.void_reason,
    'quote', case when q.id is null then null else jsonb_build_object('id', q.id, 'number', q.number) end,
    'location', jsonb_build_object('id', l.id, 'name', l.name, 'address', l.address, 'city', l.city),
    'party', case when p.id is null then null else jsonb_build_object(
      'id', p.id, 'name', p.name, 'phone', p.phone, 'gstin', p.gstin, 'address', p.address, 'city', p.city) end,
    'subtotal', b.subtotal,
    'discountTotal', b.discount_total,
    'taxTotal', b.tax_total,
    'grandTotal', b.grand_total,
    'paidTotal', b.paid_total,
    'balance', b.balance,
    'items', coalesce((
      select jsonb_agg(jsonb_build_object(
        'lineNo', i.line_no, 'variantId', i.variant_id, 'productName', i.product_name, 'variantName', i.variant_name,
        'unitSymbol', i.unit_symbol, 'quantity', i.quantity, 'unitPrice', i.unit_price, 'lineGross', i.line_gross,
        'lineDiscount', i.line_discount, 'taxRatePct', i.tax_rate_pct, 'lineTax', i.line_tax, 'lineTotal', i.line_total
      ) order by i.line_no)
      from public.bill_items as i where i.bill_id = b.id), '[]'::jsonb),
    'payments', coalesce((
      select jsonb_agg(jsonb_build_object('mode', y.mode, 'amount', y.amount, 'reference', y.reference) order by y.created_at, y.id)
      from public.bill_payments as y where y.bill_id = b.id), '[]'::jsonb)
  )
  from public.bills as b
  join public.locations as l on l.id = b.location_id
  left join public.parties as p on p.id = b.party_id
  left join public.quotes as q on q.id = b.quote_id
  where b.id = p_bill_id;
$$;
revoke execute on function public.get_bill(uuid) from public, anon;
grant execute on function public.get_bill(uuid) to authenticated;
