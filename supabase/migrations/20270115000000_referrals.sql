-- Hidden referral fees. See billing_design.md. Depends on 20270108000000_quotes.sql and 20270114000000_returns.sql.
--
-- A contractor who brings a customer can be paid a fee that is added to the item prices and never shown as a fee. It enters the
-- system in one place only: a quotation that has not been approved yet, set by a person who holds referrals.manage. The prices on
-- the quotation, and so on the bill made from it, already include the markup, so every printed page shows only the final price.
-- Billing cannot enter a markup on a bill. When the quotation is billed, the markup adds up to an amount owed to the contractor
-- (referral_ledger), which an accountant pays out. Who sees any of this: referrals.view and referrals.manage, nobody else.

-- 1. Where the hidden figures live.
alter table public.quote_items add column markup_unit numeric(12, 2) not null default 0,
  add constraint quote_items_markup_valid check (markup_unit >= 0 and markup_unit < unit_price);
alter table public.bill_items add column markup_unit numeric(12, 2) not null default 0,
  add constraint bill_items_markup_valid check (markup_unit >= 0 and markup_unit < unit_price);
alter table public.quotes add column referrer_party_id uuid;
alter table public.quotes add foreign key (tenant_id, referrer_party_id) references public.parties (tenant_id, id);

-- Clients could read every column of the quotation tables. The hidden columns are taken out of that grant. (bill_items already
-- lists its readable columns, so its new column is not readable.)
do $$
declare
  v_cols text;
begin
  select string_agg(quote_ident(c.column_name), ', ' order by c.ordinal_position) into v_cols
    from information_schema.columns as c
   where c.table_schema = 'public' and c.table_name = 'quotes' and c.column_name <> 'referrer_party_id';
  execute 'revoke select on public.quotes from authenticated';
  execute format('grant select (%s) on public.quotes to authenticated', v_cols);
  select string_agg(quote_ident(c.column_name), ', ' order by c.ordinal_position) into v_cols
    from information_schema.columns as c
   where c.table_schema = 'public' and c.table_name = 'quote_items' and c.column_name <> 'markup_unit';
  execute 'revoke select on public.quote_items from authenticated';
  execute format('grant select (%s) on public.quote_items to authenticated', v_cols);
end $$;

-- 2. What is owed to each referrer, and what was paid.
create table public.referral_ledger (
  id uuid primary key default gen_random_uuid(),
  tenant_id uuid not null references public.tenants (id) on delete cascade,
  location_id uuid not null,
  bill_id uuid not null,
  quote_id uuid not null,
  beneficiary_party_id uuid not null,
  -- The markup baked into the bill's prices, less the part taken back by returns.
  calculated_amount numeric(14, 2) not null,
  settled_amount numeric(14, 2) not null default 0,
  -- Set when the bill is voided before anything was paid.
  cancelled_at timestamptz,
  created_at timestamptz not null default now(),
  unique (tenant_id, id),
  unique (bill_id),
  foreign key (tenant_id, location_id) references public.locations (tenant_id, id),
  foreign key (tenant_id, bill_id) references public.bills (tenant_id, id),
  foreign key (tenant_id, quote_id) references public.quotes (tenant_id, id),
  foreign key (tenant_id, beneficiary_party_id) references public.parties (tenant_id, id),
  constraint referral_ledger_amounts_valid check (calculated_amount >= 0 and settled_amount >= 0)
);
create index referral_ledger_party_idx on public.referral_ledger (tenant_id, beneficiary_party_id);
create index referral_ledger_location_idx on public.referral_ledger (location_id);
create table public.referral_payouts (
  id uuid primary key default gen_random_uuid(),
  tenant_id uuid not null references public.tenants (id) on delete cascade,
  party_id uuid not null,
  request_id uuid not null,
  mode text not null,
  amount numeric(14, 2) not null,
  reference text,
  note text,
  created_at timestamptz not null default clock_timestamp(),
  created_by uuid,
  unique (tenant_id, id),
  unique (tenant_id, request_id),
  foreign key (tenant_id, party_id) references public.parties (tenant_id, id),
  constraint referral_payouts_mode_known check (mode in ('cash', 'card', 'upi', 'bank')),
  constraint referral_payouts_amount_positive check (amount > 0),
  constraint referral_payouts_reference_length check (reference is null or char_length(reference) <= 60),
  constraint referral_payouts_note_length check (note is null or char_length(note) <= 300)
);
create index referral_payouts_party_idx on public.referral_payouts (tenant_id, party_id, created_at desc);
create table public.referral_payout_allocations (
  id uuid primary key default gen_random_uuid(),
  tenant_id uuid not null references public.tenants (id) on delete cascade,
  payout_id uuid not null,
  ledger_id uuid not null,
  amount numeric(14, 2) not null,
  foreign key (tenant_id, payout_id) references public.referral_payouts (tenant_id, id) on delete cascade,
  foreign key (tenant_id, ledger_id) references public.referral_ledger (tenant_id, id),
  constraint referral_payout_allocations_amount_positive check (amount > 0)
);
create index referral_payout_allocations_payout_idx on public.referral_payout_allocations (payout_id);

-- 3. Row level security: reads only, for people who hold referrals.view or referrals.manage. Writes go through the functions.
do $$
declare
  v_table text;
begin
  foreach v_table in array array['referral_ledger', 'referral_payouts', 'referral_payout_allocations'] loop
    execute format('alter table public.%I enable row level security', v_table);
    execute format('revoke all on public.%I from anon, authenticated', v_table);
    execute format($p$
      create policy %I on public.%I as restrictive for all to anon, authenticated
        using (tenant_id = (select public.current_tenant_id()))
        with check (tenant_id = (select public.current_tenant_id()))$p$, v_table || '_tenant_guard', v_table);
  end loop;
end $$;
create policy referral_ledger_read on public.referral_ledger for select to authenticated
  using (public.has_location_access(location_id)
         and ((select public.has_permission('referrals.view')) or (select public.has_permission('referrals.manage'))));
create policy referral_payouts_read on public.referral_payouts for select to authenticated
  using ((select public.has_permission('referrals.view')) or (select public.has_permission('referrals.manage')));
create policy referral_payout_allocations_read on public.referral_payout_allocations for select to authenticated
  using ((select public.has_permission('referrals.view')) or (select public.has_permission('referrals.manage')));
grant select on public.referral_ledger, public.referral_payouts, public.referral_payout_allocations to authenticated;

-- 4. Set the referrer and the hidden markup of a quotation that is waiting for approval. p_markups lists the markup added to
--    each unit price: [{ "line_no": 1, "markup_per_unit": 20 }]. Lines not listed get none, so an empty list clears everything.
--    Prices, tax and totals of the quotation are worked out again. A markup is at most the price it is added to.
create or replace function public.set_quote_referral(p_quote_id uuid, p_referrer_party_id uuid, p_markups jsonb default '[]'::jsonb)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_tenant uuid := public.current_tenant_id();
  v_quote public.quotes;
  v_any boolean;
  v_subtotal numeric := 0;
  v_discount_total numeric := 0;
  v_tax_total numeric := 0;
  v_grand numeric := 0;
  v_markup numeric;
  v_price numeric;
  v_gross numeric;
  v_tax numeric;
  r record;
begin
  if v_tenant is null or not public.has_permission('referrals.manage') then
    raise exception 'You are not allowed to set referral fees.';
  end if;
  if p_markups is null or jsonb_typeof(p_markups) <> 'array' then
    raise exception 'The markups must be a list.';
  end if;
  select * into v_quote from public.quotes as q where q.id = p_quote_id and q.tenant_id = v_tenant for update;
  if not found or not public.has_location_access(v_quote.location_id) then
    raise exception 'That quotation no longer exists.';
  end if;
  if v_quote.status <> 'pending' or public.quote_shown_status(v_quote.status, v_quote.valid_until) = 'expired' then
    raise exception 'A referral fee can only be set on a quotation that is waiting for approval.';
  end if;
  if (select count(distinct e.value ->> 'line_no') from jsonb_array_elements(p_markups) as e(value)) <> jsonb_array_length(p_markups) then
    raise exception 'Each item can have one markup.';
  end if;
  if exists (
    select 1 from jsonb_array_elements(p_markups) as e(value)
     where not exists (select 1 from public.quote_items as i where i.quote_id = p_quote_id and i.line_no = (e.value ->> 'line_no')::int)
  ) then
    raise exception 'A markup was given for an item that is not on this quotation.';
  end if;
  select exists (select 1 from jsonb_array_elements(p_markups) as e(value) where coalesce((e.value ->> 'markup_per_unit')::numeric, 0) > 0) into v_any;
  if p_referrer_party_id is null and v_any then
    raise exception 'Choose who is owed the referral fee.';
  end if;
  if p_referrer_party_id is not null and not exists (
    select 1 from public.parties as p where p.id = p_referrer_party_id and p.tenant_id = v_tenant and p.is_contractor and p.is_active
  ) then
    raise exception 'Choose an active contractor.';
  end if;
  for r in select * from public.quote_items as i where i.quote_id = p_quote_id order by i.line_no for update loop
    select round(coalesce(max((e.value ->> 'markup_per_unit')::numeric), 0), 2) into v_markup
      from jsonb_array_elements(p_markups) as e(value) where (e.value ->> 'line_no')::int = r.line_no;
    v_price := r.unit_price - r.markup_unit;
    if v_markup < 0 or v_markup > v_price then
      raise exception 'The markup on % cannot be negative or more than its price (%).', r.product_name, to_char(v_price, 'FM999999990.00');
    end if;
    v_price := v_price + v_markup;
    v_gross := round(r.quantity * v_price, 2);
    v_tax := round((v_gross - r.line_discount) * r.tax_rate_pct / 100, 2);
    update public.quote_items as i
       set unit_price = v_price, markup_unit = v_markup, line_gross = v_gross, line_tax = v_tax, line_total = v_gross - r.line_discount + v_tax
     where i.id = r.id;
    v_subtotal := v_subtotal + v_gross;
    v_discount_total := v_discount_total + r.line_discount;
    v_tax_total := v_tax_total + v_tax;
    v_grand := v_grand + (v_gross - r.line_discount + v_tax);
  end loop;
  update public.quotes as q
     set referrer_party_id = p_referrer_party_id, subtotal = v_subtotal, discount_total = v_discount_total,
         tax_total = v_tax_total, grand_total = v_grand
   where q.id = p_quote_id;
end;
$$;
revoke execute on function public.set_quote_referral(uuid, uuid, jsonb) from public, anon;
grant execute on function public.set_quote_referral(uuid, uuid, jsonb) to authenticated;

-- 5. The hidden side of a quotation, for the people who may see it. get_quote runs with the caller's rights, which do not reach
--    the hidden columns, so this runs as the owner and checks the workspace, the permission and the location itself.
create or replace function public.quote_referral(p_quote_id uuid)
returns jsonb
language sql
stable
security definer
set search_path = ''
as $$
  select jsonb_build_object(
    'referrer', case when p.id is null then null else jsonb_build_object('id', p.id, 'name', p.name, 'phone', p.phone) end,
    'markupTotal', coalesce((select sum(round(i.markup_unit * i.quantity, 2)) from public.quote_items as i where i.quote_id = q.id), 0),
    'lines', coalesce((
      select jsonb_agg(jsonb_build_object('lineNo', i.line_no, 'quantity', i.quantity, 'baseUnitPrice', i.unit_price - i.markup_unit,
                                          'markupUnit', i.markup_unit) order by i.line_no)
        from public.quote_items as i where i.quote_id = q.id), '[]'::jsonb))
    from public.quotes as q
    left join public.parties as p on p.id = q.referrer_party_id
   where q.id = p_quote_id and q.tenant_id = public.current_tenant_id() and public.has_location_access(q.location_id)
     and (public.has_permission('referrals.view') or public.has_permission('referrals.manage'));
$$;
revoke execute on function public.quote_referral(uuid) from public, anon;
grant execute on function public.quote_referral(uuid) to authenticated;
-- The quotation reads its hidden side through quote_referral, which is null for everyone but referral people.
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
    'workspace', public.workspace_header(),
    'referral', public.quote_referral(q.id),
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

-- 6. Billing a quotation carries its markup onto the bill and creates what is owed to the referrer.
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
  v_fee numeric;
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
  -- The hidden markup of the quotation moves onto the bill's lines, and what it adds up to is owed to the referrer.
  update public.bill_items as bi set markup_unit = qi.markup_unit
    from public.quote_items as qi
   where bi.bill_id = v_bill and qi.quote_id = p_quote_id and qi.variant_id = bi.variant_id and qi.markup_unit > 0;
  select coalesce(sum(bi.markup_unit * bi.quantity), 0) into v_fee from public.bill_items as bi where bi.bill_id = v_bill;
  if v_fee > 0 and v_quote.referrer_party_id is not null then
    insert into public.referral_ledger (tenant_id, location_id, bill_id, quote_id, beneficiary_party_id, calculated_amount)
    values (v_tenant, v_quote.location_id, v_bill, p_quote_id, v_quote.referrer_party_id, round(v_fee, 2));
  end if;
  update public.quotes as q set status = 'billed', billed_at = now() where q.id = p_quote_id;
  return v_bill;
end;
$$;
revoke execute on function public.bill_from_quote(uuid, uuid, jsonb) from public, anon;
grant execute on function public.bill_from_quote(uuid, uuid, jsonb) to authenticated;

-- 7. A bill with a paid referral fee cannot be voided, and a void bill's unpaid fee is cancelled.
create or replace function public.void_bill(p_bill_id uuid, p_reason text)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_tenant uuid := public.current_tenant_id();
  v_bill public.bills;
  v_reason text := btrim(coalesce(p_reason, ''));
  r record;
  v_after numeric;
begin
  if v_tenant is null or not public.has_permission('bills.void') then
    raise exception 'You are not allowed to void bills.';
  end if;
  if char_length(v_reason) not between 1 and 300 then
    raise exception 'Give a reason of 1 to 300 characters.';
  end if;
  select * into v_bill from public.bills as b where b.id = p_bill_id and b.tenant_id = v_tenant for update;
  if not found or not public.has_location_access(v_bill.location_id) then
    raise exception 'That bill no longer exists.';
  end if;
  if v_bill.status = 'voided' then
    raise exception 'That bill is already void.';
  end if;
  if exists (
    select 1 from public.collection_allocations as a
      join public.party_collections as c on c.id = a.collection_id
     where a.bill_id = p_bill_id and c.status = 'final'
  ) then
    raise exception 'Money was collected against this bill. Void those collections first.';
  end if;
  if exists (select 1 from public.referral_ledger as f where f.bill_id = p_bill_id and f.cancelled_at is null and f.settled_amount > 0) then
    raise exception 'A referral fee on this bill was already paid, so it cannot be voided.';
  end if;
  if exists (select 1 from public.credit_notes as n where n.bill_id = p_bill_id) then
    raise exception 'Items were returned against this bill, so it cannot be voided.';
  end if;
  for r in select i.variant_id, i.quantity from public.bill_items as i where i.bill_id = p_bill_id order by i.variant_id loop
    insert into public.stock_levels (tenant_id, variant_id, location_id, quantity, updated_by)
    values (v_tenant, r.variant_id, v_bill.location_id, r.quantity, auth.uid())
    on conflict (variant_id, location_id)
      do update set quantity = public.stock_levels.quantity + excluded.quantity, updated_at = now(), updated_by = auth.uid()
    returning quantity into v_after;
    insert into public.stock_movements (tenant_id, variant_id, location_id, change, quantity_after, reason, note, created_by, bill_id)
    values (v_tenant, r.variant_id, v_bill.location_id, r.quantity, v_after, 'sale_void',
            left('Void of ' || v_bill.number, 300), auth.uid(), p_bill_id);
  end loop;
  update public.referral_ledger as f set cancelled_at = now() where f.bill_id = p_bill_id and f.cancelled_at is null;
  update public.bills as b
     set status = 'voided', voided_at = now(), voided_by = auth.uid(), void_reason = v_reason
   where b.id = p_bill_id;
end;
$$;
revoke execute on function public.void_bill(uuid, text) from public, anon;
grant execute on function public.void_bill(uuid, text) to authenticated;

-- 8. A return takes back the markup of the returned items from what is owed.
create or replace function public.create_credit_note(
  p_request_id uuid,
  p_bill_id uuid,
  p_lines jsonb,
  p_reason text,
  p_refund_mode text default 'cash'
)
returns uuid
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_tenant uuid := public.current_tenant_id();
  v_existing uuid;
  v_party uuid;
  v_bill public.bills;
  v_reason text := btrim(coalesce(p_reason, ''));
  v_item public.bill_items;
  v_returned numeric;
  v_prev_net numeric;
  v_prev_tax numeric;
  v_net numeric;
  v_tax numeric;
  v_calc jsonb := '[]'::jsonb;
  v_subtotal numeric := 0;
  v_tax_total numeric := 0;
  v_total numeric;
  v_applied numeric;
  v_refund numeric;
  v_any_restock boolean := false;
  v_markup numeric := 0;
  v_tz text;
  v_fy_start smallint;
  v_fy text;
  v_number text;
  v_note uuid;
  v_after numeric;
  v_no int := 0;
  r record;
begin
  if v_tenant is null or not public.has_permission('bills.void') then
    raise exception 'You are not allowed to take returns.';
  end if;
  if p_request_id is null then
    raise exception 'The return has no request id.';
  end if;
  select n.id into v_existing from public.credit_notes as n where n.tenant_id = v_tenant and n.request_id = p_request_id;
  if v_existing is not null then
    return v_existing;
  end if;
  if char_length(v_reason) not between 1 and 300 then
    raise exception 'Give a reason of 1 to 300 characters.';
  end if;
  if p_lines is null or jsonb_typeof(p_lines) <> 'array' or jsonb_array_length(p_lines) = 0 then
    raise exception 'Choose at least one item to return.';
  end if;
  if jsonb_array_length(p_lines) > 200 then
    raise exception 'A return can have 200 items at most.';
  end if;
  if (select count(distinct e.value ->> 'line_no') from jsonb_array_elements(p_lines) as e(value)) <> jsonb_array_length(p_lines) then
    raise exception 'Each item can be on a return once.';
  end if;
  -- Lock the customer first, then the bill, the same order a collection takes.
  select b.party_id into v_party from public.bills as b where b.id = p_bill_id and b.tenant_id = v_tenant;
  if not found then
    raise exception 'That bill no longer exists.';
  end if;
  if v_party is not null then
    perform 1 from public.parties as p where p.id = v_party for update;
  end if;
  select * into v_bill from public.bills as b where b.id = p_bill_id and b.tenant_id = v_tenant for update;
  if not public.has_location_access(v_bill.location_id) then
    raise exception 'That bill no longer exists.';
  end if;
  if v_bill.status <> 'final' then
    raise exception 'A void bill cannot take returns.';
  end if;
  -- Pass 1: check every line and work out what it is worth.
  for r in
    select (e.value ->> 'line_no')::int as line_no, round((e.value ->> 'quantity')::numeric, 3) as quantity,
           coalesce((e.value ->> 'restock')::boolean, true) as restock
      from jsonb_array_elements(p_lines) as e(value)
     order by 1
  loop
    if r.quantity is null or r.quantity <= 0 then
      raise exception 'Enter a quantity above zero for every item you return.';
    end if;
    select * into v_item from public.bill_items as i where i.bill_id = p_bill_id and i.line_no = r.line_no;
    if not found then
      raise exception 'Line % is not on this bill.', r.line_no;
    end if;
    select coalesce(sum(ci.quantity), 0), coalesce(sum(ci.line_net), 0), coalesce(sum(ci.line_tax), 0)
      into v_returned, v_prev_net, v_prev_tax
      from public.credit_note_items as ci where ci.bill_item_id = v_item.id;
    if r.quantity > v_item.quantity - v_returned then
      raise exception 'Only % of % % can still be returned.',
        trim_scale(v_item.quantity - v_returned)::text, v_item.product_name || coalesce(' ' || nullif(v_item.variant_name, ''), ''), v_item.unit_symbol;
    end if;
    if r.quantity = v_item.quantity - v_returned then
      v_net := (v_item.line_gross - v_item.line_discount) - v_prev_net;
      v_tax := v_item.line_tax - v_prev_tax;
    else
      v_net := round((v_item.line_gross - v_item.line_discount) * r.quantity / v_item.quantity, 2);
      v_tax := round(v_item.line_tax * r.quantity / v_item.quantity, 2);
    end if;
    v_subtotal := v_subtotal + v_net;
    v_tax_total := v_tax_total + v_tax;
    v_any_restock := v_any_restock or r.restock;
    v_markup := v_markup + round(v_item.markup_unit * r.quantity, 2);
    v_calc := v_calc || jsonb_build_object(
      'bill_item_id', v_item.id, 'variant_id', v_item.variant_id, 'product_name', v_item.product_name, 'variant_name', v_item.variant_name,
      'unit_symbol', v_item.unit_symbol, 'quantity', r.quantity, 'tax_rate_pct', v_item.tax_rate_pct, 'net', v_net, 'tax', v_tax,
      'restock', r.restock);
  end loop;
  v_total := v_subtotal + v_tax_total;
  if v_total <= 0 then
    raise exception 'These items are worth nothing, so there is nothing to return.';
  end if;
  v_applied := least(v_total, v_bill.balance);
  v_refund := v_total - v_applied;
  if v_refund > 0 and (p_refund_mode is null or p_refund_mode not in ('cash', 'card', 'upi', 'bank')) then
    raise exception 'Choose how the refund was paid.';
  end if;
  if v_any_restock and not exists (select 1 from public.locations as l where l.id = v_bill.location_id and l.is_active) then
    raise exception 'That location is inactive. Make it active again, or return the items without putting them back in stock.';
  end if;
  -- Number and header.
  select t.timezone, t.fy_start_month into v_tz, v_fy_start from public.tenants as t where t.id = v_tenant;
  v_fy := public.financial_year_label((now() at time zone v_tz)::date, v_fy_start);
  v_number := public.take_document_number(v_tenant, v_bill.location_id, v_fy, 'credit_note');
  insert into public.credit_notes (tenant_id, location_id, number, bill_id, party_id, request_id, reason, subtotal, tax_total, grand_total,
                                   applied_amount, refund_amount, refund_mode, created_by)
  values (v_tenant, v_bill.location_id, v_number, p_bill_id, v_bill.party_id, p_request_id, v_reason, v_subtotal, v_tax_total, v_total,
          v_applied, v_refund, case when v_refund > 0 then p_refund_mode end, auth.uid())
  returning id into v_note;
  -- Pass 2: record the lines and put the items back on the shelf, in a fixed order so two returns cannot deadlock.
  for r in
    select e.value as line from jsonb_array_elements(v_calc) as e(value) order by (e.value ->> 'variant_id')
  loop
    v_no := v_no + 1;
    insert into public.credit_note_items (tenant_id, credit_note_id, bill_item_id, line_no, variant_id, product_name, variant_name, unit_symbol,
                                          quantity, tax_rate_pct, line_net, line_tax, line_total, restock)
    values (v_tenant, v_note, (r.line ->> 'bill_item_id')::uuid, v_no, (r.line ->> 'variant_id')::uuid, r.line ->> 'product_name',
            r.line ->> 'variant_name', r.line ->> 'unit_symbol', (r.line ->> 'quantity')::numeric, (r.line ->> 'tax_rate_pct')::numeric,
            (r.line ->> 'net')::numeric, (r.line ->> 'tax')::numeric, (r.line ->> 'net')::numeric + (r.line ->> 'tax')::numeric,
            (r.line ->> 'restock')::boolean);
    if (r.line ->> 'restock')::boolean then
      insert into public.stock_levels (tenant_id, variant_id, location_id, quantity, updated_by)
      values (v_tenant, (r.line ->> 'variant_id')::uuid, v_bill.location_id, (r.line ->> 'quantity')::numeric, auth.uid())
      on conflict (variant_id, location_id)
        do update set quantity = public.stock_levels.quantity + excluded.quantity, updated_at = now(), updated_by = auth.uid()
      returning quantity into v_after;
      insert into public.stock_movements (tenant_id, variant_id, location_id, change, quantity_after, reason, note, created_by, bill_id, credit_note_id)
      values (v_tenant, (r.line ->> 'variant_id')::uuid, v_bill.location_id, (r.line ->> 'quantity')::numeric, v_after, 'sale_return',
              left('Return ' || v_number || ' of ' || v_bill.number, 300), auth.uid(), p_bill_id, v_note);
    end if;
  end loop;
  -- The referral fee that was baked into the price of the returned items is no longer owed.
  if v_markup > 0 then
    update public.referral_ledger as f set calculated_amount = greatest(0, f.calculated_amount - v_markup)
     where f.bill_id = p_bill_id and f.cancelled_at is null;
  end if;
  update public.bills as b
     set returned_total = b.returned_total + v_total, refunded_total = b.refunded_total + v_refund, balance = b.balance - v_applied
   where b.id = p_bill_id;
  return v_note;
exception
  when unique_violation then
    select n.id into v_existing from public.credit_notes as n where n.tenant_id = v_tenant and n.request_id = p_request_id;
    if v_existing is not null then
      return v_existing;
    end if;
    raise;
end;
$$;
revoke execute on function public.create_credit_note(uuid, uuid, jsonb, text, text) from public, anon;
grant execute on function public.create_credit_note(uuid, uuid, jsonb, text, text) to authenticated;

-- 9. Paying a referrer. The amount goes to the oldest bills first, and cannot be more than what is owed.
create or replace function public.pay_referral(
  p_request_id uuid,
  p_party_id uuid,
  p_mode text,
  p_amount numeric,
  p_reference text default '',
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
  v_amount numeric := round(coalesce(p_amount, 0), 2);
  v_reference text := nullif(btrim(coalesce(p_reference, '')), '');
  v_note text := nullif(btrim(coalesce(p_note, '')), '');
  v_owed numeric;
  v_left numeric;
  v_take numeric;
  v_payout uuid;
  r record;
begin
  if v_tenant is null or not public.has_permission('referrals.manage') then
    raise exception 'You are not allowed to pay referral fees.';
  end if;
  if p_request_id is null then
    raise exception 'The payment has no request id.';
  end if;
  select o.id into v_existing from public.referral_payouts as o where o.tenant_id = v_tenant and o.request_id = p_request_id;
  if v_existing is not null then
    return v_existing;
  end if;
  if p_mode is null or p_mode not in ('cash', 'card', 'upi', 'bank') then
    raise exception 'Choose how the money was paid.';
  end if;
  if v_amount <= 0 or v_amount > 1000000000 then
    raise exception 'Enter an amount above zero.';
  end if;
  if char_length(coalesce(v_reference, '')) > 60 then
    raise exception 'A reference can have 60 characters at most.';
  end if;
  if char_length(coalesce(v_note, '')) > 300 then
    raise exception 'A note can have 300 characters at most.';
  end if;
  -- One payment at a time per person, so two people cannot pay the same fee.
  perform 1 from public.parties as p where p.id = p_party_id and p.tenant_id = v_tenant for update;
  if not found then
    raise exception 'That contractor no longer exists.';
  end if;
  select coalesce(sum(f.calculated_amount - f.settled_amount), 0) into v_owed
    from public.referral_ledger as f
   where f.tenant_id = v_tenant and f.beneficiary_party_id = p_party_id and f.cancelled_at is null
     and f.calculated_amount > f.settled_amount and public.has_location_access(f.location_id);
  if v_owed <= 0 then
    raise exception 'Nothing is owed to this contractor.';
  end if;
  if v_amount > v_owed then
    raise exception 'The amount is more than is owed (%).', to_char(v_owed, 'FM999999999990.00');
  end if;
  insert into public.referral_payouts (tenant_id, party_id, request_id, mode, amount, reference, note, created_by)
  values (v_tenant, p_party_id, p_request_id, p_mode, v_amount, v_reference, v_note, auth.uid())
  returning id into v_payout;
  v_left := v_amount;
  for r in
    select f.id, f.calculated_amount - f.settled_amount as remaining
      from public.referral_ledger as f
     where f.tenant_id = v_tenant and f.beneficiary_party_id = p_party_id and f.cancelled_at is null
       and f.calculated_amount > f.settled_amount and public.has_location_access(f.location_id)
     order by f.created_at, f.id
       for update of f
  loop
    exit when v_left <= 0;
    v_take := least(v_left, r.remaining);
    insert into public.referral_payout_allocations (tenant_id, payout_id, ledger_id, amount) values (v_tenant, v_payout, r.id, v_take);
    update public.referral_ledger as f set settled_amount = f.settled_amount + v_take where f.id = r.id;
    v_left := v_left - v_take;
  end loop;
  return v_payout;
exception
  when unique_violation then
    select o.id into v_existing from public.referral_payouts as o where o.tenant_id = v_tenant and o.request_id = p_request_id;
    if v_existing is not null then
      return v_existing;
    end if;
    raise;
end;
$$;
revoke execute on function public.pay_referral(uuid, uuid, text, numeric, text, text) from public, anon;
grant execute on function public.pay_referral(uuid, uuid, text, numeric, text, text) to authenticated;

-- 10. Reading. They run with the caller's rights, so they cover the locations the caller may use, for referral people only.
create or replace function public.list_referral_parties(p_search text default '', p_limit int default 25, p_offset int default 0)
returns table (
  party_id uuid,
  name text,
  phone text,
  city text,
  owed numeric,
  paid numeric,
  open_bills bigint,
  total_count bigint,
  total_owed numeric
)
language sql
stable
set search_path = ''
as $$
  with per as (
    select p.id, p.name, p.phone, p.city,
           coalesce(sum(greatest(f.calculated_amount - f.settled_amount, 0)), 0) as owed,
           coalesce(sum(f.settled_amount), 0) as paid,
           count(*) filter (where f.calculated_amount > f.settled_amount) as open_bills
      from public.referral_ledger as f
      join public.parties as p on p.id = f.beneficiary_party_id
     where f.cancelled_at is null
       and (btrim(coalesce(p_search, '')) = ''
            or p.name ilike '%' || btrim(p_search) || '%'
            or p.phone ilike '%' || btrim(p_search) || '%'
            or p.city ilike '%' || btrim(p_search) || '%')
     group by p.id
  )
  select per.id, per.name, per.phone, per.city, per.owed, per.paid, per.open_bills, count(*) over (), sum(per.owed) over ()
    from per
   order by per.owed desc, lower(per.name), per.id
   limit greatest(1, least(coalesce(p_limit, 25), 200))
  offset greatest(0, coalesce(p_offset, 0));
$$;
revoke execute on function public.list_referral_parties(text, int, int) from public, anon;
grant execute on function public.list_referral_parties(text, int, int) to authenticated;
create or replace function public.get_party_referrals(p_party_id uuid)
returns jsonb
language sql
stable
set search_path = ''
as $$
  select jsonb_build_object(
    'party', jsonb_build_object('id', p.id, 'name', p.name, 'phone', p.phone, 'city', p.city),
    'owed', coalesce((select sum(greatest(f.calculated_amount - f.settled_amount, 0)) from public.referral_ledger as f
                       where f.beneficiary_party_id = p.id and f.cancelled_at is null), 0),
    'paid', coalesce((select sum(f.settled_amount) from public.referral_ledger as f
                       where f.beneficiary_party_id = p.id and f.cancelled_at is null), 0),
    'overpaid', coalesce((select sum(greatest(f.settled_amount - f.calculated_amount, 0)) from public.referral_ledger as f
                           where f.beneficiary_party_id = p.id and f.cancelled_at is null), 0),
    'fees', coalesce((
      select jsonb_agg(jsonb_build_object(
        'id', f.id, 'billId', b.id, 'billNumber', b.number, 'billedAt', b.created_at, 'location', l.name, 'amount', f.calculated_amount,
        'paid', f.settled_amount, 'cancelled', f.cancelled_at is not null,
        'status', case when f.cancelled_at is not null then 'cancelled'
                       when f.settled_amount = 0 then 'owed'
                       when f.settled_amount >= f.calculated_amount then 'paid' else 'part paid' end) order by f.created_at desc, f.id)
        from public.referral_ledger as f
        join public.bills as b on b.id = f.bill_id
        join public.locations as l on l.id = f.location_id
       where f.beneficiary_party_id = p.id), '[]'::jsonb),
    'payouts', coalesce((
      select jsonb_agg(jsonb_build_object(
        'id', o.id, 'at', o.created_at, 'mode', o.mode, 'amount', o.amount, 'reference', o.reference, 'note', o.note,
        'paidBy', public.person_name(o.created_by)) order by o.created_at desc, o.id)
        from public.referral_payouts as o where o.party_id = p.id), '[]'::jsonb)
  )
  from public.parties as p
  where p.id = p_party_id
    and (public.has_permission('referrals.view') or public.has_permission('referrals.manage'));
$$;
revoke execute on function public.get_party_referrals(uuid) from public, anon;
grant execute on function public.get_party_referrals(uuid) to authenticated;
create or replace function public.referrals_summary()
returns table (owed numeric, parties bigint, open_bills bigint)
language sql
stable
set search_path = ''
as $$
  select coalesce(sum(greatest(f.calculated_amount - f.settled_amount, 0)), 0),
         count(distinct f.beneficiary_party_id) filter (where f.calculated_amount > f.settled_amount),
         count(*) filter (where f.calculated_amount > f.settled_amount)
    from public.referral_ledger as f
   where f.cancelled_at is null;
$$;
revoke execute on function public.referrals_summary() from public, anon;
grant execute on function public.referrals_summary() to authenticated;
