-- Foundation part 1: the permission catalog for billing, khata, referrals and margins, and the role seeds that use it.
-- Depends on 20261230000000_locations_and_stock.sql.
--
-- New tenants get seven roles: Admin (locked, every permission) and Store Manager, Billing, Sales, Warehouse,
-- Accountant, Auditor. Purchase is deferred. Manager and Staff are no longer seeded. Existing tenants keep the
-- roles they have (no backfill of seeds); only their Admin role gains the new permissions, so it still holds all of them.

-- 1. The new permission keys. Keys keep the dot form used by the rest of the catalog.
insert into public.permissions (code, group_name, description, sort_order) values
  ('bills.create', 'Billing', 'Create bills at the counter.', 9),
  ('bills.void', 'Billing', 'Void a bill or take back its goods.', 10),
  ('discounts.apply', 'Billing', 'Apply a discount to a bill or quotation.', 11),
  ('discounts.override', 'Billing', 'Go beyond the discount a role may apply.', 12),
  ('quotes.create', 'Sales', 'Create quotations.', 13),
  ('quotes.approve', 'Sales', 'Approve quotations so they can be billed.', 14),
  ('parties.manage', 'Parties', 'Add and edit customers, contractors and suppliers.', 15),
  ('khata.view', 'Khata', 'See party credit balances and their ledger.', 16),
  ('khata.collect', 'Khata', 'Record a credit collection against a party.', 17),
  ('referrals.view', 'Referrals', 'See referral fees and what is owed.', 18),
  ('referrals.manage', 'Referrals', 'Set and settle referral fees.', 19),
  ('products.cost.view', 'Products', 'See buy prices (cost).', 20),
  ('reports.margin.view', 'Reports', 'See profit and margin reports.', 21)
on conflict (code) do nothing;

-- 2. Admin roles hold every permission, so they get the new keys. Admin is the only system role.
insert into public.role_permissions (tenant_id, role_id, permission_code)
select r.tenant_id, r.id, p.code
  from public.roles as r
  cross join public.permissions as p
 where r.is_system
on conflict do nothing;

-- 3. New tenants. Admin is locked and holds every permission. The other six roles hold the lists below.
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
      ('Accountant', 'products.view'),
      ('Accountant', 'referrals.manage'),
      ('Accountant', 'referrals.view'),
      ('Accountant', 'reports.margin.view'),
      ('Auditor', 'khata.view'),
      ('Auditor', 'products.cost.view'),
      ('Auditor', 'products.view'),
      ('Auditor', 'referrals.view'),
      ('Auditor', 'reports.margin.view'),
      ('Auditor', 'stock.view')
    ) as g (role_name, code) on g.role_name = a.name;
  return new;
end;
$$;
