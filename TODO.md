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
