-- The workspace's own name and GSTIN, for the top of printed bills and quotations.
-- tenants has no client access, so a definer helper hands out just these two fields for the caller's own workspace.
create or replace function public.workspace_header()
returns jsonb
language sql
stable
security definer
set search_path = ''
as $$
  select jsonb_build_object('name', t.name, 'gstin', coalesce(t.gstin, ''))
    from public.tenants as t
   where t.id = public.current_tenant_id();
$$;
revoke execute on function public.workspace_header() from public, anon;
grant execute on function public.workspace_header() to authenticated;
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
