-- Minimal stand-ins for the Supabase pieces the migrations need, for a throwaway local Postgres (14+).
-- Never run this on a real Supabase project, which already has all of it.
-- Use: initdb -D /tmp/hdpg && pg_ctl -D /tmp/hdpg -o "-p 54999 -k /tmp" start && createdb -h /tmp -p 54999 hd
--      psql -h /tmp -p 54999 -d hd -v ON_ERROR_STOP=1 -f supabase/tests/local_stub.sql
--      for f in supabase/migrations/*.sql; do psql -h /tmp -p 54999 -d hd -v ON_ERROR_STOP=1 -q -f "$f"; done
--      psql -h /tmp -p 54999 -d hd -v ON_ERROR_STOP=1 -f supabase/tests/tenant_checks.sql
do $$ begin
  if not exists (select 1 from pg_roles where rolname = 'anon') then create role anon nologin; end if;
  if not exists (select 1 from pg_roles where rolname = 'authenticated') then create role authenticated nologin; end if;
end $$;
create schema auth;
create table auth.users (id uuid primary key, email text, last_sign_in_at timestamptz);
create function auth.uid() returns uuid language sql stable as
  $$ select nullif(nullif(current_setting('request.jwt.claims', true), '')::json ->> 'sub', '')::uuid $$;
create function auth.jwt() returns jsonb language sql stable as
  $$ select coalesce(nullif(current_setting('request.jwt.claims', true), ''), '{}')::jsonb $$;
grant usage on schema auth to anon, authenticated;
grant usage on schema public to anon, authenticated;
create schema storage;
create table storage.buckets (id text primary key, name text, public boolean, file_size_limit bigint, allowed_mime_types text[]);
create table storage.objects (id uuid primary key default gen_random_uuid(), bucket_id text, name text);
create function storage.foldername(name text) returns text[] language sql immutable as $$ select string_to_array(name, '/') $$;
alter table storage.objects enable row level security;
grant usage on schema storage to anon, authenticated;
grant select on storage.buckets to anon, authenticated;
grant select, insert, update, delete on storage.objects to anon, authenticated;
