-- First-run setup: complete_setup function.
-- Depends on 20261225012845_first_run_setup.sql (app_settings, password column dropped)
-- and 20261225014000_first_run_setup_begin.sql (begin_setup stores the Pending Setup).

-- Creates the admin Public User Row, links it to ROLE_ADMIN, and marks setup complete.
-- The function body is the transaction: a raised error rolls back every write.
create or replace function public.complete_setup()
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_uid uuid;
  v_email text;
  v_settings public.app_settings%rowtype;
  v_role_id text;
begin
  v_uid := auth.uid();
  v_email := lower(auth.jwt() ->> 'email');

  if v_uid is null then
    raise exception 'no active session';
  end if;

  select s.*
    into v_settings
    from public.app_settings as s
   where s.id = true
     for update;

  if not found then
    raise exception 'app_settings singleton row is missing';
  end if;

  if v_settings.setup_completed then
    raise exception 'setup is already complete';
  end if;

  if v_settings.pending_admin_email is null
     or v_email is null
     or v_settings.pending_admin_email <> v_email then
    raise exception 'no pending setup matches this session';
  end if;

  select r.id
    into v_role_id
    from public.roles as r
   where r.name = 'ROLE_ADMIN';

  if not found then
    raise exception 'ROLE_ADMIN role is missing';
  end if;

  insert into public.users (id, email, fullname, enabled)
  values (v_uid::text, v_email, v_settings.pending_admin_fullname, true);

  insert into public.user_roles (user_id, role_id)
  values (v_uid::text, v_role_id);

  update public.app_settings as s
     set setup_completed = true,
         setup_completed_at = now(),
         pending_admin_email = null,
         pending_admin_fullname = null,
         pending_requested_at = null
   where s.id = true;
end;
$$;

-- Supabase grants execute on new public functions to anon by default, so anon is revoked too.
revoke execute on function public.complete_setup() from public, anon;
grant execute on function public.complete_setup() to authenticated;
