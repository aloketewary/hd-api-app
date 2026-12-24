# Implementation Plan: First-Run Setup

## Overview

The plan moves the Angular UI to the repository root and removes the Spring/Kotlin API. It then adds the Supabase setup objects, the setup service and guards, and the Setup Wizard. Verification follows on a fresh Supabase project and on localhost.

Database tasks run against a non-production Supabase project first. Task 2.8 must pass before any later task depends on the database.

## Tasks

- [x] 1. Move the UI to the repository root and remove the API
  - [x] 1.1 Delete the root Spring/Kotlin API files: `src/main/kotlin` (and the root `src/` tree), `pom.xml`, `mvnw`, `mvnw.cmd`, `gradle/`, `gradlew`, `gradlew.bat`, `lib/`, `resources/`, `target/`, `HELP.md`, and `test/`. Keep `.agents/`, `.idea/`, `e2e/`, and `server.js`.
    - _Requirements: 8.1_
  - [x] 1.2 Move the contents of `ui/` to the repository root. Delete the generated folders `ui/dist`, `ui/.angular`, and `ui/node_modules`. Merge `ui/.gitignore` into the root `.gitignore`.
    - _Requirements: 8.1_
  - [x] 1.3 Update `angular.json` and any `tsconfig` paths that assumed `ui/`. Run `yarn install`, then `ng build` and `ng test`, to confirm the baseline.
    - _Requirements: 8.1_
  - [x] 1.4 Checkpoint: the build and tests pass, and the dev server serves the app and its login page. The Supabase project is fresh with no users, so login and the dashboard are checked after setup in 5.5.
    - _Requirements: 8.1_

- [ ] 2. Build the Supabase setup objects
  - [x] 2.1 Confirm the live schema. Done: the column list is recorded in design.md under Data Models. The ID columns are `varchar`, and `users.password` is `not null`.
    - _Requirements: 5.2_
  - [x] 2.2 Create `supabase/migrations/<timestamp>_first_run_setup.sql`. Its first statement drops `users.password`, because that `not null` column blocks every insert. Then add the `app_settings` table, its singleton row, RLS enabled, and an `authenticated` select policy. Store only the Setup Code hash.
    - _Requirements: 7.2, 5.1, 6.1, 3.1_
  - [x] 2.3 Add `generate_setup_code()` and `get_setup_status()` as `security definer` functions with `set search_path = ''`. Revoke execute on `generate_setup_code` from `public`, `anon`, and `authenticated`. Grant `get_setup_status` to `anon` and `authenticated`. `get_setup_status` returns only the boolean.
    - _Requirements: 3.5, 6.2_
  - [x] 2.4 Add `begin_setup(p_setup_code, p_company_name, p_admin_fullname, p_admin_email)`. Raise when setup is complete or when the code hash does not match. Validate input lengths and the email format. Store the company name and the Pending Setup.
    - _Requirements: 3.2, 3.4_
  - [x] 2.5 Add `complete_setup()`. Lock the singleton row with `for update`. Raise when setup is complete, when the caller has no session, or when no Pending Setup matches the session email. Otherwise insert into `users` with `id = auth.uid()::text`, insert into `user_roles` with `user_id = auth.uid()::text` and the `roles.id` found by `name = 'ROLE_ADMIN'`, set `setup_completed`, and clear the Pending Setup, all in one transaction.
    - _Requirements: 5.2, 5.3, 5.4, 5.5_
  - [x] 2.6 Make `complete_setup()` raise and change nothing when no `roles` row named `ROLE_ADMIN` exists, so an admin is never created without a role.
    - _Requirements: 5.2_
  - [x] 2.7 Write `supabase/tests/first_run_setup_checks.sql`. It covers the access rules and Property 1 (completed setup is immutable). It uses fixed examples, not a property-based library.
    - _Requirements: 6.1, 6.2, 3.4, 3.5, 5.3_
  - [~] 2.8 Checkpoint: run the migration on a non-production Supabase project, then run the checks script. Every check passes.
    - _Requirements: 6.1, 6.2, 7.2_

- [x] 3. Add the setup service, environment key, and guards
  - [x] 3.1 Add `APP_BASE_URL` to `src/environments/environment.ts` with the value `http://localhost:4200`. Add the same key to `environment.prod.ts` with an empty string, so the production build still compiles and holds no URL.
    - _Requirements: 4.8_
  - [x] 3.2 Create `src/app/setup/service/setup.service.ts`. Implement `getStatus()`, which caches only a `true` result. Implement `beginSetup()`, `signUpAdmin()` with `emailRedirectTo` set from `APP_BASE_URL`, `signInAdmin()`, `completeSetup()`, and `markCompleted()`. The service must not write the password to any table.
    - _Requirements: 1.1, 3.2, 4.2, 4.8, 7.1_
  - [ ]* 3.3 Add unit tests for `SetupService` with a mocked `SupabaseService`. Check the RPC names, the arguments, the caching, and that a failed status read is not cached.
    - _Requirements: 1.4, 4.8_
  - [x] 3.4 Create `SetupRequiredGuard` (redirects to `/setup` when the status is false, and to the status error route when the status cannot be read) and `SetupCompleteGuard` (redirects to `/auth/login` when the status is true) in `src/app/shared/guard/`.
    - _Requirements: 1.1, 1.3, 1.4_
  - [x] 3.5 Create `StatusErrorComponent` in `src/app/shared/component/`, with a message and a retry button.
    - _Requirements: 1.4_
  - [x] 3.6 Wire the routes in `app-routing.module.ts`: a lazy `setup` route guarded by `SetupCompleteGuard`, a `status-error` route, and `SetupRequiredGuard` placed before the existing guards on the `home` and `auth` routes.
    - _Requirements: 1.1, 1.2, 1.3, 8.1_
  - [x] 3.7 Add guard unit tests for each status and error case.
    - _Requirements: 1.1, 1.2, 1.3, 1.4_

- [ ] 4. Build the Setup Wizard
  - [x] 4.1 Create `SetupModule`, its routing module, and a `SetupWizardComponent` shell in `src/app/setup/`.
    - _Requirements: 1.1_
  - [x] 4.2 Build a reactive form with required-field, email, minimum-8-character password, and password-mismatch validators. Show an inline error for each field, using the OpenNG (Optimus UI) form components.
    - _Requirements: 2.1, 2.2, 2.3, 2.4, 2.5_
  - [~] 4.3 On valid submit, first check that `APP_BASE_URL` is not empty, and show "App base URL is not configured" if it is. Then call `beginSetup()`, then `signUpAdmin()`. Show the confirm-email state. Map the wrong-code and already-complete errors to fixed messages. Do not call `signUpAdmin()` when `beginSetup()` fails.
    - _Requirements: 2.2, 3.2, 3.3, 4.1, 4.8_
  - [~] 4.4 Handle the already-registered case by showing the sign-in form for that email. Also handle the link opened in a browser with no session: the sign-in form calls `signInAdmin()`, then `completeSetup()`.
    - _Requirements: 4.3, 4.4_
  - [~] 4.5 When the wizard opens with a session and Setup Status is false, call `completeSetup()`.
    - _Requirements: 4.2_
  - [~] 4.6 On success, sign out and navigate to the Login Page. On error, keep the entered values and show the message. For an unconfirmed email at sign-in, show "Confirm your email first, then try again."
    - _Requirements: 4.5, 4.6, 4.7_
  - [ ]* 4.7 Add unit tests for the validators and the state transitions: confirm-email, sign-in fallback, and already-registered.
    - _Requirements: 2.1, 2.2, 2.3, 2.4, 2.5, 4.3, 4.4_
  - [~] 4.8 Checkpoint: on `http://localhost:4200/setup` against the test project, validation and state transitions behave as the design describes.
    - _Requirements: 1.1, 2.2, 4.8_

- [ ] 5. Verify end to end and document the manual steps
  - [~] 5.1 Run the full flow on a fresh project from localhost: run the migration, generate a Setup Code, complete the wizard, click the confirmation link, see the Login Page, and sign in as the admin.
    - _Requirements: 1.1, 1.2, 3.2, 4.1, 4.2, 4.6_
  - [~] 5.2 After setup completes, open `/setup` (it redirects to login), then confirm that `begin_setup` and `complete_setup` reject calls.
    - _Requirements: 1.3, 3.4, 5.3_
  - [~] 5.3 Simulate a failing `get_setup_status` call. Confirm the status error screen with retry appears, and that neither the wizard nor the login page shows.
    - _Requirements: 1.4_
  - [~] 5.4 Open the confirmation link in a second browser with no session. Confirm the sign-in form appears and completes setup.
    - _Requirements: 4.3_
  - [~] 5.5 Regression: on a completed install, login and the dashboard work. `ng build` and `ng test` pass.
    - _Requirements: 8.1_
  - [~] 5.6 Add a README section with the manual Supabase steps: set the Site URL, add the redirect URLs, turn off public sign-up after the first run, and generate the Setup Code with `select public.generate_setup_code();`.
    - _Requirements: 4.8, 3.5_

## Notes

- Task 2.2 drops `users.password`, which erases the stored password values. Back up the project before running the Setup Migration anywhere.
- Before task 2.5, confirm the `ROLE_ADMIN` row exists and check the `users` row count and constraints (see design.md, Open Questions, item 2).
- Optional tasks are marked `*`. They can be skipped without breaking the required path.
- Property 1 has no property-based test. The design says property-based testing does not fit this feature, so task 2.7 checks it with fixed SQL examples.
- The production `APP_BASE_URL` is intentionally empty until the production URL is decided. Task 4.3 blocks setup while it is empty.

## Task Dependency Graph

```json
{
  "waves": [
    { "id": 0, "tasks": ["1.1", "2.1"] },
    { "id": 1, "tasks": ["1.2"] },
    { "id": 2, "tasks": ["1.3", "2.2", "3.1"] },
    { "id": 3, "tasks": ["1.4", "2.3", "3.2", "3.5"] },
    { "id": 4, "tasks": ["2.4", "3.3", "3.4"] },
    { "id": 5, "tasks": ["2.5", "3.6", "3.7"] },
    { "id": 6, "tasks": ["2.6", "4.1"] },
    { "id": 7, "tasks": ["2.7", "4.2"] },
    { "id": 8, "tasks": ["2.8", "4.3"] },
    { "id": 9, "tasks": ["4.4"] },
    { "id": 10, "tasks": ["4.5"] },
    { "id": 11, "tasks": ["4.6"] },
    { "id": 12, "tasks": ["4.7", "4.8"] },
    { "id": 13, "tasks": ["5.1", "5.3", "5.4", "5.5"] },
    { "id": 14, "tasks": ["5.2", "5.6"] }
  ]
}
```
