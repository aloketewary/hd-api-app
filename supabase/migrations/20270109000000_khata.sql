-- Khata: what customers owe, and collecting it. See billing_design.md. Depends on 20270108000000_quotes.sql.
--
-- Credit starts on a bill (the part not paid when it was made) or as an opening balance for what a customer owed before the
-- shop used the app. A collection records money received later. It is applied to the oldest credit first, opening balance
-- before bills, or to one chosen bill. A bill's paid and balance amounts follow the collections, so every other screen stays
-- right. A collection can be voided, which puts the credit back. A bill with collections against it cannot be voided.
-- 1. What the customer owed before the app. opening_open is what is still unpaid of it.
alter table public.parties
  add column opening_balance numeric(14, 2) not null default 0,
  add column opening_open numeric(14, 2) not null default 0,
  add column opening_as_of date,
  add constraint parties_opening_valid check (opening_balance >= 0 and opening_open >= 0 and opening_open <= opening_balance);
-- 2. Collections.
create table public.party_collections (
  id uuid primary key default gen_random_uuid(),
  tenant_id uuid not null references public.tenants (id) on delete cascade,
  party_id uuid not null,
  location_id uuid not null,
  request_id uuid not null,
  mode text not null,
  amount numeric(14, 2) not null,
  -- The part of the amount that went to the opening balance. The rest went to bills (collection_allocations).
  opening_amount numeric(14, 2) not null default 0,
  reference text,
  note text,
  status text not null default 'final',
  received_at timestamptz not null default clock_timestamp(),
  created_by uuid,
  voided_at timestamptz,
  voided_by uuid,
  void_reason text,
  unique (tenant_id, id),
  unique (tenant_id, request_id),
  foreign key (tenant_id, party_id) references public.parties (tenant_id, id),
  foreign key (tenant_id, location_id) references public.locations (tenant_id, id),
  constraint party_collections_mode_known check (mode in ('cash', 'card', 'upi', 'bank')),
  constraint party_collections_amount_valid check (amount > 0 and opening_amount >= 0 and opening_amount <= amount),
  constraint party_collections_status_known check (status in ('final', 'voided')),
  constraint party_collections_reference_length check (reference is null or char_length(reference) <= 60),
  constraint party_collections_note_length check (note is null or char_length(note) <= 300),
  constraint party_collections_void_has_reason check (status <> 'voided' or (voided_at is not null and char_length(btrim(void_reason)) > 0))
);
create index party_collections_tenant_party_idx on public.party_collections (tenant_id, party_id, received_at desc);
create index party_collections_location_idx on public.party_collections (location_id);
create table public.collection_allocations (
  id uuid primary key default gen_random_uuid(),
  tenant_id uuid not null references public.tenants (id) on delete cascade,
  collection_id uuid not null,
  bill_id uuid not null,
  amount numeric(14, 2) not null,
  foreign key (tenant_id, collection_id) references public.party_collections (tenant_id, id) on delete cascade,
  foreign key (tenant_id, bill_id) references public.bills (tenant_id, id),
  constraint collection_allocations_amount_positive check (amount > 0)
);
create index collection_allocations_tenant_idx on public.collection_allocations (tenant_id);
create index collection_allocations_collection_idx on public.collection_allocations (collection_id);
create index collection_allocations_bill_idx on public.collection_allocations (bill_id);
-- 3. Row level security: reads only. People who see bills see the collections made against them.
do $$
declare
  v_table text;
begin
  foreach v_table in array array['party_collections', 'collection_allocations'] loop
    execute format('alter table public.%I enable row level security', v_table);
    execute format('revoke all on public.%I from anon, authenticated', v_table);
    execute format($p$
      create policy %I on public.%I as restrictive for all to anon, authenticated
        using (tenant_id = (select public.current_tenant_id()))
        with check (tenant_id = (select public.current_tenant_id()))$p$, v_table || '_tenant_guard', v_table);
  end loop;
end $$;
create policy party_collections_read on public.party_collections for select to authenticated
  using (public.has_location_access(location_id)
         and ((select public.has_permission('khata.view')) or (select public.has_permission('khata.collect'))
              or (select public.has_permission('bills.view')) or (select public.has_permission('bills.create'))
              or (select public.has_permission('bills.void'))));
create policy collection_allocations_read on public.collection_allocations for select to authenticated
  using (exists (select 1 from public.party_collections as c where c.id = collection_id));
grant select on public.party_collections, public.collection_allocations to authenticated;
-- People who may see credit must be able to read the bills, contacts and locations it is made of.
drop policy bills_read on public.bills;
create policy bills_read on public.bills for select to authenticated
  using (public.has_location_access(location_id)
         and ((select public.has_permission('bills.view')) or (select public.has_permission('bills.create'))
              or (select public.has_permission('bills.void')) or (select public.has_permission('khata.view'))
              or (select public.has_permission('khata.collect'))));
drop policy parties_read on public.parties;
create policy parties_read on public.parties for select to authenticated
  using ((select public.has_permission('parties.manage')) or (select public.has_permission('bills.create'))
         or (select public.has_permission('quotes.create')) or (select public.has_permission('quotes.approve'))
         or (select public.has_permission('bills.view')) or (select public.has_permission('bills.void'))
         or (select public.has_permission('khata.view')) or (select public.has_permission('khata.collect')));
drop policy locations_read on public.locations;
create policy locations_read on public.locations for select to authenticated
  using ((select public.has_permission('stock.view')) or (select public.has_permission('stock.manage'))
         or (select public.has_permission('locations.manage')) or (select public.has_permission('bills.create'))
         or (select public.has_permission('bills.view')) or (select public.has_permission('bills.void'))
         or (select public.has_permission('quotes.create')) or (select public.has_permission('quotes.approve'))
         or (select public.has_permission('khata.view')) or (select public.has_permission('khata.collect')));
-- 4. Setting the opening balance. It can be changed later, but never below what has already been collected against it.
create or replace function public.set_party_opening_balance(p_party_id uuid, p_amount numeric, p_as_of date default null)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_tenant uuid := public.current_tenant_id();
  v_party public.parties;
  v_collected numeric;
  v_amount numeric := round(coalesce(p_amount, -1), 2);
begin
  if v_tenant is null or not public.has_permission('khata.collect') then
    raise exception 'You are not allowed to record collections.';
  end if;
  if v_amount < 0 or v_amount > 1000000000 then
    raise exception 'An opening balance is an amount from 0 up to 1,000,000,000.';
  end if;
  select * into v_party from public.parties as p where p.id = p_party_id and p.tenant_id = v_tenant for update;
  if not found then
    raise exception 'That customer no longer exists.';
  end if;
  v_collected := v_party.opening_balance - v_party.opening_open;
  if v_amount < v_collected then
    raise exception 'The opening balance cannot be less than the % already collected against it.', to_char(v_collected, 'FM999999999990.00');
  end if;
  update public.parties as p
     set opening_balance = v_amount, opening_open = v_amount - v_collected,
         opening_as_of = case when v_amount = 0 then null else coalesce(p_as_of, p.opening_as_of, (now() at time zone coalesce(public.current_tenant_timezone(), 'UTC'))::date) end
   where p.id = p_party_id;
end;
$$;
revoke execute on function public.set_party_opening_balance(uuid, numeric, date) from public, anon;
grant execute on function public.set_party_opening_balance(uuid, numeric, date) to authenticated;
-- 5. Collecting. Without p_bill_id the money goes to the oldest credit first: the opening balance, then bills in the order
--    they were made. Only bills at locations the person may use are touched. Asking again with the same request id
--    returns the collection already recorded.
create or replace function public.collect_payment(
  p_request_id uuid,
  p_party_id uuid,
  p_location_id uuid,
  p_mode text,
  p_amount numeric,
  p_reference text default '',
  p_note text default '',
  p_bill_id uuid default null
)
returns uuid
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_tenant uuid := public.current_tenant_id();
  v_existing uuid;
  v_party public.parties;
  v_amount numeric := round(coalesce(p_amount, 0), 2);
  v_reference text := nullif(btrim(coalesce(p_reference, '')), '');
  v_note text := nullif(btrim(coalesce(p_note, '')), '');
  v_open_bills numeric;
  v_owed numeric;
  v_left numeric;
  v_take numeric;
  v_opening numeric := 0;
  v_collection uuid;
  r record;
begin
  if v_tenant is null or not public.has_permission('khata.collect') then
    raise exception 'You are not allowed to record collections.';
  end if;
  if p_request_id is null then
    raise exception 'The collection has no request id.';
  end if;
  select c.id into v_existing from public.party_collections as c where c.tenant_id = v_tenant and c.request_id = p_request_id;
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
  if not exists (select 1 from public.locations as l where l.id = p_location_id and l.tenant_id = v_tenant and l.is_active) then
    raise exception 'Choose an active store or warehouse.';
  end if;
  if not public.has_location_access(p_location_id) then
    raise exception 'You do not have access to that location.';
  end if;
  -- One collection at a time per customer, so two people cannot spend the same credit.
  select * into v_party from public.parties as p where p.id = p_party_id and p.tenant_id = v_tenant for update;
  if not found then
    raise exception 'That customer no longer exists.';
  end if;
  if p_bill_id is not null then
    select coalesce(sum(b.balance), 0) into v_owed
      from public.bills as b
     where b.id = p_bill_id and b.tenant_id = v_tenant and b.party_id = p_party_id and b.status = 'final'
       and public.has_location_access(b.location_id);
    if v_owed <= 0 then
      raise exception 'That bill has nothing left to pay.';
    end if;
    if v_amount > v_owed then
      raise exception 'The amount is more than the bill still owes (%).', to_char(v_owed, 'FM999999999990.00');
    end if;
  else
    select coalesce(sum(b.balance), 0) into v_open_bills
      from public.bills as b
     where b.tenant_id = v_tenant and b.party_id = p_party_id and b.status = 'final' and b.balance > 0
       and public.has_location_access(b.location_id);
    v_owed := v_open_bills + v_party.opening_open;
    if v_owed <= 0 then
      raise exception 'This customer owes nothing.';
    end if;
    if v_amount > v_owed then
      raise exception 'The amount is more than the customer owes (%).', to_char(v_owed, 'FM999999999990.00');
    end if;
  end if;
  v_left := v_amount;
  if p_bill_id is null then
    v_opening := least(v_left, v_party.opening_open);
    v_left := v_left - v_opening;
  end if;
  insert into public.party_collections (tenant_id, party_id, location_id, request_id, mode, amount, opening_amount, reference, note, created_by)
  values (v_tenant, p_party_id, p_location_id, p_request_id, p_mode, v_amount, v_opening, v_reference, v_note, auth.uid())
  returning id into v_collection;
  if v_opening > 0 then
    update public.parties as p set opening_open = p.opening_open - v_opening where p.id = p_party_id;
  end if;
  for r in
    select b.id, b.balance
      from public.bills as b
     where b.tenant_id = v_tenant and b.party_id = p_party_id and b.status = 'final' and b.balance > 0
       and public.has_location_access(b.location_id) and (p_bill_id is null or b.id = p_bill_id)
     order by b.created_at, b.id
       for update of b
  loop
    exit when v_left <= 0;
    v_take := least(v_left, r.balance);
    insert into public.collection_allocations (tenant_id, collection_id, bill_id, amount) values (v_tenant, v_collection, r.id, v_take);
    update public.bills as b set paid_total = b.paid_total + v_take, balance = b.balance - v_take where b.id = r.id;
    v_left := v_left - v_take;
  end loop;
  return v_collection;
exception
  when unique_violation then
    select c.id into v_existing from public.party_collections as c where c.tenant_id = v_tenant and c.request_id = p_request_id;
    if v_existing is not null then
      return v_existing;
    end if;
    raise;
end;
$$;
revoke execute on function public.collect_payment(uuid, uuid, uuid, text, numeric, text, text, uuid) from public, anon;
grant execute on function public.collect_payment(uuid, uuid, uuid, text, numeric, text, text, uuid) to authenticated;
-- 6. Voiding a collection puts the credit back where it was taken from.
create or replace function public.void_collection(p_collection_id uuid, p_reason text)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_tenant uuid := public.current_tenant_id();
  v_collection public.party_collections;
  v_reason text := btrim(coalesce(p_reason, ''));
  r record;
begin
  if v_tenant is null or not public.has_permission('khata.collect') then
    raise exception 'You are not allowed to record collections.';
  end if;
  if char_length(v_reason) not between 1 and 300 then
    raise exception 'Give a reason of 1 to 300 characters.';
  end if;
  select * into v_collection from public.party_collections as c where c.id = p_collection_id and c.tenant_id = v_tenant for update;
  if not found or not public.has_location_access(v_collection.location_id) then
    raise exception 'That collection no longer exists.';
  end if;
  if v_collection.status = 'voided' then
    raise exception 'That collection is already void.';
  end if;
  perform 1 from public.parties as p where p.id = v_collection.party_id for update;
  for r in select a.bill_id, a.amount from public.collection_allocations as a where a.collection_id = p_collection_id order by a.bill_id loop
    update public.bills as b set paid_total = b.paid_total - r.amount, balance = b.balance + r.amount where b.id = r.bill_id;
  end loop;
  if v_collection.opening_amount > 0 then
    update public.parties as p set opening_open = p.opening_open + v_collection.opening_amount where p.id = v_collection.party_id;
  end if;
  update public.party_collections as c
     set status = 'voided', voided_at = now(), voided_by = auth.uid(), void_reason = v_reason
   where c.id = p_collection_id;
end;
$$;
revoke execute on function public.void_collection(uuid, text) from public, anon;
grant execute on function public.void_collection(uuid, text) to authenticated;
-- 7. A bill that money was collected against cannot be voided until those collections are.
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
-- 8. Reading. They run with the caller's rights, so they cover the bills and collections at the caller's locations, plus
--    the opening balance, which belongs to the customer and not to a location. A collection made at a location the person may
--    not use is hidden, so the opening line of a statement shows what was owed before the collections they can see.
create or replace function public.list_credit_parties(p_search text default '', p_limit int default 25, p_offset int default 0)
returns table (
  party_id uuid,
  name text,
  phone text,
  city text,
  owed numeric,
  open_bills bigint,
  oldest_at timestamptz,
  has_opening boolean,
  total_count bigint,
  total_owed numeric
)
language sql
stable
set search_path = ''
as $$
  with owing as (
    select p.id, p.name, p.phone, p.city, p.opening_open, p.opening_as_of,
           coalesce(sum(b.balance) filter (where b.status = 'final' and b.balance > 0), 0) as bills_owed,
           count(*) filter (where b.status = 'final' and b.balance > 0) as open_bills,
           min(b.created_at) filter (where b.status = 'final' and b.balance > 0) as oldest_at
      from public.parties as p
      left join public.bills as b on b.party_id = p.id
     where btrim(coalesce(p_search, '')) = ''
        or p.name ilike '%' || btrim(p_search) || '%'
        or p.phone ilike '%' || btrim(p_search) || '%'
        or p.city ilike '%' || btrim(p_search) || '%'
     group by p.id
  )
  select o.id, o.name, o.phone, o.city, o.bills_owed + o.opening_open, o.open_bills,
         case when o.opening_open > 0 and o.opening_as_of is not null then least(coalesce(o.oldest_at, 'infinity'::timestamptz), o.opening_as_of::timestamptz) else o.oldest_at end,
         o.opening_open > 0,
         count(*) over (), sum(o.bills_owed + o.opening_open) over ()
    from owing as o
   where o.bills_owed + o.opening_open > 0
   order by o.bills_owed + o.opening_open desc, lower(o.name), o.id
   limit greatest(1, least(coalesce(p_limit, 25), 200))
  offset greatest(0, coalesce(p_offset, 0));
$$;
revoke execute on function public.list_credit_parties(text, int, int) from public, anon;
grant execute on function public.list_credit_parties(text, int, int) to authenticated;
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
        ) as s), '[]'::jsonb)
  )
  from public.parties as p
  where p.id = p_party_id and p.tenant_id = public.current_tenant_id()
    and (public.has_permission('khata.view') or public.has_permission('khata.collect'));
$$;
revoke execute on function public.get_party_credit(uuid) from public, anon;
grant execute on function public.get_party_credit(uuid) to authenticated;
-- 9. A bill lists what was collected against it after it was made.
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
-- 10. The credit on the dashboard now includes opening balances. Collections already change bill balances.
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
  with tz as (select coalesce(public.current_tenant_timezone(), 'UTC') as name),
  today as (select (now() at time zone tz.name)::date as d from tz)
  select
    count(*) filter (where b.status = 'final' and (b.created_at at time zone tz.name)::date = t.d),
    coalesce(sum(b.grand_total) filter (where b.status = 'final' and (b.created_at at time zone tz.name)::date = t.d), 0),
    coalesce(sum(b.paid_total) filter (where b.status = 'final' and (b.created_at at time zone tz.name)::date = t.d), 0),
    coalesce(sum(b.grand_total) filter (where b.status = 'final' and (b.created_at at time zone tz.name)::date = t.d - 1), 0),
    coalesce(sum(b.balance) filter (where b.status = 'final'), 0) + coalesce((select sum(p.opening_open) from public.parties as p), 0)
  from public.bills as b
  cross join tz
  cross join today as t;
$$;
revoke execute on function public.sales_summary() from public, anon;
grant execute on function public.sales_summary() to authenticated;
