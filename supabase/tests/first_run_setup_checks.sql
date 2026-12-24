-- =============================================================================
-- First-run setup: database checks.
--
-- WARNING: This script CHANGES DATA. Run it only on a NON-PRODUCTION Supabase
-- project, after every file in supabase/migrations/ has run. It writes one test
-- admin row to public.users and public.user_roles, and it updates the singleton
-- row in public.app_settings. Never run it on a project that real customers use.
--
-- Cleanup: the last steps delete the test rows and reset public.app_settings to
-- its post-migration state (setup not complete, no Setup Code hash, no company,
-- no pending setup). The script runs in one transaction, so if any check fails,
-- every write made before that check is rolled back.
--
-- Manual cleanup: only needed if you run the blocks one at a time, outside this
-- transaction. Then delete the rows with id '6f1e0000-0000-4000-8000-00000000e5e1'
-- from public.user_roles and public.users, and reset public.app_settings as above.
--
-- Session simulation: the checks set the request.jwt.claims setting and switch
-- to the anon or authenticated role. Supabase reads that setting in auth.uid()
-- and auth.jwt(), so complete_setup sees the same claims PostgREST would send.
-- set_config(..., true) is the same as SET LOCAL and accepts a computed value.
--
-- Failure convention: each check is an if-statement that raises
-- 'FAIL <check id>: <reason>' when it does not hold. The run stops at the first
-- failure. Check ids match the section headers in this file.
--
-- Block order matters. Blocks 4, 5a, and 5b each generate a new Setup Code and
-- store a Pending Setup before they act. Block 6 relies on setup being complete,
-- which block 5b makes true.
-- =============================================================================

begin;

-- -----------------------------------------------------------------------------
-- Group 0: preconditions. The script needs a freshly migrated project.
-- -----------------------------------------------------------------------------
do $$
declare
  v_count int;
  v_completed boolean;
begin
  select count(*) into v_count from public.app_settings where id = true;
  if v_count <> 1 then
    raise exception 'FAIL 0.1: expected exactly one app_settings singleton row, found %', v_count;
  end if;

  select s.setup_completed into v_completed from public.app_settings s where s.id = true;
  if v_completed then
    raise exception 'FAIL 0.2: setup is already complete. Run this script only on a project where setup has not run.';
  end if;

  select count(*) into v_count from public.roles where name = 'ROLE_ADMIN';
  if v_count < 1 then
    raise exception 'FAIL 0.3: no ROLE_ADMIN row in public.roles';
  end if;

  select count(*) into v_count from public.users
   where id = '6f1e0000-0000-4000-8000-00000000e5e1'
      or email = 'first-run-setup-check@example.invalid';
  if v_count <> 0 then
    raise exception 'FAIL 0.4: test user rows already exist in public.users. Remove them before running this script.';
  end if;
end $$;

-- -----------------------------------------------------------------------------
-- Check 1: access rules on public.app_settings for the anon role (req 6.1).
-- Permission denied (SQLSTATE 42501) passes. Zero rows passes for reads.
-- -----------------------------------------------------------------------------
do $$
declare
  v_count bigint := 0;
  v_rows bigint := 0;
  v_denied boolean := false;
begin
  -- 1.1 anon cannot read app_settings.
  set local role anon;
  begin
    select count(*) into v_count from public.app_settings;
  exception
    when insufficient_privilege then
      v_denied := true;
  end;
  reset role;

  if not v_denied and v_count <> 0 then
    raise exception 'FAIL 1.1: anon read % row(s) from app_settings', v_count;
  end if;

  -- 1.2 anon cannot update app_settings. Permission denied or zero updated rows passes.
  v_denied := false;
  set local role anon;
  begin
    update public.app_settings set company_name = 'anon write check' where id = true;
    get diagnostics v_rows = row_count;
  exception
    when insufficient_privilege then
      v_denied := true;
  end;
  reset role;

  if not v_denied and v_rows <> 0 then
    raise exception 'FAIL 1.2: anon updated % row(s) in app_settings', v_rows;
  end if;

  -- 1.3 anon cannot insert into app_settings. Only insufficient_privilege passes.
  -- The value false is used on purpose. It breaks the id check constraint, so a
  -- granted insert would fail with a different error and be reported here.
  v_denied := false;
  set local role anon;
  begin
    insert into public.app_settings (id) values (false);
  exception
    when insufficient_privilege then
      v_denied := true;
    when others then
      raise exception 'FAIL 1.3: anon insert into app_settings failed with % instead of insufficient_privilege: %', sqlstate, sqlerrm;
  end;
  reset role;

  if not v_denied then
    raise exception 'FAIL 1.3: anon insert into app_settings succeeded';
  end if;
end $$;

-- -----------------------------------------------------------------------------
-- Check 2: public.get_setup_status() (req 6.2).
-- -----------------------------------------------------------------------------
do $$
declare
  v_status boolean;
  v_type text;
begin
  set local role anon;
  v_status := public.get_setup_status();
  v_type := pg_typeof(public.get_setup_status())::text;
  reset role;

  -- 2.1 anon gets false before setup. The function returns one value, not a set.
  if v_status is distinct from false then
    raise exception 'FAIL 2.1: expected get_setup_status() to return false before setup, got %', v_status;
  end if;

  -- 2.2 the return type is boolean.
  if v_type <> 'boolean' then
    raise exception 'FAIL 2.2: get_setup_status() returns %, expected boolean', v_type;
  end if;
end $$;

-- -----------------------------------------------------------------------------
-- Check 3: EXECUTE privilege on public.generate_setup_code() (req 3.5).
-- Only the database owner may call it. PUBLIC is grantee oid 0 in the ACL.
-- -----------------------------------------------------------------------------
do $$
declare
  v_public_execute boolean;
begin
  -- 3.1 and 3.2 anon and authenticated cannot execute the generator.
  if has_function_privilege('anon', 'public.generate_setup_code()', 'execute') then
    raise exception 'FAIL 3.1: anon can execute generate_setup_code()';
  end if;

  if has_function_privilege('authenticated', 'public.generate_setup_code()', 'execute') then
    raise exception 'FAIL 3.2: authenticated can execute generate_setup_code()';
  end if;

  -- 3.3 PUBLIC has no EXECUTE entry. A null proacl means the default ACL applies,
  -- and that default grants EXECUTE to PUBLIC.
  select exists (
    select 1
      from pg_proc p
      cross join lateral aclexplode(coalesce(p.proacl, acldefault('f', p.proowner))) a
     where p.oid = 'public.generate_setup_code()'::regprocedure
       and a.grantee = 0
       and a.privilege_type = 'EXECUTE'
  ) into v_public_execute;

  if v_public_execute then
    raise exception 'FAIL 3.3: PUBLIC can execute generate_setup_code()';
  end if;
end $$;

-- -----------------------------------------------------------------------------
-- Check 4: begin_setup with a wrong Setup Code (req 3.2, 3.4).
-- The call raises 'invalid setup code' and changes no app_settings row.
-- -----------------------------------------------------------------------------
do $$
declare
  v_code text;
  v_error text;
  v_before jsonb;
  v_after jsonb;
  v_email_before text;
  v_email_after text;
begin
  -- Arrange: store a Setup Code hash. Only the database owner can run this.
  v_code := public.generate_setup_code();

  select to_jsonb(s) into v_before from public.app_settings s where s.id = true;
  select s.pending_admin_email into v_email_before from public.app_settings s where s.id = true;

  -- Act: anon calls begin_setup with a code that differs from the real one.
  set local role anon;
  begin
    perform public.begin_setup(
      'wrong-' || v_code,
      'Check Company',
      'Check Admin',
      'first-run-setup-check@example.invalid'
    );
  exception
    when others then
      v_error := sqlerrm;
  end;
  reset role;

  -- 4.1 the rejection message is exactly 'invalid setup code'.
  if v_error is distinct from 'invalid setup code' then
    raise exception 'FAIL 4.1: begin_setup with a wrong code raised %, expected invalid setup code', coalesce(v_error, 'no error');
  end if;

  select to_jsonb(s) into v_after from public.app_settings s where s.id = true;
  select s.pending_admin_email into v_email_after from public.app_settings s where s.id = true;

  -- 4.2 pending_admin_email is unchanged.
  if v_email_after is distinct from v_email_before then
    raise exception 'FAIL 4.2: pending_admin_email changed after a rejected begin_setup';
  end if;

  -- 4.3 no app_settings column changed.
  if v_after is distinct from v_before then
    raise exception 'FAIL 4.3: app_settings changed after a rejected begin_setup';
  end if;
end $$;

-- -----------------------------------------------------------------------------
-- Check 5a: complete_setup rejects a missing session and a mismatched session
-- (req 5.4). Neither call creates a users or user_roles row.
-- -----------------------------------------------------------------------------
do $$
declare
  v_code text;
  v_error text;
  v_users_before bigint;
  v_users_after bigint;
  v_roles_before bigint;
  v_roles_after bigint;
begin
  -- Arrange: store a Pending Setup for the admin email.
  v_code := public.generate_setup_code();
  set local role anon;
  perform public.begin_setup(
    v_code,
    'Check Company',
    'Check Admin',
    'first-run-setup-check@example.invalid'
  );
  reset role;

  select count(*) into v_users_before from public.users where id = '6f1e0000-0000-4000-8000-00000000e5e1';
  select count(*) into v_roles_before from public.user_roles where user_id = '6f1e0000-0000-4000-8000-00000000e5e1';

  -- 5.1 no session: the claims are empty, so auth.uid() is null.
  perform set_config('request.jwt.claims', '', true);
  set local role authenticated;
  begin
    perform public.complete_setup();
  exception
    when others then
      v_error := sqlerrm;
  end;
  reset role;

  if v_error is distinct from 'no active session' then
    raise exception 'FAIL 5.1: complete_setup with no session raised %, expected no active session', coalesce(v_error, 'no error');
  end if;

  -- 5.2 session whose email differs from the Pending Setup email.
  v_error := null;
  perform set_config(
    'request.jwt.claims',
    jsonb_build_object(
      'sub', '6f1e0000-0000-4000-8000-00000000e5e1',
      'email', 'not-the-admin@example.invalid',
      'role', 'authenticated'
    )::text,
    true
  );
  set local role authenticated;
  begin
    perform public.complete_setup();
  exception
    when others then
      v_error := sqlerrm;
  end;
  reset role;
  perform set_config('request.jwt.claims', '', true);

  if v_error is distinct from 'no pending setup matches this session' then
    raise exception 'FAIL 5.2: complete_setup with a mismatched email raised %, expected no pending setup matches this session', coalesce(v_error, 'no error');
  end if;

  -- 5.3 both rejected calls left users and user_roles unchanged.
  select count(*) into v_users_after from public.users where id = '6f1e0000-0000-4000-8000-00000000e5e1';
  select count(*) into v_roles_after from public.user_roles where user_id = '6f1e0000-0000-4000-8000-00000000e5e1';

  if v_users_after <> v_users_before or v_roles_after <> v_roles_before then
    raise exception 'FAIL 5.3: rejected complete_setup calls changed users (% -> %) or user_roles (% -> %)',
      v_users_before, v_users_after, v_roles_before, v_roles_after;
  end if;
end $$;

-- -----------------------------------------------------------------------------
-- Check 5b: complete_setup with a matching session creates one admin user, one
-- ROLE_ADMIN link, and sets setup_completed (req 5.2).
-- -----------------------------------------------------------------------------
do $$
declare
  v_code text;
  v_users bigint;
  v_role_rows_for_user bigint;
  v_admin_role_rows bigint;
  v_completed boolean;
  v_pending text;
begin
  -- Arrange: store a Pending Setup for the admin email.
  v_code := public.generate_setup_code();
  set local role anon;
  perform public.begin_setup(
    v_code,
    'Check Company',
    'Check Admin',
    'first-run-setup-check@example.invalid'
  );
  reset role;

  -- Act: complete setup with a session whose email matches the Pending Setup.
  perform set_config(
    'request.jwt.claims',
    jsonb_build_object(
      'sub', '6f1e0000-0000-4000-8000-00000000e5e1',
      'email', 'first-run-setup-check@example.invalid',
      'role', 'authenticated'
    )::text,
    true
  );
  set local role authenticated;
  perform public.complete_setup();
  reset role;
  perform set_config('request.jwt.claims', '', true);

  -- 5.4 exactly one users row for the admin, with the pending email and name.
  select count(*) into v_users
    from public.users
   where id = '6f1e0000-0000-4000-8000-00000000e5e1'
     and email = 'first-run-setup-check@example.invalid'
     and fullname = 'Check Admin'
     and enabled;

  if v_users <> 1 then
    raise exception 'FAIL 5.4: expected one matching users row for the admin, found %', v_users;
  end if;

  -- 5.5 the admin has exactly one user_roles row, and it links to ROLE_ADMIN.
  select count(*) into v_role_rows_for_user
    from public.user_roles
   where user_id = '6f1e0000-0000-4000-8000-00000000e5e1';

  select count(*) into v_admin_role_rows
    from public.user_roles ur
    join public.roles r on r.id = ur.role_id
   where ur.user_id = '6f1e0000-0000-4000-8000-00000000e5e1'
     and r.name = 'ROLE_ADMIN';

  if v_role_rows_for_user <> 1 or v_admin_role_rows <> 1 then
    raise exception 'FAIL 5.5: expected one user_roles row linked to ROLE_ADMIN, found % row(s) for the user, % linked to ROLE_ADMIN',
      v_role_rows_for_user, v_admin_role_rows;
  end if;

  -- 5.6 setup is complete and the Pending Setup is cleared.
  select s.setup_completed, s.pending_admin_email
    into v_completed, v_pending
    from public.app_settings s
   where s.id = true;

  if v_completed is distinct from true or v_pending is not null then
    raise exception 'FAIL 5.6: expected setup_completed true and no pending email, got setup_completed=%, pending=%', v_completed, v_pending;
  end if;
end $$;

-- -----------------------------------------------------------------------------
-- Check 6: Property 1, completed setup is immutable (req 3.4, 5.3).
-- After setup completes, begin_setup and complete_setup both raise
-- 'setup is already complete', and no users, user_roles, or app_settings row changes.
-- Two representative inputs are checked. Each call is a fixed example.
-- -----------------------------------------------------------------------------
do $$
declare
  v_error_begin text;
  v_error_complete text;
  v_users_before jsonb;
  v_users_after jsonb;
  v_roles_before jsonb;
  v_roles_after jsonb;
  v_settings_before jsonb;
  v_settings_after jsonb;
begin
  -- Capture the full contents of each table before the calls.
  select coalesce(jsonb_agg(to_jsonb(u) order by u.id), '[]'::jsonb) into v_users_before from public.users u;
  select coalesce(jsonb_agg(to_jsonb(ur) order by ur.user_id, ur.role_id), '[]'::jsonb) into v_roles_before from public.user_roles ur;
  select to_jsonb(s) into v_settings_before from public.app_settings s where s.id = true;

  -- 6.1 anon calls begin_setup with a new company and admin. The completed check runs
  -- before the code check, so the code value does not matter here.
  set local role anon;
  begin
    perform public.begin_setup(
      'not-a-real-code',
      'Other Company',
      'Other Admin',
      'other-admin@example.invalid'
    );
  exception
    when others then
      v_error_begin := sqlerrm;
  end;
  reset role;

  if v_error_begin is distinct from 'setup is already complete' then
    raise exception 'FAIL 6.1: begin_setup after setup raised %, expected setup is already complete', coalesce(v_error_begin, 'no error');
  end if;

  -- 6.2 the admin session calls complete_setup again.
  perform set_config(
    'request.jwt.claims',
    jsonb_build_object(
      'sub', '6f1e0000-0000-4000-8000-00000000e5e1',
      'email', 'first-run-setup-check@example.invalid',
      'role', 'authenticated'
    )::text,
    true
  );
  set local role authenticated;
  begin
    perform public.complete_setup();
  exception
    when others then
      v_error_complete := sqlerrm;
  end;
  reset role;
  perform set_config('request.jwt.claims', '', true);

  if v_error_complete is distinct from 'setup is already complete' then
    raise exception 'FAIL 6.2: complete_setup after setup raised %, expected setup is already complete', coalesce(v_error_complete, 'no error');
  end if;

  -- 6.3 no table changed.
  select coalesce(jsonb_agg(to_jsonb(u) order by u.id), '[]'::jsonb) into v_users_after from public.users u;
  select coalesce(jsonb_agg(to_jsonb(ur) order by ur.user_id, ur.role_id), '[]'::jsonb) into v_roles_after from public.user_roles ur;
  select to_jsonb(s) into v_settings_after from public.app_settings s where s.id = true;

  if v_users_after is distinct from v_users_before then
    raise exception 'FAIL 6.3: public.users changed after the rejected calls';
  end if;

  if v_roles_after is distinct from v_roles_before then
    raise exception 'FAIL 6.3: public.user_roles changed after the rejected calls';
  end if;

  if v_settings_after is distinct from v_settings_before then
    raise exception 'FAIL 6.3: app_settings changed after the rejected calls';
  end if;
end $$;

-- -----------------------------------------------------------------------------
-- Check 7: public.users has no password column (req 7.2).
-- -----------------------------------------------------------------------------
do $$
declare
  v_count int;
begin
  select count(*) into v_count
    from information_schema.columns c
   where c.table_schema = 'public'
     and c.table_name = 'users'
     and c.column_name = 'password';

  if v_count <> 0 then
    raise exception 'FAIL 7.1: public.users still has a password column';
  end if;
end $$;

-- -----------------------------------------------------------------------------
-- Check 8: ID column types match the design (Data Models).
-- users.id, user_roles.user_id, user_roles.role_id, and roles.id are character
-- varying. roles.id is included because complete_setup joins on it.
-- -----------------------------------------------------------------------------
do $$
declare
  r record;
  v_found int := 0;
begin
  for r in
    select c.table_name::text as table_name,
           c.column_name::text as column_name,
           c.data_type::text as data_type
      from information_schema.columns c
     where c.table_schema = 'public'
       and (c.table_name::text, c.column_name::text) in (
         ('users', 'id'),
         ('user_roles', 'user_id'),
         ('user_roles', 'role_id'),
         ('roles', 'id')
       )
  loop
    v_found := v_found + 1;
    if r.data_type <> 'character varying' then
      raise exception 'FAIL 8.1: %.% is %, expected character varying', r.table_name, r.column_name, r.data_type;
    end if;
  end loop;

  if v_found <> 4 then
    raise exception 'FAIL 8.2: found % of the 4 expected ID columns', v_found;
  end if;
end $$;

-- -----------------------------------------------------------------------------
-- Cleanup: remove the test admin rows and reset app_settings to the post-migration
-- state. The deletes run before the commit, so a failure here rolls back the run.
-- -----------------------------------------------------------------------------
do $$
begin
  delete from public.user_roles where user_id = '6f1e0000-0000-4000-8000-00000000e5e1';
  delete from public.users where id = '6f1e0000-0000-4000-8000-00000000e5e1';

  update public.app_settings
     set setup_completed = false,
         setup_code_hash = null,
         company_name = null,
         pending_admin_email = null,
         pending_admin_fullname = null,
         pending_requested_at = null,
         setup_completed_at = null
   where id = true;

  -- 9.1 the test rows are gone.
  if exists (select 1 from public.users where id = '6f1e0000-0000-4000-8000-00000000e5e1')
     or exists (select 1 from public.user_roles where user_id = '6f1e0000-0000-4000-8000-00000000e5e1') then
    raise exception 'FAIL 9.1: test user rows remain after cleanup';
  end if;

  -- 9.2 setup is reset to not complete.
  if exists (select 1 from public.app_settings where id = true and setup_completed) then
    raise exception 'FAIL 9.2: setup_completed is still true after cleanup';
  end if;
end $$;

commit;

do $$
begin
  raise notice 'all checks passed';
end $$;
