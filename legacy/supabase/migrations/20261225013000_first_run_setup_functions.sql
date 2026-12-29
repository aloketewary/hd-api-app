-- First-run setup: setup code generator and status function.
-- Depends on 20261225012845_first_run_setup.sql, which creates public.app_settings.

-- Creates a new Setup Code, stores only its SHA-256 hash, and returns the plaintext once.
-- Only the database owner may call this. Run it in the Supabase SQL editor.
create or replace function public.generate_setup_code()
returns text
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_code text;
  v_completed boolean;
begin
  select s.setup_completed
    into v_completed
    from public.app_settings as s
   where s.id = true
     for update;

  if not found then
    raise exception 'app_settings singleton row is missing';
  end if;

  if v_completed then
    raise exception 'setup is already complete';
  end if;

  v_code := gen_random_uuid()::text;

  update public.app_settings as s
     set setup_code_hash = encode(sha256(convert_to(v_code, 'UTF8')), 'hex')
   where s.id = true;

  return v_code;
end;
$$;

revoke execute on function public.generate_setup_code() from public, anon, authenticated;

-- Returns Setup Status only. A missing settings row reads as not complete.
create or replace function public.get_setup_status()
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select coalesce(
    (select s.setup_completed
       from public.app_settings as s
      where s.id = true),
    false
  );
$$;

grant execute on function public.get_setup_status() to anon, authenticated;
