# Legacy

Reference copy of the first HardwareDash build, kept so features can be ported one at a time into the fresh
tenant-first app at the repository root. Nothing here is built, tested or deployed.

- `src/`: the old Angular app (admin, home, auth, setup wizard, shared services) plus the first tenant routing work.
- `supabase/`: the old single-company migrations, the first tenant migrations and checks, and the first `create-tenant` function.
- `e2e/`: the old Protractor setup.

Do not import from this folder. Copy what you need, then adapt it to the fresh schema (UUID ids, `tenant_id` on every
table, one role per user) and to standalone Angular components.
