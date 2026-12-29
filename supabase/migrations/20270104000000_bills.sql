-- Billing slice 2: counter bills. See billing_design.md.
-- Depends on 20261230000000_locations_and_stock.sql, 20270101000000_permissions_and_role_seeds.sql,
-- 20270101000200_user_locations.sql, 20270101000400_cost_visibility.sql and 20270103000000_parties.sql.
--
-- A bill is made only by create_bill and undone only by void_bill. Clients have no write grant on any billing table.
-- Prices come from the variant in the database, never from the client. Stock is checked and taken in the same
-- transaction as the bill, so a bill that fails leaves no number used and no stock moved.
-- 1. Permission to read bills. People who create or void bills can already read them.
insert into public.permissions (code, group_name, description, sort_order) values
  ('bills.view', 'Billing', 'See bills and their payments.', 22)
on conflict (code) do nothing;
insert into public.role_permissions (tenant_id, role_id, permission_code)
select r.tenant_id, r.id, p.code
  from public.roles as r
  cross join public.permissions as p
 where r.is_system and p.code = 'bills.view'
on conflict do nothing;
insert into public.role_permissions (tenant_id, role_id, permission_code)
select r.tenant_id, r.id, 'bills.view'
  from public.roles as r
 where r.name in ('Store Manager', 'Billing', 'Accountant', 'Auditor') and not r.is_system
on conflict do nothing;
-- New tenants get bills.view on the same four roles. Everything else is as in 20270101000000.
create or replace function public.seed_tenant_roles()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_admin uuid;
begin
  insert into public.roles (tenant_id, name, description, is_system)
  values (new.id, 'Admin', 'Full access. This role cannot be changed or deleted.', true)
  returning id into v_admin;
  insert into public.role_permissions (tenant_id, role_id, permission_code)
  select new.id, v_admin, p.code from public.permissions as p;
  with added as (
    insert into public.roles (tenant_id, name, description) values
      (new.id, 'Store Manager', 'Runs a store day to day: products, stock, quotes, bills, discounts and referrals.'),
      (new.id, 'Billing', 'Creates bills at the counter and collects credit.'),
      (new.id, 'Sales', 'Creates quotations and checks stock.'),
      (new.id, 'Warehouse', 'Looks up products and moves or counts stock.'),
      (new.id, 'Accountant', 'Settles credit and referral fees and reads margins. Sees buy prices.'),
      (new.id, 'Auditor', 'Read-only access to products, cost, stock, credit, referrals and margins.')
    returning id, name
  )
  insert into public.role_permissions (tenant_id, role_id, permission_code)
  select new.id, a.id, g.code
    from added as a
    join (values
      ('Store Manager', 'bills.create'),
      ('Store Manager', 'bills.void'),
      ('Store Manager', 'discounts.apply'),
      ('Store Manager', 'discounts.override'),
      ('Store Manager', 'khata.collect'),
      ('Store Manager', 'khata.view'),
      ('Store Manager', 'parties.manage'),
      ('Store Manager', 'products.manage'),
      ('Store Manager', 'bills.view'),
      ('Store Manager', 'products.view'),
      ('Store Manager', 'quotes.approve'),
      ('Store Manager', 'quotes.create'),
      ('Store Manager', 'referrals.manage'),
      ('Store Manager', 'referrals.view'),
      ('Store Manager', 'stock.manage'),
      ('Store Manager', 'stock.view'),
      ('Billing', 'bills.create'),
      ('Billing', 'discounts.apply'),
      ('Billing', 'khata.collect'),
      ('Billing', 'khata.view'),
      ('Billing', 'parties.manage'),
      ('Billing', 'bills.view'),
      ('Billing', 'products.view'),
      ('Billing', 'quotes.create'),
      ('Sales', 'discounts.apply'),
      ('Sales', 'parties.manage'),
      ('Sales', 'products.view'),
      ('Sales', 'quotes.create'),
      ('Sales', 'stock.view'),
      ('Warehouse', 'products.view'),
      ('Warehouse', 'stock.manage'),
      ('Warehouse', 'stock.view'),
      ('Accountant', 'khata.collect'),
      ('Accountant', 'khata.view'),
      ('Accountant', 'products.cost.view'),
      ('Accountant', 'bills.view'),
      ('Accountant', 'products.view'),
      ('Accountant', 'referrals.manage'),
      ('Accountant', 'referrals.view'),
      ('Accountant', 'reports.margin.view'),
      ('Auditor', 'khata.view'),
      ('Auditor', 'products.cost.view'),
      ('Auditor', 'bills.view'),
      ('Auditor', 'products.view'),
      ('Auditor', 'referrals.view'),
      ('Auditor', 'reports.margin.view'),
      ('Auditor', 'stock.view')
    ) as g (role_name, code) on g.role_name = a.name;
  return new;
end;
$$;
-- 2. Workspace settings billing needs: GST number, month the financial year starts, and the time zone that decides
--    what "today" and the financial year are.
alter table public.tenants
  add column gstin text,
  add column fy_start_month smallint not null default 4,
  add column timezone text not null default 'Asia/Kolkata',
  add constraint tenants_fy_start_month_valid check (fy_start_month between 1 and 12),
  add constraint tenants_gstin_format check (gstin is null or gstin ~ '^[0-9]{2}[A-Z]{5}[0-9]{4}[A-Z][1-9A-Z]Z[0-9A-Z]$');
create or replace function public.current_tenant_timezone()
returns text
language sql
stable
security definer
set search_path = ''
as $$
  select t.timezone from public.tenants as t where t.id = public.current_tenant_id();
$$;
revoke execute on function public.current_tenant_timezone() from public, anon;
grant execute on function public.current_tenant_timezone() to authenticated;
-- 3. Tax rate on a variant (tax is added on top of the price), and a discount limit on a role.
alter table public.product_variants
  add column tax_rate_pct numeric(5, 2) not null default 0,
  add constraint product_variants_tax_rate_valid check (tax_rate_pct between 0 and 100);
grant select (tax_rate_pct) on public.product_variants to authenticated;
alter table public.roles
  add column max_discount_pct numeric(5, 2) not null default 0,
  add constraint roles_max_discount_valid check (max_discount_pct between 0 and 100);
-- Starting limits for the seeded roles, for new and existing tenants. Admin needs none: it holds discounts.override.
update public.roles set max_discount_pct = case name when 'Store Manager' then 20 when 'Billing' then 5 when 'Sales' then 5 else 0 end
 where not is_system and name in ('Store Manager', 'Billing', 'Sales');
create or replace function public.default_role_discount()
returns trigger
language plpgsql
set search_path = ''
as $$
begin
  if new.max_discount_pct = 0 and not new.is_system then
    new.max_discount_pct := case new.name when 'Store Manager' then 20 when 'Billing' then 5 when 'Sales' then 5 else 0 end;
  end if;
  return new;
end;
$$;
create trigger roles_default_discount before insert on public.roles
  for each row execute function public.default_role_discount();
create or replace function public.set_role_max_discount(p_role_id uuid, p_pct numeric)
returns void
language plpgsql
security definer
set search_path = ''
as $$
begin
  if not public.has_permission('roles.manage') then
    raise exception 'You are not allowed to change roles.';
  end if;
  if p_pct is null or p_pct < 0 or p_pct > 100 then
    raise exception 'A discount limit is between 0 and 100 percent.';
  end if;
  update public.roles as r set max_discount_pct = round(p_pct, 2)
   where r.id = p_role_id and r.tenant_id = public.current_tenant_id() and not r.is_system;
  if not found then
    raise exception 'That role cannot be changed.';
  end if;
end;
$$;
revoke execute on function public.set_role_max_discount(uuid, numeric) from public, anon;
grant execute on function public.set_role_max_discount(uuid, numeric) to authenticated;
-- 4. Tables.
create table public.invoice_series (
  tenant_id uuid not null references public.tenants (id) on delete cascade,
  location_id uuid not null,
  financial_year text not null,
  doc_type text not null,
  prefix text not null,
  next_number bigint not null default 1,
  primary key (tenant_id, location_id, financial_year, doc_type),
  foreign key (tenant_id, location_id) references public.locations (tenant_id, id),
  constraint invoice_series_doc_type_known check (doc_type in ('invoice')),
  constraint invoice_series_next_positive check (next_number >= 1)
);
create unique index invoice_series_prefix_idx on public.invoice_series (tenant_id, financial_year, doc_type, prefix);
create table public.bills (
  id uuid primary key default gen_random_uuid(),
  tenant_id uuid not null references public.tenants (id) on delete cascade,
  location_id uuid not null,
  number text not null,
  doc_type text not null default 'invoice',
  status text not null default 'final',
  party_id uuid,
  request_id uuid not null,
  subtotal numeric(14, 2) not null default 0,
  discount_total numeric(14, 2) not null default 0,
  tax_total numeric(14, 2) not null default 0,
  grand_total numeric(14, 2) not null default 0,
  paid_total numeric(14, 2) not null default 0,
  balance numeric(14, 2) not null default 0,
  created_at timestamptz not null default now(),
  created_by uuid,
  voided_at timestamptz,
  voided_by uuid,
  void_reason text,
  unique (tenant_id, id),
  unique (tenant_id, number),
  unique (tenant_id, request_id),
  foreign key (tenant_id, location_id) references public.locations (tenant_id, id),
  foreign key (tenant_id, party_id) references public.parties (tenant_id, id),
  constraint bills_doc_type_known check (doc_type in ('invoice')),
  constraint bills_status_known check (status in ('final', 'voided')),
  constraint bills_totals_not_negative check (
    subtotal >= 0 and discount_total >= 0 and tax_total >= 0 and grand_total >= 0 and paid_total >= 0 and balance >= 0
  ),
  constraint bills_balance_adds_up check (paid_total + balance = grand_total),
  constraint bills_void_has_reason check (status <> 'voided' or (voided_at is not null and char_length(btrim(void_reason)) > 0))
);
create index bills_tenant_created_idx on public.bills (tenant_id, created_at desc);
create index bills_location_idx on public.bills (location_id);
create index bills_party_idx on public.bills (party_id);
create table public.bill_items (
  id uuid primary key default gen_random_uuid(),
  tenant_id uuid not null references public.tenants (id) on delete cascade,
  bill_id uuid not null,
  line_no int not null,
  variant_id uuid not null,
  -- Names as they were when the bill was made. A later rename must not change an old bill.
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
  -- Buy price at the time of sale, for margin reports later. Hidden from clients like product_variants.buy_price.
  unit_cost numeric(12, 2) not null default 0,
  unique (bill_id, line_no),
  foreign key (tenant_id, bill_id) references public.bills (tenant_id, id) on delete cascade,
  foreign key (tenant_id, variant_id) references public.product_variants (tenant_id, id),
  constraint bill_items_quantity_positive check (quantity > 0),
  constraint bill_items_amounts_valid check (
    unit_price > 0 and line_gross >= 0 and line_discount >= 0 and line_discount <= line_gross and line_tax >= 0
    and line_total = line_gross - line_discount + line_tax
  )
);
create index bill_items_tenant_id_idx on public.bill_items (tenant_id);
create index bill_items_variant_idx on public.bill_items (variant_id);
create table public.bill_payments (
  id uuid primary key default gen_random_uuid(),
  tenant_id uuid not null references public.tenants (id) on delete cascade,
  bill_id uuid not null,
  mode text not null,
  amount numeric(14, 2) not null,
  reference text,
  created_at timestamptz not null default now(),
  foreign key (tenant_id, bill_id) references public.bills (tenant_id, id) on delete cascade,
  constraint bill_payments_mode_known check (mode in ('cash', 'card', 'upi', 'bank')),
  constraint bill_payments_amount_positive check (amount > 0),
  constraint bill_payments_reference_length check (reference is null or char_length(reference) <= 60)
);
create index bill_payments_tenant_id_idx on public.bill_payments (tenant_id);
create index bill_payments_bill_idx on public.bill_payments (bill_id);
-- Every sale and every void links to its bill.
alter table public.stock_movements add column bill_id uuid;
alter table public.stock_movements add foreign key (tenant_id, bill_id) references public.bills (tenant_id, id);
create index stock_movements_bill_idx on public.stock_movements (bill_id) where bill_id is not null;
alter table public.stock_movements drop constraint stock_movements_reason_known;
alter table public.stock_movements add constraint stock_movements_reason_known
  check (reason in ('opening', 'count', 'transfer_in', 'transfer_out', 'sale', 'sale_void', 'purchase'));
-- 5. Row level security. Reads only, limited to the locations a person may use. Cost stays out of reach.
alter table public.invoice_series enable row level security;
revoke all on public.invoice_series from anon, authenticated;
do $$
declare
  v_table text;
begin
  foreach v_table in array array['bills', 'bill_items', 'bill_payments'] loop
    execute format('alter table public.%I enable row level security', v_table);
    execute format('revoke all on public.%I from anon, authenticated', v_table);
    execute format($p$
      create policy %I on public.%I as restrictive for all to anon, authenticated
        using (tenant_id = (select public.current_tenant_id()))
        with check (tenant_id = (select public.current_tenant_id()))$p$, v_table || '_tenant_guard', v_table);
  end loop;
end $$;
create policy bills_read on public.bills for select to authenticated
  using (public.has_location_access(location_id)
         and ((select public.has_permission('bills.view')) or (select public.has_permission('bills.create'))
              or (select public.has_permission('bills.void'))));
create policy bill_items_read on public.bill_items for select to authenticated
  using (exists (select 1 from public.bills as b where b.id = bill_id));
create policy bill_payments_read on public.bill_payments for select to authenticated
  using (exists (select 1 from public.bills as b where b.id = bill_id));
grant select on public.bills, public.bill_payments to authenticated;
grant select (
  id, tenant_id, bill_id, line_no, variant_id, product_name, variant_name, unit_symbol, quantity, unit_price,
  line_gross, line_discount, tax_rate_pct, line_tax, line_total
) on public.bill_items to authenticated;
-- A bill shows where it was made, so people who make or read bills may read the location list, not only stock people.
drop policy locations_read on public.locations;
create policy locations_read on public.locations for select to authenticated
  using ((select public.has_permission('stock.view')) or (select public.has_permission('stock.manage'))
         or (select public.has_permission('locations.manage')) or (select public.has_permission('bills.create'))
         or (select public.has_permission('bills.view')) or (select public.has_permission('bills.void')));
-- The active locations the caller may sell from, for the location picker at the counter.
create or replace function public.list_my_locations()
returns table (id uuid, name text, kind text)
language sql
stable
set search_path = ''
as $$
  select l.id, l.name, l.kind
    from public.locations as l
   where l.is_active and public.has_location_access(l.id)
   order by l.created_at, l.id;
$$;
revoke execute on function public.list_my_locations() from public, anon;
grant execute on function public.list_my_locations() to authenticated;
-- 6. Numbering helpers. Internal: nobody calls them directly.
create or replace function public.financial_year_label(p_day date, p_start_month int)
returns text
language sql
immutable
set search_path = ''
as $$
  select case
    when p_start_month = 1 then extract(year from p_day)::int::text
    else (case when extract(month from p_day) >= p_start_month then extract(year from p_day)::int else extract(year from p_day)::int - 1 end)::text
         || '-' || lpad((((case when extract(month from p_day) >= p_start_month then extract(year from p_day)::int else extract(year from p_day)::int - 1 end) + 1) % 100)::text, 2, '0')
  end;
$$;
revoke execute on function public.financial_year_label(date, int) from public, anon;
grant execute on function public.financial_year_label(date, int) to authenticated;
-- Takes the next number of a series, creating the series on first use. The first letters of the location name make
-- the prefix. If another location already holds that prefix this year, a digit is added, so numbers stay unique.
create or replace function public.take_bill_number(p_tenant uuid, p_location uuid, p_fy text)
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
     where s.tenant_id = p_tenant and s.location_id = p_location and s.financial_year = p_fy and s.doc_type = 'invoice'
  ) then
    select coalesce(nullif(upper(string_agg(left(w, 1), '')), ''), 'INV')
      into v_base
      from regexp_split_to_table((select l.name from public.locations as l where l.id = p_location), '[^A-Za-z0-9]+') as w
     where w <> '';
    v_base := left(v_base, 4);
    v_prefix := v_base;
    while exists (
      select 1 from public.invoice_series as s
       where s.tenant_id = p_tenant and s.financial_year = p_fy and s.doc_type = 'invoice' and s.prefix = v_prefix
    ) loop
      v_try := v_try + 1;
      v_prefix := v_base || v_try::text;
    end loop;
    insert into public.invoice_series (tenant_id, location_id, financial_year, doc_type, prefix)
    values (p_tenant, p_location, p_fy, 'invoice', v_prefix)
    on conflict do nothing;
  end if;
  update public.invoice_series as s
     set next_number = s.next_number + 1
   where s.tenant_id = p_tenant and s.location_id = p_location and s.financial_year = p_fy and s.doc_type = 'invoice'
  returning s.prefix, s.next_number - 1 into v_prefix, v_n;
  return v_prefix || '/' || p_fy || '/' || lpad(v_n::text, 5, '0');
end;
$$;
revoke execute on function public.take_bill_number(uuid, uuid, text) from public, anon, authenticated;
-- 7. Making a bill. One transaction. p_lines: [{"variant_id": uuid, "quantity": n, "discount": n}], each variant once.
--    p_payments: [{"mode": "cash|card|upi|bank", "amount": n, "reference": text}]. Whatever is not paid is on credit
--    and needs a customer. Asking again with the same request id returns the bill already made.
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
  if v_tenant is null or not public.has_permission('bills.create') then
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
  v_number := public.take_bill_number(v_tenant, p_location_id, v_fy);
  insert into public.bills (tenant_id, location_id, number, party_id, request_id, created_by)
  values (v_tenant, p_location_id, v_number, p_party_id, p_request_id, auth.uid())
  returning id into v_bill;
  -- Pass 2: price every line from the database, apply the discount, take the stock.
  for r in
    select (e.value ->> 'variant_id')::uuid as variant_id, (e.value ->> 'quantity')::numeric as quantity,
           round(coalesce((e.value ->> 'discount')::numeric, 0), 2) as discount, e.ord::int as line_no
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
    v_price := v_pay.price;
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
      if not v_apply then
        raise exception 'You are not allowed to give discounts.';
      end if;
      if not v_override and v_disc * 100 > v_gross * v_cap then
        raise exception 'The discount on % is above your limit of % percent.', v_pay.product_name, v_cap;
      end if;
    end if;
    v_tax := round((v_gross - v_disc) * v_pay.tax_rate_pct / 100, 2);
    insert into public.bill_items (
      tenant_id, bill_id, line_no, variant_id, product_name, variant_name, unit_symbol, quantity, unit_price,
      line_gross, line_discount, tax_rate_pct, line_tax, line_total, unit_cost
    ) values (
      v_tenant, v_bill, r.line_no, r.variant_id, v_pay.product_name, v_pay.variant_name, v_pay.unit_symbol, r.quantity,
      v_price, v_gross, v_disc, v_pay.tax_rate_pct, v_tax, v_gross - v_disc + v_tax, v_pay.buy_price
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
revoke execute on function public.create_bill(uuid, uuid, uuid, jsonb, jsonb) from public, anon;
grant execute on function public.create_bill(uuid, uuid, uuid, jsonb, jsonb) to authenticated;
-- 8. Voiding. The number stays, the stock comes back.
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
-- 9. Reading. Both run with the caller's rights, so row level security limits them to their locations.
create or replace function public.list_bills(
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
  location_name text,
  party_name text,
  item_count bigint,
  grand_total numeric,
  paid_total numeric,
  balance numeric,
  total_count bigint,
  range_total numeric,
  range_balance numeric
)
language sql
stable
set search_path = ''
as $$
  with tz as (select coalesce(public.current_tenant_timezone(), 'UTC') as name)
  select b.id, b.number, b.created_at, b.status, l.name, p.name,
         (select count(*) from public.bill_items as i where i.bill_id = b.id),
         b.grand_total, b.paid_total, b.balance, count(*) over (),
         coalesce(sum(b.grand_total) filter (where b.status = 'final') over (), 0),
         coalesce(sum(b.balance) filter (where b.status = 'final') over (), 0)
    from public.bills as b
    join public.locations as l on l.id = b.location_id
    left join public.parties as p on p.id = b.party_id
    cross join tz
   where (coalesce(p_status, 'all') = 'all' or b.status = p_status)
     and (p_from is null or (b.created_at at time zone tz.name)::date >= p_from)
     and (p_to is null or (b.created_at at time zone tz.name)::date <= p_to)
     and (btrim(coalesce(p_search, '')) = ''
          or b.number ilike '%' || btrim(p_search) || '%'
          or p.name ilike '%' || btrim(p_search) || '%')
   order by b.created_at desc, b.id
   limit greatest(1, least(coalesce(p_limit, 25), 200))
  offset greatest(0, coalesce(p_offset, 0));
$$;
revoke execute on function public.list_bills(text, text, date, date, int, int) from public, anon;
grant execute on function public.list_bills(text, text, date, date, int, int) to authenticated;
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
  where b.id = p_bill_id;
$$;
revoke execute on function public.get_bill(uuid) from public, anon;
grant execute on function public.get_bill(uuid) to authenticated;
