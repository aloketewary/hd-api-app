# TODO

Things deliberately left for later. Each item says why it is not done yet.

## Public pages
- [ ] **P1: set the real contact email.** `CONTACT_EMAIL` in `src/environments/environment.ts` and `environment.prod.ts` is the placeholder
  `hello@hardwaredash.example`. It is shown on /contact and is where the form's email goes.
- [ ] **P1: legal review of /privacy and /terms.** Both describe what the app does today in plain words. Have them checked against the
  law that applies to your shops (data protection, tax, consumer terms) before launch. They carry no company name, address or date yet.
- [ ] **Apply the reserved-words migration.** `supabase/migrations/20270123000000_reserve_public_page_slugs.sql` stops a workspace from taking
  /about, /contact, /privacy or /terms. Check first that no existing workspace already uses one of those addresses.
- [ ] **The contact form opens the visitor's mail app** (mailto:). There is no inbox in the product yet. A stored form with a platform
  inbox would need a table, an insert-only policy and a platform page.

## Product
- [ ] **Stock movements.** Stock is a plain number on each variant today. Selling, receiving and adjusting stock, with a history, comes later.
- [ ] **Resend invitation.** An invited person who lost the email cannot get a new link from the app yet. (Supabase Auth can resend it.)
- [ ] **Tenant admin: delete a user.** People can be disabled but not deleted, because deleting needs the service key (an Edge Function).
- [ ] **Translations.** The app is English only. The legacy app had an i18n layer (`legacy/src/assets/i18n`).
- [x] **Self-service profile.** Done: /home/profile (name via `update_my_profile`, password after checking the current one). Email and role stay admin-managed.
- [ ] **Forgot password.** The sign-in page has no reset link.

## Billing
- [ ] **Apply the billing migrations on the real project and run `supabase/tests/smoke_checks.sql`.** Migrations `20270102000000_dashboard_metrics.sql` to `20270115000000_referrals.sql`. The other check files only pass on an empty database, so they run through `scripts/sql-checks.sh`, not on the real project.
- [x] **Discount limit per role in the UI.** Done on the Roles page (shown for roles that can apply discounts). Seeded limits: Billing 5, Sales 5, Store Manager 20 (the Store Manager role also holds `discounts.override`, so its limit does not bind).
- [x] **Tax rate on a product.** Done: a Tax (%) field on the Products form. The Excel import reads a "Tax %" column too (migration `20270112000000_import_tax_rate.sql`); a blank cell means 0.
- [x] **Workspace billing settings in the UI.** Done: Workspace > Billing (GST number, financial year start, time zone).
- [x] **Editable bill number prefix.** Done: Locations > Edit > Bill number prefix (migration `20270111000000_bill_prefix.sql`). A change applies at once to a series that has issued nothing; otherwise from the next financial year.
- [ ] **Cost on bills for margin reports.** `bill_items.unit_cost` is stored and hidden from clients. A permission-checked reader (for `products.cost.view`) comes with the margin report.
- [x] **Shop name and GSTIN on the printed bill and quotation.** Done: `get_bill` and `get_quote` return the workspace name and GSTIN (migration `20270110000000_workspace_on_documents.sql`).
- [ ] **Bill dates in the workspace time zone.** Dates on the bill pages use the browser's time zone. The database uses `tenants.timezone` for numbering and for "today".
- [ ] **Check printing on a real printer.** A4 and 80 mm output was checked only with the browser's print emulation.
- [x] **Quotations.** Done: make, approve, reject, cancel, expire and bill them (Sales > New quotation, Quotations). Migration `20270108000000_quotes.sql`, checks in `quotes_checks.sql`.
- [ ] **Quotation follow-ups.** (1) Voiding a bill made from a quotation leaves the quotation billed, so a new quotation is needed. (2) Hidden referral fees are built (see Referrals below). (3) A person who holds `quotes.approve` can approve their own quotation. (4) No reminder before a quotation expires. (5) The printed quotation has no terms text. (6) A quotation can only be for a customer, not a contractor-only contact.
- [x] **Khata (customer credit).** Done: Sales > Credit lists who owes what, a customer page has the statement, opening balance and Collect payment (oldest first, or one bill). Migration `20270109000000_khata.sql`, checks in `khata_checks.sql`.
- [ ] **Khata follow-ups.** (1) Opening balances are set only on the customer's credit page, not from Contacts or the Excel import. (2) No age buckets or reminders for old credit. (3) A collection cannot exceed what is owed, so there is no advance or overpayment balance. (4) A bill with standing collections cannot be voided until those collections are voided.
- [x] **Returns and credit notes.** Done: Bill > Return items (needs `bills.void`), Sales > Returns lists credit notes. A return first cancels what the customer still owes on the bill, then refunds the rest. Items go back on the shelf unless unticked. Sales figures are net of returns on the day of the return. Migration `20270114000000_returns.sql`, checks in `returns_checks.sql`.
- [ ] **Returns follow-ups.** (1) A return cannot be undone, and a bill with a return cannot be voided: fix a wrong return by selling again. (2) No store credit or advance balance: a return bigger than the credit owed is always refunded. (3) Returns have no separate permission (they use `bills.void`). (4) No reason list or report of returns by reason. (5) The bill's own number series is not shown on the credit note PDF beyond the printed sheet. (6) Margin reports must subtract the cost of restocked returns when they are built.
- [x] **Hidden referral fees.** Done: on a quotation waiting for approval, a person with `referrals.manage` picks the contractor and a markup per unit. The markup is added to the item prices, so the quotation, bill and credit note show only the final price. Billing the quotation makes the fee owed (`referral_ledger`); Sales > Referrals lists what is owed and records payouts, oldest bill first. Migration `20270115000000_referrals.sql`, checks in `referrals_checks.sql`.
- [ ] **Referral follow-ups.** (1) Only the markup mode is built, not a share of margin paid from the store's pocket. (2) A payout cannot be voided or corrected. (3) A Sales person cannot tag a contractor ("tag only"); only `referrals.manage` sets it. (4) Margin reports must subtract the fee. (5) A bill with a paid fee cannot be voided, and a return after a payout can leave the contractor overpaid (shown on their page). (6) A markup can be at most the item price. (7) The same person may set the fee and approve the quotation.

## Dashboard
- [x] **Sales widgets.** Done: sales today, credit, a daily sales chart and top products on the Overview, Counter and Finance dashboards.
- [x] **Sales target gauge.** Done: Workspace > Billing has a Monthly sales target; the Overview and Finance dashboards show a gauge with pace (migration `20270113000000_sales_target.sql`). People limited to some locations do not see it, because the target is for the whole workspace.
- [ ] **Pending orders on the dashboard.** The mockup shows "Pending orders". There are no orders yet, only finished bills. This needs quotations or order status.
- [ ] **Margins widget.** `soon-finance` (profit margins) still shows text only, for people with `reports.margin.view`. Search `TODO(margins)` in `dashboard-layout.ts`. The referral fees owed card is built.
- [ ] **Credit collected today.** Collections now exist (`party_collections`), but the dashboard has no "collected today" figure yet.
- [ ] **Currency.** Dashboard amounts show no currency symbol because a workspace has no currency setting. Add one, then format with it in `widgets/format.ts`.
- [ ] **Month-on-month change.** KPI cards show "added in the last 30 days" only for products. Stock value and low-stock trends need a daily snapshot table.
- [ ] **Per-role dashboard layouts.** Layouts are fixed in code. Add a `dashboard_layouts` table (tenant, role, ordered widget ids), edited by an admin from a Roles-style page. Without a row, the defaults in `dashboard-layout.ts` apply.
- [ ] **Widget builder.** After per-role layouts: let an admin build a widget by picking a metric, a grouping and a chart type from a whitelist of server-side metrics. Each metric is an RPC that checks permissions and location scope. No free-form SQL.
- [ ] **Run the dashboard migration on the real project.** `20270102000000_dashboard_metrics.sql` and `supabase/tests/dashboard_checks.sql` ran only on a local Postgres with stubs.
- [ ] **Look at the dashboard with real data in a browser.** It was checked with a faked session and stubbed answers (Admin at desktop, tablet and mobile in light and dark; Billing at desktop only). Check Warehouse, Sales and Finance layouts, a very wide screen, and a workspace with no stock.
- [ ] **Opening-stock spike on the chart.** Opening stock backfilled when locations were added shows as one large "stock in" bar in that month. Decide whether to leave `opening` rows out of the chart.
- [ ] **Compact number suffix.** Large amounts use the browser's compact format (`1.2m`, `880.1k`), which is lowercase in some locales and ambiguous. Consider a fixed K/M/L format per workspace.
- [ ] **Activity page.** The Account panel shows the latest 5 stock changes with no "See all" link. Build a full, filterable list from `recent_stock_activity` (with paging), link it from the panel and add it to `TENANT_NAV`.
- [ ] **Header tabs.** The mockup has top tabs (Activity, Account, Payment, Reports). They are left out because those pages do not exist. Revisit when there are three or more top-level pages.
- [ ] **Alerts badge counts variants.** The bell and avatar badge add out-of-stock and low-stock variants (can read 99+). Decide whether a count of items that need action is the right number, and add a real notifications source (orders, expiry) when billing exists.
- [ ] **Weekly range on the chart.** The mockup's selector says Monthly. Ours offers 6, 12 and 24 months. Weekly needs a new series function.
- [ ] **Expiring soon alert.** The mockup has it, but products have no expiry date yet.

## Platform
- [ ] **Delete or archive a workspace.** Suspending exists. Deleting removes all of a tenant's data, so it should be a deliberate procedure, not a button.
- [ ] **Per-tenant export.** Supabase backups cover the whole project, so restoring one workspace is manual work.

- [ ] **Enforce the plan's user limit.** `plans.max_users` is shown on Subscriptions (with an "Over limit" count) but `create-user` does not refuse a user past the limit. Decide whether to block or only warn.
- [ ] **Expire trials by itself.** A trial past `trial_ends_at` is shown as "Trial expired" but the stored status stays `trialing` until a platform admin changes it.
- [ ] **Billing.** Subscriptions only record the plan, state, dates and a note. No payment provider is connected. The seeded plans (trial 5 users, standard 25, unlimited) are placeholders; edit `public.plans` in SQL.
- [ ] **Platform audit log.** Nothing records who suspended a workspace, changed a subscription or added a platform admin. A log page would be the next sidebar item.
- [ ] **Delete a removed platform admin's account.** Removing an admin only takes away platform access; their sign-in account stays (deleting it needs the service key, so an Edge Function). An invited admin who never signs in also stays in the list as "Invited", and there is no resend or cancel yet.
## Validation
- [ ] **Apply `20270124000000_validation_rules.sql` on the real project and redeploy the Edge Functions.** The functions now import `supabase/functions/_shared/validation.ts`, so `supabase functions deploy` must run again for `create-tenant`, `create-user` and `create-platform-admin`. They have not been run against a real project (no Deno here); `scripts/edge-validation.test.mjs` covers the shared rules under Node.
- [ ] **Clean old data, then validate two constraints.** `parties_phone_format` and `product_variants_sale_within_selling` are `NOT VALID`: old rows that break them stay, but editing such a row is refused until it is fixed. Find them with `select * from parties where phone is not null and not public.is_valid_indian_phone(phone)` and `select * from product_variants where on_sale and sale_price > selling_price`, then `alter table ... validate constraint ...`.
- [ ] **Business phone is not checked in the database.** It is stored as a workspace preference, so only the Business settings form checks it.
- [ ] **Phase 5.** Browser pass over the forms that changed (Products, Contacts, Stock, Business settings, Subscription dialog).
## Checks not run yet
- [ ] The Edge Functions (`supabase/functions`, including `create-platform-admin`) have not been run against a real project.
- [ ] `supabase/tests/tenant_checks.sql` ran against a local Postgres with stand-ins for Supabase auth and storage, not against a real project.
- [ ] No page has been looked at in a browser. Check the landing page, both logins, Products, Roles and Branding on a phone width too.
