# Design Document: First-Run Setup

## Overview

The first-run setup adds a WordPress-style installer to the HardwareDash Angular app. A new Supabase project starts with no company and no admin. The app shows the Setup Wizard. The operator enters a Setup Code, the admin confirms an email, and the app then shows the Login Page.

This design covers the Supabase SQL, a small setup service and guards in the Angular app, and the layout change that moves the UI to the repository root. No new npm packages are needed. The app already has `@supabase/supabase-js` and `@openng/optimus-ui`.

### Key decisions

1. **One company per Supabase project.** Superseded by the tenants migrations (`20261226000000` to `20261226030000`): a platform admin creates each workspace and invites its single admin (Edge Function `create-tenant`). There is no public setup wizard or Setup Code any more. Business tables carry `tenant_id` with row level security, and the singleton `app_settings` is no longer read.
2. **Setup state in `app_settings`, not `configs`.** The admin config screen lists `configs`, so the setup flag would show up there.
3. **Setup Code gate.** The operator runs `select public.generate_setup_code();` in the Supabase SQL editor. The code is 122 random bits from `gen_random_uuid()`, and only its SHA-256 hash is stored. Anonymous clients cannot call the generator. This blocks a stranger from claiming admin.
4. **Pending Setup stored in the database.** The Begin Setup Function validates the code and stores the admin details. After the admin confirms the email, the Complete Setup Function needs no code. It checks the caller's session email against the Pending Setup. The code is not held in the browser across the confirmation link.
5. **Admin Role is `ROLE_ADMIN`.** `AuthService.isAdmin()` checks that name, so the setup must link the new admin to that role.
6. **Password column removed.** The Setup Migration drops `users.password`. No UI code reads or writes it.
7. **Layout.** `ui/` moves to the repository root, and the Kotlin/Spring API files are removed, because the app no longer calls that API. This is a repo-wide change, so it is a separate task with its own confirmation (see Open Questions).

## Architecture

```mermaid
flowchart TD
  A[App starts] --> B{get_setup_status}
  B -->|error| E[Status error screen with retry]
  B -->|false| W[Setup Wizard]
  B -->|true, no session| L[Login Page]
  B -->|true, session| D[Dashboard]
  W -->|begin_setup with Setup Code| P[(app_settings: pending)]
  P --> S[Supabase Auth signUp sends confirmation email]
  S --> M[Setup Wizard shows confirm-email message]
  M -->|admin clicks link, session exists| C[complete_setup]
  M -->|link opened elsewhere, no session| SI[Sign-in form] --> C
  C --> DB[(users, user_roles, app_settings: complete)]
  C --> L
```

Sequence for the normal path:

1. The Setup Wizard calls `begin_setup(code, company, full name, email)`. If it fails, nothing else runs.
2. The wizard calls `supabase.auth.signUp({ email, password, options: { emailRedirectTo } })`.
3. Supabase Auth sends the confirmation email. The wizard shows the confirm-email message.
4. The admin opens the link. Supabase Auth sets the session. The wizard reads the session and calls `complete_setup()`.
5. `complete_setup()` creates the Public User Row and the Admin Role link, and sets Setup Status to true.
6. The app calls `signOut()` and navigates to the Login Page.

## Components and Interfaces

### Database (Setup Migration)

The migration lives in `supabase/migrations/` at the repository root. It is plain SQL, and the operator runs it in the Supabase SQL editor.

**Table `app_settings`** (singleton)

| Column | Type | Notes |
|---|---|---|
| `id` | `boolean` | Primary key, `default true`, `check (id)`. Forces one row. |
| `setup_completed` | `boolean not null default false` | Setup Status |
| `setup_code_hash` | `text` | SHA-256 hex of the Setup Code |
| `company_name` | `text` | Written by `begin_setup` |
| `pending_admin_email` | `text` | Written by `begin_setup`, cleared on completion |
| `pending_admin_fullname` | `text` | Written by `begin_setup`, cleared on completion |
| `pending_requested_at` | `timestamptz` | Written by `begin_setup` |
| `setup_completed_at` | `timestamptz` | Written by `complete_setup` |

RLS is enabled. No policy grants anonymous access. An `authenticated` select policy lets signed-in users read the company name. No write policies exist, so only the security-definer functions write.

**Functions**

| Function | Callable by | Behavior |
|---|---|---|
| `generate_setup_code() returns text` | Database owner only (`revoke execute from public, anon, authenticated`) | Raises if setup is complete. Creates a code, stores its hash, returns the plaintext once. |
| `get_setup_status() returns boolean` | `anon`, `authenticated` | Returns `setup_completed` and nothing else. |
| `begin_setup(p_setup_code text, p_company_name text, p_admin_fullname text, p_admin_email text) returns void` | `anon`, `authenticated` | Raises if setup is complete. Raises if the code hash does not match. Validates the input lengths and email format. Stores the company name and Pending Setup. |
| `complete_setup() returns void` | `authenticated` | Locks the singleton row (`for update`). Raises if setup is complete, if the caller has no session, or if no Pending Setup matches the session email. Otherwise inserts into `users` and `user_roles`, sets `setup_completed`, and clears the Pending Setup. |

All functions are `security definer` with `set search_path = ''`, and they reference fully qualified names.

**Migration steps**

1. `alter table public.users drop column if exists password;`. This runs first, because the `not null` password column blocks every insert. It erases the stored password values, so back up the project before running it.
2. Create `app_settings` and insert the singleton row.
3. Enable RLS and add the authenticated read policy.
4. Create the functions and their grants.

### Angular app

**Layout after the move** (the Angular project becomes the root):

- `angular.json`, `package.json`, `tsconfig*.json`, `karma.conf.js`, `src/` (from `ui/src/`), `yarn.lock`, `server.js`, `README.md` are at the root.
- `ui/dist`, `ui/.angular`, and `ui/node_modules` are generated or local artifacts. They are removed and reinstalled, not moved.

**New files under `src/app/setup/`**

- `setup.module.ts` and `setup-routing.module.ts`: a lazily loaded `setup` route.
- `service/setup.service.ts`: wraps `SupabaseService`.
  - `getStatus(): Promise<boolean>` calls `rpc('get_setup_status')`. It caches a `true` result for the session and never caches `false` or errors.
  - `beginSetup(request): Promise<void>` calls `rpc('begin_setup', …)`.
  - `signUpAdmin(email, password)` calls `auth.signUp` with `emailRedirectTo` set to `${environment.APP_BASE_URL}/setup`. `APP_BASE_URL` is a new key in `src/environments/environment.ts` with the value `http://localhost:4200`. `environment.prod.ts` gets the same key with an empty string, which holds no URL. The production build needs the key to compile. While the value is empty, the wizard blocks setup before `begin_setup` runs and shows a "App base URL is not configured" error. The app does not use `window.location.origin`, so the link in the email always points to the configured host.
  - `signInAdmin(email, password)` calls `auth.signInWithPassword`.
  - `completeSetup(): Promise<void>` calls `rpc('complete_setup')`.
  - `markCompleted()` sets the cache to `true`.
- `components/setup-wizard/`: one component with a state field. The states are `form`, `confirm-email`, `sign-in`, `finishing`, and `error`. It uses reactive forms, following `login.component.ts`. It uses OpenNG (Optimus UI) form and button components.

**Guards** (under `src/app/shared/guard/`, matching the existing guard style):

- `setup-required.guard.ts`: `canLoad`. If the status is false, it redirects to `/setup`. If the status cannot be read, it redirects to the status error route. If the status is true, it allows the route.
- `setup-complete.guard.ts`: `canLoad` on the `setup` route. If the status is true, it redirects to `/auth/login`. If the status cannot be read, it redirects to the status error route.
- The `home` and `auth` routes get `canLoad: [SetupRequiredGuard, <existing guard>]`. Guards run in order, so the setup check runs first.

**Routing** (`app-routing.module.ts`):

- `{ path: 'setup', loadChildren: SetupModule, canLoad: [SetupCompleteGuard] }`
- `{ path: 'status-error', component: StatusErrorComponent }`. This is a small component with a retry button. It is declared in `shared/`.

### Interfaces

```ts
// setup.service.ts
export interface BeginSetupRequest {
  setupCode: string;
  companyName: string;
  adminFullName: string;
  adminEmail: string;
}
```

## Data Models

- `app_settings` is described above.
The live schema (confirmed by the user) has these columns. All ID columns are `character varying`, not `uuid`.

- `users`: `id varchar not null`, `email varchar not null`, `password varchar not null`, `fullname varchar not null`, `enabled boolean not null default true`.
  - `id` stores the Supabase Auth user ID as text. The complete function inserts `auth.uid()::text`.
  - `password` is `not null`, so every insert fails until the column is dropped. The drop is the first migration step.
- `user_roles`: `user_id varchar not null`, `role_id varchar not null`. Both are text, and both are required. Insert `auth.uid()::text` and the looked-up role ID.
- `roles`: `id varchar not null`, `name varchar not null`. The complete function finds the admin role with `where name = 'ROLE_ADMIN'` and never hard-codes an ID. If no row matches, the function raises an error and changes nothing, so an admin is never created without a role.

Constraints on `users` (primary key, unique email) are not known yet. A pre-existing row with the same ID or email would make the insert fail. Open question 2 covers this.

## Error Handling

| Situation | Behavior |
|---|---|
| `get_setup_status` fails | Show `status-error` with retry. Never show the wizard or login (Req 1.4). |
| Wrong Setup Code | `begin_setup` raises `invalid setup code`. The wizard shows it. No account is created (Req 3.3). |
| Setup already complete | `begin_setup` and `complete_setup` raise. The wizard shows "Setup is already complete" and routes to login. |
| Email already registered | Show the sign-in form for that email. Do not create a second account (Req 4.4). |
| Sign-in fails with "email not confirmed" | Show "Confirm your email first, then try again." |
| `complete_setup` finds no matching Pending Setup | Show the error and keep the form values. Do not expose which field differed. |
| Race between two completions | The row lock serializes them. The second call raises "setup already complete". |
| `APP_BASE_URL` is empty | Block setup before `begin_setup` and show "App base URL is not configured". No database or auth change happens. |
| No `ROLE_ADMIN` row in `roles` | `complete_setup` raises and changes nothing. The wizard shows the error. |

Error messages from Supabase are mapped to fixed UI text. Raw messages are logged, not shown.

## Correctness Properties

Most of this feature is database rules, state transitions, and routing, so property-based testing does not fit it. One invariant is universal, and the SQL checks cover it.

### Property 1: Completed setup is immutable

For every input to `begin_setup` and `complete_setup`, when Setup Status is true, the call raises an error and no row in `app_settings`, `users`, or `user_roles` changes.

**Validates: Requirements 3.4, 5.3**

## Testing Strategy

This feature has no pure computation worth a property-based test. Its risks are database access rules, state transitions, and routing. Example-based tests cover them, and property-based tests are omitted.

**SQL checks** run in a non-production Supabase project after the migration. They cover:

- Anonymous `select` from `app_settings` returns no rows.
- `get_setup_status()` returns `false` before setup, and returns only a boolean.
- `generate_setup_code()` fails for `anon` and `authenticated` (`has_function_privilege` returns false).
- `begin_setup` with a wrong code raises and stores nothing.
- `complete_setup` with no session raises, with a mismatched session email raises, and with a matching session creates one user, one `ROLE_ADMIN` link, and the completed flag.
- A second `complete_setup` raises and changes no data.
- `users` has no `password` column.

**Unit tests** (Karma/Jasmine, following the existing `*.spec.ts` files):

- `SetupService` with a mocked `SupabaseService`. Checks each RPC name and argument mapping, and the cache behavior of `getStatus`.
- `SetupRequiredGuard` and `SetupCompleteGuard`. Each status and error case.
- The wizard's required-field, email, password-length, and mismatch validators, and the state transitions for the sign-in fallback and the already-registered case.

**Manual end-to-end check** on a fresh project: run the migration, generate a code, run the wizard, click the emailed link, confirm the login page appears, and log in as admin. Also check the link opened in a different browser.

**Regression**: after the layout move, `ng build` and `ng test` must pass. Login and the dashboard must still load for an existing completed install.

## Open Questions and Assumptions

1. **Layout move and API removal.** Confirmed by the user. The deletion list is the one in the Layout section above, and `.agents/`, `.idea/`, `e2e/`, and `server.js` are kept unless the user says otherwise. The deletion runs as a task, not during design.
2. **Existing data.** The column list is confirmed (see Data Models). Three checks are still open:
   - Does `ROLE_ADMIN` exist? Run `select id, name from public.roles;`.
   - How many rows does `users` hold? Run `select count(*) from public.users;`. Legacy rows could clash with the new admin row on ID or email.
   - Which constraints exist on `users`? Run `select conname, pg_get_constraintdef(oid) from pg_constraint where conrelid = 'public.users'::regclass;`.
3. **Public sign-up after setup.** The app has no sign-up button, and admins add users in the app. Supabase Auth still accepts sign-up requests from anyone with the anon key, though. Setup needs sign-up on, so turn off "Allow new users to sign up" in the Supabase dashboard after the first run. This is a manual step.
4. **Redirect URLs.** Set Supabase Auth's Site URL to the app's base URL, and add `http://localhost:4200/setup` plus the production `/setup` URL to the redirect allow-list. If the Site URL is wrong, the confirmation link goes to the wrong host.
5. **Production base URL.** The production value is undecided. `environment.prod.ts` holds an empty `APP_BASE_URL` until then. Confirm this is the right placeholder.
6. **Password minimum.** The design uses 8 characters, as agreed.
7. **Orphan accounts.** If `signUp` succeeds but the admin never confirms, the account stays unconfirmed. The same email can then be used through the sign-in fallback. No expiry is planned for a Pending Setup. Add one only if you want it.
