# HardwareDash

Inventory for hardware shops, as a multi-tenant SaaS. Angular (standalone components) on Supabase.

- `/` landing page. The Platform button opens `/platform/login` (platform admins create workspaces).
- `/<slug>/auth/login` is a shop's own sign-in page. `/<slug>/home/...` is the signed-in workspace.
- Each user belongs to one workspace and has one role. Roles are the workspace's own: a locked Admin role plus Store Manager,
  Billing, Sales, Warehouse, Accountant and Auditor roles (new workspaces) that the admin can change or delete, and any roles the admin adds. A role is a name and a set of permissions
  (products, people, roles, branding). Nobody can give a permission they do not hold, or change their own role.
- A workspace always keeps one enabled Admin. The admin adds people from the People page and shapes roles on the Roles page.
- Pages: Products (search, add, edit, Excel import), Units, People, Roles, Branding (name, colour, logo). Each shows only
  to roles that hold the permission.

## Layout

- `src/app/core`: Supabase client, tenant lookup and theming, sign-in state, guards, shared UI imports.
- `src/app/features`: landing, platform admin, and the tenant pages (login, set-password, shell, dashboard, products, units, users, roles, settings).
- `supabase/migrations`: the schema, written for an empty project. Apply in file order.
- `supabase/functions`: `create-tenant` (platform admin), `create-platform-admin` (super admin) and `create-user` (tenant admin). Both need the service key,
  so they run server-side.
- `supabase/tests/tenant_checks.sql`: isolation, roles, catalog and storage checks. It rolls back, so it leaves no data.
- `TODO.md`: what is deliberately left for later, including the landing page image.
- `legacy/`: the first build, kept for reference only. See `legacy/README.md`.

## First run

1. Create an empty Supabase project, then put its URL and publishable key in `src/environments/environment.ts`.
2. Apply every file in `supabase/migrations` in name order (SQL editor or `supabase db push`).
3. Deploy the functions and set the secret:
   `supabase functions deploy create-tenant create-platform-admin create-user --no-verify-jwt` and `supabase secrets set APP_BASE_URL=http://localhost:4200`.
   `--no-verify-jwt` is required: the browser's CORS preflight carries no token, so the gateway's JWT check would block it. Each function checks the caller itself.
4. In Auth > URL Configuration, add `<APP_BASE_URL>/**` to the redirect URLs.
5. Create the first platform admin (the account behind `/platform/login`). From your machine, with Node 18 or newer:
   `SUPABASE_URL=https://<ref>.supabase.co SUPABASE_SERVICE_ROLE_KEY=<service role key> yarn platform-admin you@example.com`
   It creates the sign-in account (already confirmed, no email needed), adds it to `public.platform_admins`, and prints a
   generated password once. Set `PLATFORM_ADMIN_PASSWORD` to choose your own. Running it again for the same email only
   makes sure the platform admin row exists. The service role key is in Project Settings > API. It is a secret: use it
   only like this, never in the repository or in `src/environments`.
   Without Node: create the user under Auth > Users > Add user (tick Auto Confirm User), then run
   `insert into public.platform_admins (user_id, is_super) select id, true from auth.users where email = 'you@example.com';`
   The account this creates is a super admin. It adds other platform admins from the Platform admins page (invited by email).
6. `yarn install`, `yarn ng serve`, open `/platform/login`, and create the first workspace.

## Checks

- `yarn ng test --watch=false --browsers=ChromeHeadless` runs the unit tests.
- `node --test scripts/create-platform-admin.test.mjs` tests the platform admin script.
- `scripts/sql-checks.sh` runs every migration and every SQL check on a throwaway local Postgres (14 or later on your PATH),
  then deletes it. It never touches your Supabase project. `scripts/sql-checks.sh billing` runs only the checks whose
  file name contains "billing". Use it before you apply a migration to a real project.
- The check files (`tenant_checks`, `foundation_checks`, `dashboard_checks`, `parties_checks`, `billing_checks`, `sales_checks`)
  build their own fixtures and expect an empty database. On a project that already has workspaces or a platform admin they
  fail for that reason, not because the migrations are wrong. Each rolls back, but run them on a scratch database only.
- `supabase/tests/smoke_checks.sql` is the one to run on a real project, in the SQL editor, after applying migrations. It is
  read only. It lists every missing table, function, column or permission, and any grant that is too wide, or ends with
  "smoke checks passed".
