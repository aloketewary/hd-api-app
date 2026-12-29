# Hardware Store Multi-Tenant SaaS: High-Level Design (HLD) & Low-Level Design (LLD)

**Architecture Baseline:** Multi-tenant SaaS on **Supabase (PostgreSQL + Auth + RLS + Edge Functions + Storage)** with path-based routing (`[platform.com/](https://platform.com/){tenant-slug}/`).

---

# Part 1: High-Level Design (HLD)

## 1. System Objectives
* **Control Plane (Platform App):** SaaS super-admins manage tenants, subscription plans, feature limits, billing status, and global seed templates at `[platform.com/admin/](https://platform.com/admin/)`.
* **Data Plane (Tenant App):** Hardware store tenants run day-to-day operations at `[platform.com/](https://platform.com/){tenant-slug}/` covering configurable units, multi-store/multi-warehouse stock, sales/quotations, billing, and contractor/referral economics.
* **Core Hardware Store Differentiators:**
  1. **Dynamic Unit Conversion:** Bulk-to-loose conversions (`1 kg = 1000 gm`, `1 Box = 10 Packets = 1000 pcs`) usable at purchase, transfer, and billing time.
  2. **Hidden & Visible Price Adjustments:** Separate customer-facing **printed bills** from internal **profit/cost/referral accounting** (e.g., contractor referral fees/commissions baked into the billed price or tracked off-bill without ever appearing on the printed invoice).
  3. **Granular RBAC + Location Scoping:** Roles control both *what* a user can do and *which* store/warehouse they can touch.

---

## 2. Logical Architecture

```
[ Browser / POS / Mobile Scanner ]
         │
         ├── platform.com/admin/*        ──► Platform Control Plane UI
         └── platform.com/{tenant-slug}/* ──► Tenant Workspace UI (Slug Guard + Workspace Context)
                      │
                      ▼
        [ Supabase Gateway / API ]
         ├── Auth (JWT + global users)
         ├── PostgREST (RLS-enforced CRUD)
         ├── Postgres RPC (Atomic Transactions: Billing, Stock, Provisioning)
         ├── Edge Functions (Service Role: Provisioning, Invites, Webhooks, PDF)
         └── Storage ({tenant_id}/invoices/*, {tenant_id}/products/*)
```

* **Isolation Strategy:** Shared Database, shared schema, strict `tenant_id` scoping on every operational table via **Row-Level Security (RLS)** and **composite foreign keys** `(tenant_id, id)`.
* **Data Consistency:** All inventory mutations and invoice numbering happen inside transactional **PostgreSQL RPCs** with row-level locks (`FOR UPDATE`).

---

## 3. Role & Access Matrix (RBAC)

Tenants get a pre-seeded **Admin** role (`is_admin = true`, wildcard privileges) plus recommended default roles that the Admin can clone, rename, or customize. Every user membership can also be scoped to specific **locations** (Store 1, Main Warehouse, or All).

### Suggested Roles
| Role | Primary Responsibility | Location Scope |
| :--- | :--- | :--- |
| **Tenant Admin (Owner)** | Full system control: config, roles, units, pricing, hidden referral fees, profit reports, all locations. | All Locations |
| **Store Manager** | Day-to-day store oversight, approves high discounts/returns, manages store staff shifts, views store reports. | Assigned Store(s) |
| **Billing Person (Cashier)** | Creates final invoices from POS/estimates, accepts split payments, prints thermal/A4 bills, issues basic returns. **Cannot** see purchase cost or hidden referral payouts. | Assigned Store(s) |
| **Sales Person (Counter / Field)** | Creates quotations/estimates, builds customer carts, tags contractors/referrals, checks stock across warehouses. **Cannot** finalize payment, delete bills, or override credit limits. | Assigned Store(s) |
| **Warehouse / Godown Manager** | Receives supplier goods (GRN), approves/dispatches stock transfers to stores, logs damages/adjustments. **Cannot** see pricing, discounts, or customer bills. | Assigned Warehouse(s) |
| **Accountant / Finance** | Manages contractor credit ledger (Khata), settles hidden referral payouts, reconciles tax/GST, views P&L and margin reports. **Cannot** edit stock or delete historical bills. | All Locations |
| **Purchase / Procurement Officer** | Manages suppliers, raises Purchase Orders (POs), negotiates buy rates. | All / Warehouse(s) |
| **Auditor / Read-Only** | Views logs, stock snapshots, and financial reports with zero write access. | All Locations |

### Granular Permission Keys Matrix
| Permission Key | Admin | Store Mgr | Billing | Sales | Warehouse | Accountant |
| :--- | :---: | :---: | :---: | :---: | :---: | :---: |
| `config.units.manage` | ✅ | ❌ | ❌ | ❌ | ❌ | ❌ |
| `config.billing.manage` | ✅ | ❌ | ❌ | ❌ | ❌ | ❌ |
| `roles.manage` | ✅ | ❌ | ❌ | ❌ | ❌ | ❌ |
| `product.view` | ✅ | ✅ | ✅ | ✅ | ✅ (no cost) | ✅ |
| `product.cost.view` | ✅ | ❌ | ❌ | ❌ | ❌ | ✅ |
| `product.create_edit` | ✅ | ✅ | ❌ | ❌ | ❌ | ❌ |
| `quote.create_edit` | ✅ | ✅ | ✅ | ✅ | ❌ | ❌ |
| `bill.create` | ✅ | ✅ | ✅ | ❌ | ❌ | ❌ |
| `bill.discount.apply_basic` | ✅ | ✅ | ✅ (up to limit) | ✅ (quote only) | ❌ | ❌ |
| `bill.discount.override` | ✅ | ✅ | ❌ | ❌ | ❌ | ❌ |
| `bill.extra_charge.visible` | ✅ | ✅ | ✅ | ✅ | ❌ | ❌ |
| `bill.referral_fee.manage` | ✅ | ✅ (configurable) | ❌ | Tag only | ❌ | ✅ (settle) |
| `bill.referral_fee.view` | ✅ | ✅ | ❌ | ❌ | ❌ | ✅ |
| `bill.void_return` | ✅ | ✅ | ❌ | ❌ | ❌ | ❌ |
| `stock.transfer.request` | ✅ | ✅ | ❌ | ❌ | ✅ | ❌ |
| `stock.transfer.approve` | ✅ | ✅ | ❌ | ❌ | ✅ | ❌ |
| `stock.adjust` | ✅ | ❌ | ❌ | ❌ | ✅ (request) | ❌ |
| `ledger.credit.collect` | ✅ | ✅ | ✅ | ❌ | ❌ | ✅ |
| `report.profit_margin.view` | ✅ | ❌ | ❌ | ❌ | ❌ | ✅ |

---

## 4. Discount, Extra Charge & Hidden Referral Fee Engine

Hardware stores frequently deal with **walk-in customers brought by a contractor/electrician/plumber** where the extra margin or referral fee must **never appear on the customer's printed bill**.

### Three Distinct Adjustment Channels

1. **Visible Adjustments (Printed on Bill)**
   * **Line-Item Discount:** Fixed (`₹`) or `%` off a specific SKU (e.g., `5% off Cement`).
   * **Bill-Level Discount:** Overall invoice discount or round-off (e.g., `-₹120` goodwill discount).
   * **Visible Extra Charges:** Transport/loading, cutting charges, packing fees (`+₹350 Loading Charge`).

2. **Hidden / Off-Bill Referral Markup (Added to Unit Price, Hidden on Print)**
   * *Use case:* Customer is quoted `₹1,100` instead of `₹1,000` because the contractor asked for a `₹100` referral fee baked into the bill.
   * **How it works:** On the printed bill, the item simply displays as **`₹1,100`** (no line mentioning "referral" or "commission"). Internally, the system stores:
     * `base_selling_price = ₹1,000`
     * `hidden_markup_amount = ₹100`
     * `billed_unit_price = ₹1,100`
     * Creates an internal payable entry in `referral_ledger` (`beneficiary_id = Contractor`, `amount = ₹100`, `status = PENDING`).

3. **Hidden / Margin-Share Referral Commission (Paid from Store Margin)**
   * *Use case:* Customer pays standard `₹1,000`, and the store agrees to pay the contractor `3%` (`₹30`) out of its own margin.
   * **How it works:** Printed bill shows `₹1,000`. Internal `referral_ledger` records `₹30` payable to the contractor; net profit reports automatically deduct `₹30`.

> **Strict Print Isolation Rule:** The Invoice PDF / Thermal Print serializer **only** reads public columns (`billed_unit_price`, `visible_discount`, `visible_extra_charges`). Hidden markup and `referral_ledger` tables are blocked by RLS from `Billing Person` and never queried by the print template.

---

# Part 2: Low-Level Design (LLD)

## 1. Complete PostgreSQL Schema (Supabase)

### A. Platform Control Plane
```sql
create extension if not exists pgcrypto;

create table public.platform_admins (
  user_id uuid primary key references auth.users(id) on delete cascade,
  created_at timestamptz not null default now()
);

create table public.subscription_plans (
  id uuid primary key default gen_random_uuid(),
  code text unique not null,
  name text not null,
  max_stores int not null default 1,
  max_warehouses int not null default 1,
  max_users int not null default 5,
  monthly_price numeric(12,2) not null default 0,
  features jsonb not null default '{}'::jsonb
);

create table public.tenants (
  id uuid primary key default gen_random_uuid(),
  slug text unique not null check (slug ~ '^[a-z0-9-]+$' and slug not in ('admin','api','auth','login','pricing')),
  name text not null,
  status text not null default 'trial' check (status in ('trial','active','suspended')),
  plan_id uuid not null references public.subscription_plans(id),
  created_at timestamptz not null default now()
);
```

### B. Tenant RBAC, Locations & Parties
```sql
create table public.tenant_roles (
  id uuid primary key default gen_random_uuid(),
  tenant_id uuid not null references public.tenants(id) on delete cascade,
  name text not null,
  is_admin boolean not null default false,
  permissions text[] not null default '{}',
  max_discount_pct numeric(5,2) not null default 0,
  unique (tenant_id, name),
  unique (tenant_id, id)
);

create table public.locations (
  id uuid primary key default gen_random_uuid(),
  tenant_id uuid not null references public.tenants(id) on delete cascade,
  name text not null,
  type text not null check (type in ('STORE','WAREHOUSE')),
  address text,
  parent_warehouse_id uuid,
  is_active boolean not null default true,
  unique (tenant_id, id),
  foreign key (tenant_id, parent_warehouse_id) references public.locations(tenant_id, id)
);

create table public.tenant_memberships (
  id uuid primary key default gen_random_uuid(),
  tenant_id uuid not null references public.tenants(id) on delete cascade,
  user_id uuid not null references auth.users(id) on delete cascade,
  role_id uuid not null,
  all_locations boolean not null default false,
  status text not null default 'active' check (status in ('active','invited','disabled')),
  unique (tenant_id, user_id),
  unique (tenant_id, id),
  foreign key (tenant_id, role_id) references public.tenant_roles(tenant_id, id)
);

create table public.membership_locations (
  tenant_id uuid not null references public.tenants(id) on delete cascade,
  membership_id uuid not null,
  location_id uuid not null,
  primary key (tenant_id, membership_id, location_id),
  foreign key (tenant_id, membership_id) references public.tenant_memberships(tenant_id, id) on delete cascade,
  foreign key (tenant_id, location_id) references public.locations(tenant_id, id) on delete cascade
);

-- Customers, Contractors (Referrers), and Suppliers
create table public.parties (
  id uuid primary key default gen_random_uuid(),
  tenant_id uuid not null references public.tenants(id) on delete cascade,
  name text not null,
  phone text,
  party_type text not null check (party_type in ('CUSTOMER','CONTRACTOR','SUPPLIER')),
  is_referrer boolean not null default false,
  credit_limit numeric(14,2) not null default 0,
  outstanding_balance numeric(14,2) not null default 0,
  default_referral_pct numeric(5,2) not null default 0,
  unique (tenant_id, id)
);
```

### C. Dynamic Units & Product Catalog
```sql
create table public.units (
  id uuid primary key default gen_random_uuid(),
  tenant_id uuid not null references public.tenants(id) on delete cascade,
  name text not null,        -- e.g., Kilogram
  symbol text not null,      -- e.g., kg
  is_base_unit boolean not null default false,
  is_system_default boolean not null default false,
  allow_decimals boolean not null default true,
  unique (tenant_id, symbol),
  unique (tenant_id, id)
);

create table public.unit_conversions (
  id uuid primary key default gen_random_uuid(),
  tenant_id uuid not null references public.tenants(id) on delete cascade,
  from_unit_id uuid not null,
  to_unit_id uuid not null,
  multiplier numeric(18,6) not null check (multiplier > 0), -- 1 kg = 1000 gm
  unique (tenant_id, from_unit_id, to_unit_id),
  foreign key (tenant_id, from_unit_id) references public.units(tenant_id, id),
  foreign key (tenant_id, to_unit_id) references public.units(tenant_id, id)
);

create table public.products (
  id uuid primary key default gen_random_uuid(),
  tenant_id uuid not null references public.tenants(id) on delete cascade,
  sku text not null,
  barcode text,
  name text not null,
  base_unit_id uuid not null,
  hsn_code text,
  tax_rate_pct numeric(5,2) not null default 0,
  cost_price numeric(14,4) not null default 0,
  mrp numeric(14,4) not null default 0,
  selling_price numeric(14,4) not null default 0,
  is_active boolean not null default true,
  unique (tenant_id, sku),
  unique (tenant_id, id),
  foreign key (tenant_id, base_unit_id) references public.units(tenant_id, id)
);

create table public.product_unit_prices (
  id uuid primary key default gen_random_uuid(),
  tenant_id uuid not null references public.tenants(id) on delete cascade,
  product_id uuid not null,
  unit_id uuid not null,
  conversion_to_base numeric(18,6) not null check (conversion_to_base > 0),
  selling_price numeric(14,4) not null,
  unique (tenant_id, product_id, unit_id),
  foreign key (tenant_id, product_id) references public.products(tenant_id, id) on delete cascade,
  foreign key (tenant_id, unit_id) references public.units(tenant_id, id)
);
```

### D. Inventory Ledger & Transfers
```sql
create table public.stock_ledger (
  id uuid primary key default gen_random_uuid(),
  tenant_id uuid not null references public.tenants(id) on delete cascade,
  location_id uuid not null,
  product_id uuid not null,
  qty_change_base numeric(18,6) not null, -- + for GRN/transfer-in, - for sale/transfer-out
  reference_type text not null check (reference_type in ('SALE','RETURN','PURCHASE','TRANSFER_OUT','TRANSFER_IN','ADJUSTMENT')),
  reference_id uuid not null,
  created_by uuid references auth.users(id),
  created_at timestamptz not null default now(),
  foreign key (tenant_id, location_id) references public.locations(tenant_id, id),
  foreign key (tenant_id, product_id) references public.products(tenant_id, id)
);
```

### E. Configurable Billing, Adjustments & Hidden Referral Ledger
```sql
create table public.invoice_sequences (
  tenant_id uuid not null references public.tenants(id) on delete cascade,
  location_id uuid not null,
  prefix text not null default 'INV-',
  next_number bigint not null default 1,
  primary key (tenant_id, location_id),
  foreign key (tenant_id, location_id) references public.locations(tenant_id, id)
);

create table public.bills (
  id uuid primary key default gen_random_uuid(),
  tenant_id uuid not null references public.tenants(id) on delete cascade,
  location_id uuid not null,
  bill_number text not null,
  doc_type text not null default 'INVOICE' check (doc_type in ('QUOTATION','INVOICE','CHALLAN','CREDIT_NOTE')),
  customer_party_id uuid,
  referrer_party_id uuid, -- Hidden from printed bill
  subtotal_printed numeric(14,2) not null,
  visible_discount_total numeric(14,2) not null default 0,
  visible_extra_charges_total numeric(14,2) not null default 0,
  tax_total numeric(14,2) not null default 0,
  grand_total_printed numeric(14,2) not null,
  paid_amount numeric(14,2) not null default 0,
  status text not null default 'FINAL' check (status in ('DRAFT','FINAL','VOIDED')),
  created_by uuid references auth.users(id),
  created_at timestamptz not null default now(),
  unique (tenant_id, bill_number),
  unique (tenant_id, id),
  foreign key (tenant_id, location_id) references public.locations(tenant_id, id),
  foreign key (tenant_id, customer_party_id) references public.parties(tenant_id, id),
  foreign key (tenant_id, referrer_party_id) references public.parties(tenant_id, id)
);

create table public.bill_items (
  id uuid primary key default gen_random_uuid(),
  tenant_id uuid not null references public.tenants(id) on delete cascade,
  bill_id uuid not null,
  product_id uuid not null,
  entered_unit_symbol text not null,
  entered_qty numeric(18,6) not null,
  conversion_factor numeric(18,6) not null,
  deducted_base_qty numeric(18,6) not null,
  printed_unit_price numeric(14,4) not null, -- Includes any baked-in hidden markup
  visible_discount numeric(14,2) not null default 0,
  tax_rate_pct numeric(5,2) not null default 0,
  line_total_printed numeric(14,2) not null,
  foreign key (tenant_id, bill_id) references public.bills(tenant_id, id) on delete cascade,
  foreign key (tenant_id, product_id) references public.products(tenant_id, id)
);

-- Visible extra charges or discounts (printed on invoice)
create table public.bill_adjustments (
  id uuid primary key default gen_random_uuid(),
  tenant_id uuid not null references public.tenants(id) on delete cascade,
  bill_id uuid not null,
  label text not null, -- e.g., "Loading Charge", "Festive Discount"
  adjustment_type text not null check (adjustment_type in ('DISCOUNT','EXTRA_CHARGE')),
  calc_mode text not null check (calc_mode in ('FLAT','PERCENT')),
  amount numeric(14,2) not null,
  is_visible_on_bill boolean not null default true,
  foreign key (tenant_id, bill_id) references public.bills(tenant_id, id) on delete cascade
);

-- Strict internal ledger: hidden from Billing Person & Print PDF
create table public.referral_ledger (
  id uuid primary key default gen_random_uuid(),
  tenant_id uuid not null references public.tenants(id) on delete cascade,
  bill_id uuid not null,
  beneficiary_party_id uuid not null,
  fee_mode text not null check (fee_mode in ('BAKED_INTO_PRICE','MARGIN_SHARE')),
  calculated_amount numeric(14,2) not null,
  settled_amount numeric(14,2) not null default 0,
  status text not null default 'PENDING' check (status in ('PENDING','PARTIAL','SETTLED','CANCELLED')),
  notes text,
  created_at timestamptz not null default now(),
  foreign key (tenant_id, bill_id) references public.bills(tenant_id, id) on delete cascade,
  foreign key (tenant_id, beneficiary_party_id) references public.parties(tenant_id, id)
);
```

---

## 2. RLS Security Rules for Sensitive Financial Data

Using the `has_tenant_permission(tenant_id, perm)` helper from the architecture baseline:

```sql
alter table public.referral_ledger enable row level security;

-- Only Admin, Store Manager (if granted), or Accountant can view hidden referral fees
create policy "referral_ledger_select"
on public.referral_ledger
for select
using (public.has_tenant_permission(tenant_id, 'bill.referral_fee.view'));

create policy "referral_ledger_write"
on public.referral_ledger
for all
using (public.has_tenant_permission(tenant_id, 'bill.referral_fee.manage'))
with check (public.has_tenant_permission(tenant_id, 'bill.referral_fee.manage'));
```

---

## 3. Core Transactional Flows (Sequence Logic)

### Flow 1: Tenant Provisioning (`provision_tenant` Edge Function / RPC)
1. Platform Admin submits Tenant Name, Slug, Plan ID, and Owner Email.
2. Validate slug is not reserved (`admin`, `api`, `auth`, `login`, `pricing`).
3. Insert `tenants` row.
4. Seed default `tenant_roles` (`Admin`, `Store Manager`, `Billing Person`, `Sales Person`, `Warehouse Manager`, `Accountant`).
5. Seed 5 default `units` (`pcs`, `kg`, `gm`, `m`, `box`) and `unit_conversions` (`1 kg -> 1000 gm`).
6. Seed default `locations` (`Main Warehouse` + `Main Store`) and `invoice_sequences`.
7. Invite Owner email via Supabase Auth and link `tenant_memberships` with `Admin` role (`all_locations = true`).

### Flow 2: Checkout with Hidden Referral Markup (`create_bill_tx` RPC)
1. Authenticate caller and verify `has_tenant_permission(p_tenant_id, 'bill.create')` + location access.
2. Lock `invoice_sequences` row (`FOR UPDATE`) and generate `bill_number`.
3. For each item:
   * Resolve `conversion_factor` from `product_unit_prices` / `unit_conversions`.
   * Calculate `deducted_base_qty = entered_qty * conversion_factor`.
   * If a **hidden markup** (`BAKED_INTO_PRICE`) is supplied, require `bill.referral_fee.manage` or read from a pre-approved quotation, add it into `printed_unit_price`, and keep the customer print completely clean.
4. Insert `bills`, `bill_items`, and visible `bill_adjustments`.
5. Insert negative `stock_ledger` entries (`qty_change_base = -deducted_base_qty`).
6. If `referrer_party_id` is present and fee > 0, insert a `PENDING` row into `referral_ledger`.
7. Update `parties.outstanding_balance` if payment includes Credit.
8. Return **only the public printed bill payload** (excluding `referral_ledger` details for non-privileged roles).

---

## 4. Phased Implementation Checklist

* **Sprint 1 — Control Plane & Multi-Tenancy:**
  * Run SQL migration for `platform_admins`, `subscription_plans`, `tenants`, `tenant_roles`, `tenant_memberships`.
  * Build `is_tenant_member()`, `has_tenant_permission()`, and `has_location_access()` SQL helpers.
  * Build `provision_tenant` Edge Function + `[platform.com/admin/](https://platform.com/admin/)` UI.
* **Sprint 2 — Configurable Units, Locations & Catalog:**
  * Implement `units`, `unit_conversions` (with cycle-check trigger), `locations`, and `products`.
  * Build Tenant Admin config screens and RBAC role editor.
* **Sprint 3 — Inventory Ledger & Warehouse Transfers:**
  * Implement `stock_ledger` view (`current_stock_by_location`), Purchase/GRN entry, and Warehouse → Store transfer RPCs.
* **Sprint 4 — POS, Quotes & Hidden Referral Engine:**
  * Build Sales quotation flow (with optional contractor/referrer tagging).
  * Build Billing POS (`create_bill_tx` RPC) with inline unit switcher, visible discounts/extra charges, and split payments.
  * Build Thermal 80mm / A4 PDF print templates strictly excluding hidden referral tables.
* **Sprint 5 — Accountant & Owner Views:**
  * Build Party Credit Ledger (Khata), Referral Payout Settlement screen, and Profit Margin report (gross revenue minus COGS minus settled/pending referral fees).
  * Run cross-tenant RLS isolation tests and decimal precision unit-conversion tests.