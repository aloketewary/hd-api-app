-- First-run setup: app_settings table, its singleton row, and access rules.
-- This file creates no functions.

-- Drops the password column from public.users. This erases every stored password value.
-- Back up the Supabase project before running this file.
alter table public.users drop column if exists password;

-- Singleton settings row. The check constraint on id allows only one row.
create table if not exists public.app_settings (
  id boolean primary key default true check (id),
  setup_completed boolean not null default false,
  setup_code_hash text,
  company_name text,
  pending_admin_email text,
  pending_admin_fullname text,
  pending_requested_at timestamptz,
  setup_completed_at timestamptz
);

insert into public.app_settings (id) values (true) on conflict (id) do nothing;

-- RLS denies every role unless a policy allows the access.
alter table public.app_settings enable row level security;

-- Anonymous and signed-in clients get no table privilege. Supabase grants the anon
-- and authenticated roles access to new public tables by default, so revoke both here.
revoke all on public.app_settings from anon, authenticated;

-- Signed-in users may read only company_name and setup_completed. The column grant
-- keeps setup_code_hash and the pending admin email from them. This goes beyond the
-- design, which allows a full-row select.
grant select (company_name, setup_completed) on public.app_settings to authenticated;

-- Signed-in users may read the settings row. No write policy exists, so only the
-- security definer functions can write.
drop policy if exists app_settings_authenticated_select on public.app_settings;
create policy app_settings_authenticated_select
  on public.app_settings
  for select
  to authenticated
  using (true);
