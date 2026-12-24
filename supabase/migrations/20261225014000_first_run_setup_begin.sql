-- First-run setup: begin_setup function.
-- Depends on 20261225012845_first_run_setup.sql, which creates public.app_settings.

-- Checks the Setup Code, validates the admin details, and stores them as the Pending Setup.
-- Stores the company name and Pending Setup only. It stores no Setup Code and no password.
create or replace function public.begin_setup(
  p_setup_code text,
  p_company_name text,
  p_admin_fullname text,
  p_admin_email text
)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_settings public.app_settings%rowtype;
  v_company text;
  v_fullname text;
  v_email text;
begin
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

  if v_settings.setup_code_hash is null
     or p_setup_code is null
     or encode(sha256(convert_to(p_setup_code, 'UTF8')), 'hex') <> v_settings.setup_code_hash then
    raise exception 'invalid setup code';
  end if;

  v_company := btrim(p_company_name);
  v_fullname := btrim(p_admin_fullname);
  v_email := btrim(p_admin_email);

  if v_company is null or v_company = '' or char_length(v_company) > 200 then
    raise exception 'company name is required';
  end if;

  if v_fullname is null or v_fullname = '' or char_length(v_fullname) > 200 then
    raise exception 'admin full name is required';
  end if;

  if v_email is null
     or char_length(v_email) > 254
     or v_email !~ '^[^@\s]+@[^@\s]+\.[^@\s]+$' then
    raise exception 'admin email is invalid';
  end if;

  update public.app_settings as s
     set company_name = v_company,
         pending_admin_email = lower(v_email),
         pending_admin_fullname = v_fullname,
         pending_requested_at = now()
   where s.id = true;
end;
$$;

revoke execute on function public.begin_setup(text, text, text, text) from public;
grant execute on function public.begin_setup(text, text, text, text) to anon, authenticated;
