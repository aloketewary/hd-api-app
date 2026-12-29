# TODO

Things deliberately left for later. Each item says why it is not done yet.

## Landing page
- [ ] **P2: real hero image.** The landing page shows animated placeholder blocks (`.landing-blocks` in
  `src/app/features/landing/`). Replace them with a real photo or product shot. Search the code for `TODO(landing-image)`.

## Product
- [ ] **Stock movements.** Stock is a plain number on each variant today. Selling, receiving and adjusting stock, with a history, comes later.
- [ ] **Resend invitation.** An invited person who lost the email cannot get a new link from the app yet. (Supabase Auth can resend it.)
- [ ] **Tenant admin: delete a user.** People can be disabled but not deleted, because deleting needs the service key (an Edge Function).
- [ ] **Translations.** The app is English only. The legacy app had an i18n layer (`legacy/src/assets/i18n`).
- [x] **Self-service profile.** Done: /home/profile (name via `update_my_profile`, password after checking the current one). Email and role stay admin-managed.
- [ ] **Forgot password.** The sign-in page has no reset link.

## Billing
- [ ] **Apply the billing migrations on the real project and run `supabase/tests/smoke_checks.sql`.** Migrations `20270102000000_dashboard_metrics.sql` to `20270106000000_sales_metrics.sql`. The other check files only pass on an empty database, so they run through `scripts/sql-checks.sh`, not on the real project.
- [ ] **Discount limit per role in the UI.** `roles.max_discount_pct` and `set_role_max_discount` exist, but the Roles page has no field for them. Seeded limits: Billing 5, Sales 5, Store Manager 20 (the Store Manager role also holds `discounts.override`, so its limit does not bind).
- [ ] **Tax rate on a product.** `product_variants.tax_rate_pct` exists (default 0, added on top of the price) but Products has no field for it, and import does not read it.
- [ ] **Workspace billing settings in the UI.** `tenants.gstin`, `fy_start_month` (default April) and `timezone` (default Asia/Kolkata) have no settings page yet. The timezone decides "today" and the financial year.
- [ ] **Editable bill number prefix.** The prefix comes from the first letters of the location name (a digit is added if two locations match). There is no way to change it yet.
- [ ] **Cost on bills for margin reports.** `bill_items.unit_cost` is stored and hidden from clients. A permission-checked reader (for `products.cost.view`) comes with the margin report.
- [ ] **Shop name, address and GSTIN on the printed bill.** The bill shows the location's name and address and the customer's GSTIN. The workspace's own GSTIN (`tenants.gstin`) is not shown, because no page edits it yet.
- [ ] **Bill dates in the workspace time zone.** Dates on the bill pages use the browser's time zone. The database uses `tenants.timezone` for numbering and for "today".
- [ ] **Check printing on a real printer.** A4 and 80 mm output was checked only with the browser's print emulation.
- [ ] **Returns and credit notes.** Only whole-bill voids exist.

## Dashboard
- [x] **Sales widgets.** Done: sales today, credit, a daily sales chart and top products on the Overview, Counter and Finance dashboards.
- [ ] **Sales target gauge.** The mockup's "71.3% of goal" needs a sales target setting per workspace. Not built.
- [ ] **Pending orders on the dashboard.** The mockup shows "Pending orders". There are no orders yet, only finished bills. This needs quotations or order status.
- [ ] **Sales and Finance placeholders.** `soon-sales` (quotations) and `soon-finance` (referrals and margins) still show text only. Search `TODO(quotes)` in `dashboard-layout.ts`.
- [ ] **Credit collected today.** The credit figure counts unpaid balances on bills. Payments collected later against old credit are not recorded until Khata exists.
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
## Checks not run yet
- [ ] The Edge Functions (`supabase/functions`, including `create-platform-admin`) have not been run against a real project.
- [ ] `supabase/tests/tenant_checks.sql` ran against a local Postgres with stand-ins for Supabase auth and storage, not against a real project.
- [ ] No page has been looked at in a browser. Check the landing page, both logins, Products, Roles and Branding on a phone width too.
