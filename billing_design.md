# Billing: design note for slices 1 and 2 (parties and counter bills)

Status: draft for review. Nothing here is built yet. It builds on `hld_and_lld.md` section E and corrects it where the
current schema differs. Open decisions are marked **[decide]** with a default.

## Scope

| Slice | What ships |
|---|---|
| 1. Parties | Customers, contractors and suppliers: table, RPCs, a People-style page. |
| 2. Counter bills | Create a bill, deduct stock, number it, take payment, void it, print it. Bill list and detail pages. |
| 3 (next) | Dashboard sales widgets replace the `soon-*` placeholders. |
| Later | Quotations and the hidden referral flow, then Khata (credit ledger) and receipts. |

Out of scope here: purchases and receiving stock, quotations, referral fees, credit ledger, returns beyond voiding.

## What the current schema changes in the LLD

- Stock is per **variant** and location (`stock_levels`), so bill lines reference `variant_id`, not `product_id`.
- A variant has one unit. v1 sells in the variant's own unit. There is no inline unit switcher, because the stock
  functions do not convert units. **[decide]** default: no conversions in v1.
- Prices live on the variant: `selling_price`, `wholesale_price`, and `sale_price` when `on_sale`. Cost is
  `buy_price`, hidden by a column grant and readable only through a permission-checked function.
- `stock_movements.reason` already allows `sale`. It has no reason for undoing a sale, so slice 2 adds `sale_void`.
- There is no `parties`, `bills` or tax column yet.

## Slice 1: parties

`parties`: `id`, `tenant_id`, `name`, `phone`, `email`, `gstin`, `address`, `city`, `notes`, `is_customer`,
`is_contractor`, `is_supplier`, `is_active`, audit columns. Unique `(tenant_id, id)`. One person can hold several
flags, because a contractor is often also a customer. Phone is not unique: shops share numbers.

- Permission: `parties.manage` (exists). Reading parties needs `parties.manage`, `bills.create` or `quotes.create`.
- RPC `save_party` mirrors `save_variant` (validates, trims, one place for the rules). No direct table writes.
- Page: list with search and filter by kind, add and edit dialog, deactivate instead of delete. Nav group "Sales".
- A walk-in customer needs no party. Credit sales will need one.

## Slice 2: counter bills

### Tables

- `bills`: `id`, `tenant_id`, `location_id`, `number`, `doc_type` (`invoice`), `status` (`final`, `voided`),
  `party_id` null, `request_id`, `subtotal`, `discount_total`, `tax_total`, `grand_total`, `paid_total`, `balance`,
  `created_by/at`, `voided_by/at/reason`.
  Unique `(tenant_id, number)` and `(tenant_id, request_id)`.
- `bill_items`: `bill_id`, `variant_id`, snapshots of product name, variant name and unit symbol (names change later),
  `quantity`, `unit_price`, `line_discount`, `tax_rate_pct`, `line_total`, and `unit_cost`. The cost snapshot is needed
  for margin reports and cannot be rebuilt later. It gets the same column-level hiding as `buy_price`.
- `bill_payments`: `bill_id`, `mode` (`cash`, `card`, `upi`, `bank`), `amount`, `reference`. Credit is not a mode here.
  It is the unpaid `balance`, and the party's outstanding is the sum of balances until Khata exists.
- `invoice_series`: `(tenant_id, location_id, financial_year, doc_type)`, `prefix`, `next_number`. The row is created on
  first use under a lock. This follows the decided "separate series per location, financial year and document type".
- `stock_movements` gets `bill_id` (nullable) so every sale links to its bill.
- `product_variants.tax_rate_pct` (default 0) and `tenants.gstin`, `tenants.fy_start_month` (default 4).

### Numbering

`{prefix}{financial year}/{number, 5 digits}`, for example `MS/2026-27/00001`. The prefix defaults from the location
name and is editable. Numbers are gap-free per series and a voided bill keeps its number. Without a location part the
format would collide across locations under the unique `(tenant_id, number)` rule. **[decide]** confirm the format.

### `create_bill` (one transaction, `security definer`, checks everything itself)

Input: `request_id`, `location_id`, optional `party_id`, lines `[{variant_id, quantity, discount}]`, payments.

1. Needs `bills.create` and `has_location_access(location_id)`. Location must be active.
2. A repeated `request_id` returns the existing bill, so a double tap or retry never double-sells.
3. **Prices come from the database, never from the client.** The client sends variant, quantity and discount only.
   Price is `sale_price` when `on_sale`, else `selling_price`. **[decide]** default: no price editing at the counter.
4. Discount must stay within the role's cap. New column `roles.max_discount_pct` (default 0). Going beyond it needs
   `discounts.override`. Admin holds both permissions.
5. Lock the `stock_levels` rows (`for update`, ordered by id to avoid deadlocks). If any line exceeds what the location
   holds, the whole bill fails with a message naming the items. Overselling is not allowed. **[decide]** default: block.
6. Lock the series row, take the next number, insert bill, items and payments, insert one `sale` movement per line,
   decrease `stock_levels`.
7. Credit needs a party. Payments plus balance must equal the grand total. Overpaying is refused.
8. Tax is exclusive: `line_total = qty × price − discount`, tax added on top at the variant's rate.
   **[decide]** default: tax-exclusive with rate per variant, 0 until set. No HSN codes in v1.
9. Totals are rounded to 2 places per line. No round-off line. **[decide]** default: none.

### `void_bill`

Needs `bills.void`, same location access, status `final`, and a reason. Restores stock with `sale_void` movements and
sets status `voided`. The number stays. A sale that was part-paid by credit is voided in full. Returns of single lines
come later as credit notes.

### Reading

- New permission `bills.view`, granted to Admin, Store Manager, Billing, Accountant and Auditor. Rows are limited by
  location access. `unit_cost` is never in a plain select.
- RPCs `list_bills` (search, date range, status, paging) and `get_bill` (header, lines, payments). Cost shown only
  with `products.cost.view`.

### Screens

- **New bill** (counter): search a variant by name or code, add lines with quantity and a discount field, optional
  party, payment split, Save. Large touch targets, keyboard-friendly (type code, Enter, quantity, Enter).
- **Bills**: list with filters, status chips, totals for the filtered range.
- **Bill**: read view with Print and Void. Print uses browser print CSS, one stylesheet for A4 and one for an 80 mm
  receipt, so no PDF library is needed.
- Nav: a "Sales" group with Bills and Parties, using the existing `TENANT_NAV` permission rules.

## Slice 3: dashboard

New read functions `sales_summary(range)` and `top_products(range, limit)`, scoped by location access. They feed the
sales gauge, today's takings, bill count, credit outstanding and top products. The `soon-*` widgets in
`dashboard-layout.ts` are replaced. A sales target needs a setting (`tenants` or a settings table), which the mockup's
gauge implies. **[decide]** default: gauge hidden until a target is set.

## Checks

- SQL (`billing_checks.sql`): stock deducted and movements written, insufficient stock rolls the whole bill back,
  repeated `request_id` returns the same bill, discount cap and override, numbering gap-free per series and separate
  per location and financial year, credit needs a party, void restores stock and keeps the number, location scoping,
  cost never readable without `products.cost.view`, anon denied. Each group gets a mutation check.
- Angular specs for the services, the bill form (totals, validation, double-submit) and the list.
- Browser check of the counter flow at phone and desktop widths, light and dark.

## Build order

1. Parties: migration, checks, page. 2. Billing migration and checks. 3. Bill service and New bill screen.
4. Bills list, detail, print and void. 5. Dashboard widgets. Each step is reviewable and committed on its own.

## Decisions I need

1. Confirm the number format (location prefix, financial year, 5 digits).
2. Tax in slice 2 (exclusive, per-variant rate) or leave all tax for later?
3. Block selling more than the stock on hand, or allow it and let stock go negative? (`stock_levels` forbids negative
   today, so allowing it means a schema change.)
4. No price editing at the counter, only discounts within a role cap. Agree?

## Quotations (built after slice 3)

Migration `20270108000000_quotes.sql`, checks in `supabase/tests/quotes_checks.sql`.

- **Flow:** a salesperson makes a quotation (`quotes.create`), an approver approves or rejects it (`quotes.approve`), billing
  turns an approved one into a bill (`bills.create`). The person who made it, or an approver, can cancel it before it is billed.
- **Pricing:** the same rules as a bill. Prices come from the catalogue, discounts stay within the role's limit unless the
  person holds `discounts.override`, and a price sent by a client is ignored. A quotation holds no stock.
- **Billing a quotation** keeps the quoted prices, tax rates and discounts, even if the catalogue changed since, and checks
  stock only at that moment. The bill links back to the quotation, and a quotation can be billed once.
- **Numbering:** its own series, prefixed Q (`QMS/2026-27/00001`), separate from tax invoices.
- **Expiry:** valid for 1 to 90 days (default 7). A pending or approved quotation past its date shows as expired and can
  no longer be approved or billed.
- **Refactor:** `create_bill` now calls an internal `_make_bill` (no client access), which `bill_from_quote` also uses.
- **Not built:** hidden referral fees, reminders before expiry, returns of a billed quotation.

## Khata (built after quotations)
Migration `20270109000000_khata.sql`, checks in `supabase/tests/khata_checks.sql`.
- **What is owed:** a customer's open bill balances plus a per-customer opening balance (credit from before the app).
- **Collecting:** `collect_payment` is applied oldest first (opening balance, then bills by date), or to one chosen bill.
  It cannot exceed what is owed. Bills' `paid_total` and `balance` are updated, so every other screen stays right.
- **Voiding:** `void_collection` reverses a collection. A bill with standing collections cannot be voided.
- **Visibility:** `get_party_credit` is `security definer` with explicit tenant, permission and location filters, so a
  collection made at another location still counts against a bill the caller can see.
- **Permissions:** `khata.view` to read, `khata.collect` to collect.
- **Not built:** advance balances, age buckets, reminders, opening balances from Contacts or Excel import.

## Returns and credit notes (built after Khata)
Migration `20270114000000_returns.sql`, checks in `supabase/tests/returns_checks.sql`.
- **Who:** people who may void bills (`bills.void`). Reading follows `bills.view`, `bills.create` and `bills.void`, limited to the person's locations.
- **What a return is:** items taken back against one bill, in whole or part. Each item is worth its share of the line (price after discount, plus tax). The last part of a line takes what is left, so all returns on a bill add up to the bill exactly.
- **Money:** the value first cancels what the customer still owes on that bill (`applied_amount`). Anything beyond that is refunded (`refund_amount`) by cash, UPI, card or bank. Bills keep `paid + balance + returned - refunded = total`.
- **Stock:** items go back to the bill's location as `sale_return` movements, unless a line is marked as not restocked (damaged goods).
- **Numbers:** own series, prefixed C (`CMS/2026-27/00001`).
- **Sales figures:** sales today, the sales chart, top products and the monthly target subtract returns on the day the return was made.
- **Final:** a credit note cannot be changed or undone, and a bill with one cannot be voided.
- **Not built:** store credit, an advance balance, returns without a bill, a returns report by reason.

## Hidden referral fees (built after returns)
Migration `20270115000000_referrals.sql`, checks in `supabase/tests/referrals_checks.sql`.
- **Where it enters:** only on a quotation that is waiting for approval, set by `referrals.manage` (`set_quote_referral`). Billing cannot enter a markup on a bill.
- **Markup:** an amount added to each unit price (at most the price). The quotation's prices, tax and totals are worked out again from the catalogue price, so a second edit never stacks on the first. Every printed page shows only the final price.
- **Hidden:** `quote_items.markup_unit`, `bill_items.markup_unit` and `quotes.referrer_party_id` are not readable by clients. `get_quote` returns a `referral` block only to people with `referrals.view` or `referrals.manage` (through the definer function `quote_referral`). `get_bill` and `get_credit_note` never carry it.
- **Owed:** billing the quotation copies the markup onto the bill lines and adds one row to `referral_ledger` (markup times quantity). `pay_referral` pays the oldest bills first and never more than is owed.
- **Void and return:** voiding a bill cancels an unpaid fee and is refused once any of it was paid. A return takes the markup of the returned items off what is owed.
- **Screens:** quotation page panel, Sales > Referrals (contractors and what is owed), a contractor page with fees by bill and payouts, and a Referral fees owed card on the dashboard.
- **Not built:** margin-share fees, voiding a payout, tagging by Sales, margin reports.
