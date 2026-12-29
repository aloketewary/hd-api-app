-- Returns and credit notes. See billing_design.md. Depends on 20270104000000_bills.sql and 20270109000000_khata.sql.
--
-- A return takes sold items back against one bill. It is made only by create_credit_note and cannot be undone: a mistake is
-- fixed by selling again. People who may void bills (bills.void) may take returns, since both take goods and money back.
-- The value of a return first cancels what the customer still owes on that bill. Anything left is refunded.
-- A bill that has a return cannot be voided.

-- 1. A bill remembers what was returned and what was refunded. The balance rule gains both terms:
--    paid + still owed + returned - refunded = bill total. Every existing bill has 0 for both, so nothing changes for them.
alter table public.bills
  add column returned_total numeric(14, 2) not null default 0,
  add column refunded_total numeric(14, 2) not null default 0,
  add constraint bills_returns_valid check (returned_total >= 0 and refunded_total >= 0 and refunded_total <= returned_total),
  add constraint bills_returned_within_total check (returned_total <= grand_total);
alter table public.bills drop constraint bills_balance_adds_up;
alter table public.bills add constraint bills_balance_adds_up
  check (paid_total + balance + returned_total - refunded_total = grand_total);

-- 2. Credit notes get their own number series.
alter table public.invoice_series drop constraint invoice_series_doc_type_known;
alter table public.invoice_series add constraint invoice_series_doc_type_known check (doc_type in ('invoice', 'quote', 'credit_note'));

-- 3. Tables.
create table public.credit_notes (
  id uuid primary key default gen_random_uuid(),
  tenant_id uuid not null references public.tenants (id) on delete cascade,
  location_id uuid not null,
  number text not null,
  bill_id uuid not null,
  party_id uuid,
  request_id uuid not null,
  reason text not null,
  -- Before tax, then tax, then the total handed back in value.
  subtotal numeric(14, 2) not null,
  tax_total numeric(14, 2) not null,
  grand_total numeric(14, 2) not null,
  -- The part that cancelled what the customer owed on the bill, and the part paid back.
  applied_amount numeric(14, 2) not null,
  refund_amount numeric(14, 2) not null,
  refund_mode text,
  created_at timestamptz not null default now(),
  created_by uuid,
  unique (tenant_id, id),
  unique (tenant_id, number),
  unique (tenant_id, request_id),
  foreign key (tenant_id, location_id) references public.locations (tenant_id, id),
  foreign key (tenant_id, bill_id) references public.bills (tenant_id, id),
  foreign key (tenant_id, party_id) references public.parties (tenant_id, id),
  constraint credit_notes_amounts_valid check (
    subtotal >= 0 and tax_total >= 0 and grand_total > 0 and applied_amount >= 0 and refund_amount >= 0
    and grand_total = subtotal + tax_total and grand_total = applied_amount + refund_amount
  ),
  constraint credit_notes_refund_mode check (
    (refund_amount = 0 and refund_mode is null) or (refund_amount > 0 and refund_mode in ('cash', 'card', 'upi', 'bank'))
  ),
  constraint credit_notes_reason_length check (char_length(btrim(reason)) between 1 and 300)
);
create index credit_notes_tenant_created_idx on public.credit_notes (tenant_id, created_at desc);
create index credit_notes_bill_idx on public.credit_notes (bill_id);
create index credit_notes_location_idx on public.credit_notes (location_id);
create index credit_notes_party_idx on public.credit_notes (party_id) where party_id is not null;
create table public.credit_note_items (
  id uuid primary key default gen_random_uuid(),
  tenant_id uuid not null references public.tenants (id) on delete cascade,
  credit_note_id uuid not null references public.credit_notes (id) on delete cascade,
  bill_item_id uuid not null references public.bill_items (id),
  line_no int not null,
  variant_id uuid not null,
  -- Names as they were on the bill.
  product_name text not null,
  variant_name text not null default '',
  unit_symbol text not null,
  quantity numeric(14, 3) not null,
  tax_rate_pct numeric(5, 2) not null default 0,
  line_net numeric(14, 2) not null,
  line_tax numeric(14, 2) not null,
  line_total numeric(14, 2) not null,
  -- Whether the items went back on the shelf. Off for goods that cannot be sold again.
  restock boolean not null default true,
  unique (credit_note_id, line_no),
  unique (credit_note_id, bill_item_id),
  foreign key (tenant_id, variant_id) references public.product_variants (tenant_id, id),
  constraint credit_note_items_quantity_positive check (quantity > 0),
  constraint credit_note_items_amounts_valid check (line_net >= 0 and line_tax >= 0 and line_total = line_net + line_tax)
);
create index credit_note_items_tenant_idx on public.credit_note_items (tenant_id);
create index credit_note_items_bill_item_idx on public.credit_note_items (bill_item_id);
create index credit_note_items_variant_idx on public.credit_note_items (variant_id);

alter table public.stock_movements add column credit_note_id uuid references public.credit_notes (id);
create index stock_movements_credit_note_idx on public.stock_movements (credit_note_id) where credit_note_id is not null;
alter table public.stock_movements drop constraint stock_movements_reason_known;
alter table public.stock_movements add constraint stock_movements_reason_known
  check (reason in ('opening', 'count', 'transfer_in', 'transfer_out', 'sale', 'sale_void', 'sale_return', 'purchase'));

-- Reads only, limited to the locations a person may use. Writes go through create_credit_note.
do $$
declare
  v_table text;
begin
  foreach v_table in array array['credit_notes', 'credit_note_items'] loop
    execute format('alter table public.%I enable row level security', v_table);
    execute format('revoke all on public.%I from anon, authenticated', v_table);
    execute format($p$
      create policy %I on public.%I as restrictive for all to anon, authenticated
        using (tenant_id = (select public.current_tenant_id()))
        with check (tenant_id = (select public.current_tenant_id()))$p$, v_table || '_tenant_guard', v_table);
  end loop;
end $$;
create policy credit_notes_read on public.credit_notes for select to authenticated
  using (public.has_location_access(location_id)
         and ((select public.has_permission('bills.view')) or (select public.has_permission('bills.create'))
              or (select public.has_permission('bills.void'))));
create policy credit_note_items_read on public.credit_note_items for select to authenticated
  using (exists (select 1 from public.credit_notes as n where n.id = credit_note_id));
grant select on public.credit_notes, public.credit_note_items to authenticated;

-- 4. Numbers: credit notes have their own series, prefixed C.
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
    select l.bill_prefix into v_prefix from public.locations as l where l.id = p_location and l.tenant_id = p_tenant;
    if v_prefix is null then
      select coalesce(nullif(upper(string_agg(left(w, 1), '')), ''), 'INV')
        into v_base
        from regexp_split_to_table((select l.name from public.locations as l where l.id = p_location), '[^A-Za-z0-9]+') as w
       where w <> '';
      v_base := left(v_base, 4);
      v_prefix := v_base;
      while exists (
        select 1 from public.invoice_series as s
         where s.tenant_id = p_tenant and s.financial_year = p_fy and s.doc_type = p_doc_type and s.prefix = v_prefix
      ) or exists (
        select 1 from public.locations as l where l.tenant_id = p_tenant and l.bill_prefix = v_prefix and l.id <> p_location
      ) loop
        v_try := v_try + 1;
        v_prefix := v_base || v_try::text;
      end loop;
      update public.locations as l set bill_prefix = v_prefix where l.id = p_location and l.tenant_id = p_tenant;
    end if;
    insert into public.invoice_series (tenant_id, location_id, financial_year, doc_type, prefix)
    values (p_tenant, p_location, p_fy, p_doc_type, v_prefix)
    on conflict do nothing;
  end if;
  update public.invoice_series as s
     set next_number = s.next_number + 1
   where s.tenant_id = p_tenant and s.location_id = p_location and s.financial_year = p_fy and s.doc_type = p_doc_type
  returning s.prefix, s.next_number - 1 into v_prefix, v_n;
  return (case p_doc_type when 'quote' then 'Q' when 'credit_note' then 'C' else '' end) || v_prefix || '/' || p_fy || '/' || lpad(v_n::text, 5, '0');
end;
$$;
revoke execute on function public.take_document_number(uuid, uuid, text, text) from public, anon, authenticated;

-- 5. Make a return. p_lines is [{ "line_no": 1, "quantity": 2, "restock": true }]. The price of each item is the price on
--    the bill, after its discount, with its tax, in proportion. The last part of a line takes what is left, so the lines of
--    all returns on a bill never add up to more than the bill.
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

-- 6. A bill that has a return cannot be voided.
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
  update public.bills as b
     set status = 'voided', voided_at = now(), voided_by = auth.uid(), void_reason = v_reason
   where b.id = p_bill_id;
end;
$$;
revoke execute on function public.void_bill(uuid, text) from public, anon;
grant execute on function public.void_bill(uuid, text) to authenticated;

-- 7. Reading. They run with the caller's rights, so they cover the locations the caller may use.
create or replace function public.get_credit_note(p_credit_note_id uuid)
returns jsonb
language sql
stable
set search_path = ''
as $$
  select jsonb_build_object(
    'id', n.id,
    'number', n.number,
    'createdAt', n.created_at,
    'createdBy', public.person_name(n.created_by),
    'reason', n.reason,
    'workspace', public.workspace_header(),
    'bill', jsonb_build_object('id', b.id, 'number', b.number, 'createdAt', b.created_at),
    'location', jsonb_build_object('id', l.id, 'name', l.name, 'address', l.address, 'city', l.city),
    'party', case when p.id is null then null else jsonb_build_object(
      'id', p.id, 'name', p.name, 'phone', p.phone, 'gstin', p.gstin, 'address', p.address, 'city', p.city) end,
    'subtotal', n.subtotal,
    'taxTotal', n.tax_total,
    'grandTotal', n.grand_total,
    'appliedAmount', n.applied_amount,
    'refundAmount', n.refund_amount,
    'refundMode', n.refund_mode,
    'items', coalesce((
      select jsonb_agg(jsonb_build_object(
        'lineNo', i.line_no, 'productName', i.product_name, 'variantName', i.variant_name, 'unitSymbol', i.unit_symbol,
        'quantity', i.quantity, 'taxRatePct', i.tax_rate_pct, 'lineNet', i.line_net, 'lineTax', i.line_tax, 'lineTotal', i.line_total,
        'restock', i.restock) order by i.line_no)
        from public.credit_note_items as i where i.credit_note_id = n.id), '[]'::jsonb)
  )
  from public.credit_notes as n
  join public.bills as b on b.id = n.bill_id
  join public.locations as l on l.id = n.location_id
  left join public.parties as p on p.id = n.party_id
  where n.id = p_credit_note_id;
$$;
revoke execute on function public.get_credit_note(uuid) from public, anon;
grant execute on function public.get_credit_note(uuid) to authenticated;
create or replace function public.list_credit_notes(
  p_search text default '',
  p_from date default null,
  p_to date default null,
  p_limit int default 25,
  p_offset int default 0
)
returns table (
  id uuid,
  number text,
  created_at timestamptz,
  bill_id uuid,
  bill_number text,
  location_name text,
  party_name text,
  grand_total numeric,
  refund_amount numeric,
  total_count bigint,
  range_total numeric,
  range_refund numeric
)
language sql
stable
set search_path = ''
as $$
  with tz as (select coalesce(public.current_tenant_timezone(), 'UTC') as name)
  select n.id, n.number, n.created_at, b.id, b.number, l.name, p.name, n.grand_total, n.refund_amount, count(*) over (),
         coalesce(sum(n.grand_total) over (), 0), coalesce(sum(n.refund_amount) over (), 0)
    from public.credit_notes as n
    join public.bills as b on b.id = n.bill_id
    join public.locations as l on l.id = n.location_id
    left join public.parties as p on p.id = n.party_id
    cross join tz
   where (p_from is null or (n.created_at at time zone tz.name)::date >= p_from)
     and (p_to is null or (n.created_at at time zone tz.name)::date <= p_to)
     and (btrim(coalesce(p_search, '')) = ''
          or n.number ilike '%' || btrim(p_search) || '%'
          or b.number ilike '%' || btrim(p_search) || '%'
          or p.name ilike '%' || btrim(p_search) || '%')
   order by n.created_at desc, n.id
   limit greatest(1, least(coalesce(p_limit, 25), 200))
  offset greatest(0, coalesce(p_offset, 0));
$$;
revoke execute on function public.list_credit_notes(text, date, date, int, int) from public, anon;
grant execute on function public.list_credit_notes(text, date, date, int, int) to authenticated;
-- 8. A bill shows what was returned from it.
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
    'workspace', public.workspace_header(),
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
    'returnedTotal', b.returned_total,
    'refundedTotal', b.refunded_total,
    'returns', coalesce((
      select jsonb_agg(jsonb_build_object('id', n.id, 'number', n.number, 'createdAt', n.created_at, 'grandTotal', n.grand_total,
                                          'refund', n.refund_amount) order by n.created_at, n.id)
        from public.credit_notes as n where n.bill_id = b.id), '[]'::jsonb),
    'items', coalesce((
      select jsonb_agg(jsonb_build_object(
        'lineNo', i.line_no, 'variantId', i.variant_id, 'productName', i.product_name, 'variantName', i.variant_name,
        'unitSymbol', i.unit_symbol, 'quantity', i.quantity, 'unitPrice', i.unit_price, 'lineGross', i.line_gross,
        'lineDiscount', i.line_discount, 'taxRatePct', i.tax_rate_pct, 'lineTax', i.line_tax, 'lineTotal', i.line_total,
        'returnedQuantity', coalesce((select sum(ci.quantity) from public.credit_note_items as ci where ci.bill_item_id = i.id), 0),
        'returnedNet', coalesce((select sum(ci.line_net) from public.credit_note_items as ci where ci.bill_item_id = i.id), 0),
        'returnedTax', coalesce((select sum(ci.line_tax) from public.credit_note_items as ci where ci.bill_item_id = i.id), 0)
      ) order by i.line_no)
      from public.bill_items as i where i.bill_id = b.id), '[]'::jsonb),
    'collections', coalesce((
      select jsonb_agg(jsonb_build_object('collectionId', c.id, 'at', c.received_at, 'mode', c.mode, 'amount', a.amount, 'reference', c.reference)
                       order by c.received_at, c.id)
        from public.collection_allocations as a
        join public.party_collections as c on c.id = a.collection_id
       where a.bill_id = b.id and c.status = 'final'), '[]'::jsonb),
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

-- 9. A return that cancelled credit appears on the customer's statement.
create or replace function public.get_party_credit(p_party_id uuid)
returns jsonb
language sql
stable
security definer
set search_path = ''
as $$
  -- Runs as the owner so that a collection made at another location can still count against a bill the caller may see.
  -- Everything is therefore filtered here: the caller's workspace, their khata permission, and the locations they may use.
  select jsonb_build_object(
    'party', jsonb_build_object('id', p.id, 'name', p.name, 'phone', p.phone, 'city', p.city, 'gstin', p.gstin, 'isActive', p.is_active),
    'openingBalance', p.opening_balance,
    'openingOpen', p.opening_open,
    'openingAsOf', p.opening_as_of,
    'outstanding', p.opening_open + coalesce((select sum(b.balance) from public.bills as b
                                               where b.tenant_id = p.tenant_id and b.party_id = p.id and b.status = 'final'
                                                 and b.balance > 0 and public.has_location_access(b.location_id)), 0),
    'openBills', coalesce((
      select jsonb_agg(jsonb_build_object(
        'id', b.id, 'number', b.number, 'createdAt', b.created_at, 'location', l.name, 'grandTotal', b.grand_total,
        'paidTotal', b.paid_total, 'balance', b.balance) order by b.created_at, b.id)
        from public.bills as b join public.locations as l on l.id = b.location_id
       where b.tenant_id = p.tenant_id and b.party_id = p.id and b.status = 'final' and b.balance > 0
         and public.has_location_access(b.location_id)), '[]'::jsonb),
    'collections', coalesce((
      select jsonb_agg(jsonb_build_object(
        'id', c.id, 'receivedAt', c.received_at, 'mode', c.mode, 'amount', c.amount, 'openingAmount', c.opening_amount,
        'reference', c.reference, 'note', c.note, 'status', c.status, 'voidReason', c.void_reason,
        'location', l.name, 'receivedBy', public.person_name(c.created_by)) order by c.received_at desc, c.id)
        from public.party_collections as c join public.locations as l on l.id = c.location_id
       where c.tenant_id = p.tenant_id and c.party_id = p.id and public.has_location_access(c.location_id)), '[]'::jsonb),
    -- The statement lists what makes up the outstanding amount: the opening balance, the credit on each bill, and each
    -- collection. A collection counts for the part that went to the opening balance and to bills the caller may see.
    'statement', coalesce((
      select jsonb_agg(s.line order by s.at, s.ord)
        from (
          select p.opening_as_of::timestamptz as at, 0 as ord,
                 jsonb_build_object('at', p.opening_as_of, 'kind', 'opening', 'label', 'Opening balance',
                                    'debit', p.opening_balance, 'credit', 0) as line
           where p.opening_balance > 0
          union all
          select b.created_at, 1,
                 jsonb_build_object('at', b.created_at, 'kind', 'bill', 'label', b.number, 'billId', b.id,
                                    'debit', b.grand_total - coalesce((select sum(y.amount) from public.bill_payments as y where y.bill_id = b.id), 0),
                                    'credit', 0)
            from public.bills as b
           where b.tenant_id = p.tenant_id and b.party_id = p.id and b.status = 'final' and public.has_location_access(b.location_id)
             and b.grand_total - coalesce((select sum(y.amount) from public.bill_payments as y where y.bill_id = b.id), 0) > 0
          union all
          select c.received_at, 2,
                 jsonb_build_object('at', c.received_at, 'kind', 'collection', 'label', 'Payment received', 'collectionId', c.id,
                                    'mode', c.mode, 'debit', 0, 'credit', c.opening_amount + c.bill_part)
            from (
              select c0.*, coalesce((select sum(a.amount) from public.collection_allocations as a
                                      join public.bills as b2 on b2.id = a.bill_id
                                     where a.collection_id = c0.id and public.has_location_access(b2.location_id)), 0) as bill_part
                from public.party_collections as c0
               where c0.tenant_id = p.tenant_id and c0.party_id = p.id and c0.status = 'final'
            ) as c
           where c.opening_amount + c.bill_part > 0
          union all
          select n.created_at, 3,
                 jsonb_build_object('at', n.created_at, 'kind', 'return', 'label', 'Return ' || n.number, 'creditNoteId', n.id,
                                    'debit', 0, 'credit', n.applied_amount)
            from public.credit_notes as n
           where n.tenant_id = p.tenant_id and n.party_id = p.id and n.applied_amount > 0 and public.has_location_access(n.location_id)
        ) as s), '[]'::jsonb)
  )
  from public.parties as p
  where p.id = p_party_id and p.tenant_id = public.current_tenant_id()
    and (public.has_permission('khata.view') or public.has_permission('khata.collect'));
$$;
revoke execute on function public.get_party_credit(uuid) from public, anon;
grant execute on function public.get_party_credit(uuid) to authenticated;


-- 10. Sales figures are net of returns, on the day the return was made.
create or replace function public.sales_summary()
returns table (
  bills_today bigint,
  sales_today numeric,
  collected_today numeric,
  sales_yesterday numeric,
  credit_outstanding numeric
)
language sql
stable
set search_path = ''
as $$
  -- Sales are net of returns, counted on the day the return was made.
  with tz as (select coalesce(public.current_tenant_timezone(), 'UTC') as name),
  today as (select (now() at time zone tz.name)::date as d, tz.name from tz),
  sold as (
    select
      count(*) filter (where b.status = 'final' and (b.created_at at time zone t.name)::date = t.d) as bills_today,
      coalesce(sum(b.grand_total) filter (where b.status = 'final' and (b.created_at at time zone t.name)::date = t.d), 0) as sales_today,
      coalesce(sum(b.paid_total) filter (where b.status = 'final' and (b.created_at at time zone t.name)::date = t.d), 0) as collected_today,
      coalesce(sum(b.grand_total) filter (where b.status = 'final' and (b.created_at at time zone t.name)::date = t.d - 1), 0) as sales_yesterday,
      coalesce(sum(b.balance) filter (where b.status = 'final'), 0) as credit
    from public.bills as b
    cross join today as t
  ),
  returned as (
    select
      coalesce(sum(n.grand_total) filter (where (n.created_at at time zone t.name)::date = t.d), 0) as today,
      coalesce(sum(n.grand_total) filter (where (n.created_at at time zone t.name)::date = t.d - 1), 0) as yesterday
    from public.credit_notes as n
    cross join today as t
  )
  select s.bills_today, s.sales_today - r.today, s.collected_today, s.sales_yesterday - r.yesterday,
         s.credit + coalesce((select sum(p.opening_open) from public.parties as p), 0)
    from sold as s
    cross join returned as r;
$$;
revoke execute on function public.sales_summary() from public, anon;
grant execute on function public.sales_summary() to authenticated;
create or replace function public.sales_series(p_days int default 14)
returns table (day date, sales numeric, bills bigint)
language sql
stable
set search_path = ''
as $$
  with tz as (select coalesce(public.current_tenant_timezone(), 'UTC') as name),
  bounds as (select greatest(1, least(coalesce(p_days, 14), 90)) as n),
  days as (
    select ((now() at time zone tz.name)::date - g) as day
      from tz, bounds, generate_series(0, (select n - 1 from bounds)) as g
  ),
  sold as (
    select x.day, sum(x.sales) as sales, sum(x.bills) as bills
      from (
        select (b.created_at at time zone tz.name)::date as day, b.grand_total as sales, 1 as bills
          from public.bills as b
          cross join tz
         where b.status = 'final'
           and (b.created_at at time zone tz.name)::date >= (now() at time zone tz.name)::date - ((select n from bounds) - 1)
        union all
        select (n.created_at at time zone tz.name)::date, -n.grand_total, 0
          from public.credit_notes as n
          cross join tz
         where (n.created_at at time zone tz.name)::date >= (now() at time zone tz.name)::date - ((select n from bounds) - 1)
      ) as x
     group by 1
  )
  select d.day, coalesce(s.sales, 0), coalesce(s.bills, 0)
    from days as d
    left join sold as s on s.day = d.day
   order by d.day;
$$;
revoke execute on function public.sales_series(int) from public, anon;
grant execute on function public.sales_series(int) to authenticated;
create or replace function public.top_products(p_days int default 30, p_limit int default 5)
returns table (
  variant_id uuid,
  product_name text,
  variant_name text,
  unit_symbol text,
  quantity numeric,
  revenue numeric,
  bills bigint
)
language sql
stable
set search_path = ''
as $$
  -- Items sold, less the items taken back by returns made in the same period.
  with tz as (select coalesce(public.current_tenant_timezone(), 'UTC') as name),
  moves as (
    select i.variant_id, b.created_at as at, i.product_name, i.variant_name, i.unit_symbol, i.quantity as qty,
           i.line_gross - i.line_discount as rev, b.id as bill_id
      from public.bill_items as i
      join public.bills as b on b.id = i.bill_id
      cross join tz
     where b.status = 'final'
       and (b.created_at at time zone tz.name)::date >=
           (now() at time zone tz.name)::date - (greatest(1, least(coalesce(p_days, 30), 365)) - 1)
    union all
    select ci.variant_id, n.created_at, ci.product_name, ci.variant_name, ci.unit_symbol, -ci.quantity, -ci.line_net, null::uuid
      from public.credit_note_items as ci
      join public.credit_notes as n on n.id = ci.credit_note_id
      cross join tz
     where (n.created_at at time zone tz.name)::date >=
           (now() at time zone tz.name)::date - (greatest(1, least(coalesce(p_days, 30), 365)) - 1)
  )
  select m.variant_id,
         (array_agg(m.product_name order by m.at desc))[1],
         (array_agg(m.variant_name order by m.at desc))[1],
         (array_agg(m.unit_symbol order by m.at desc))[1],
         sum(m.qty),
         sum(m.rev),
         count(distinct m.bill_id)
    from moves as m
   group by m.variant_id
  having sum(m.qty) > 0
   order by sum(m.rev) desc, 2, m.variant_id
   limit greatest(1, least(coalesce(p_limit, 5), 20));
$$;
revoke execute on function public.top_products(int, int) from public, anon;
grant execute on function public.top_products(int, int) to authenticated;
create or replace function public.sales_target_progress()
returns table (target numeric, sales_month numeric, day_of_month int, days_in_month int)
language sql
stable
set search_path = ''
as $$
  with tz as (select coalesce(public.current_tenant_timezone(), 'UTC') as name),
  today as (select (now() at time zone tz.name)::date as d, tz.name from tz)
  select public.workspace_sales_target(),
         coalesce((select sum(b.grand_total) from public.bills as b
                    where b.status = 'final'
                      and date_trunc('month', b.created_at at time zone t.name) = date_trunc('month', t.d::timestamp)), 0)
           - coalesce((select sum(n.grand_total) from public.credit_notes as n
                        where date_trunc('month', n.created_at at time zone t.name) = date_trunc('month', t.d::timestamp)), 0),
         extract(day from t.d)::int,
         extract(day from (date_trunc('month', t.d::timestamp) + interval '1 month' - interval '1 day'))::int
    from today as t;
$$;
revoke execute on function public.sales_target_progress() from public, anon;
grant execute on function public.sales_target_progress() to authenticated;
