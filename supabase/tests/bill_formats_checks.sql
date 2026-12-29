-- =============================================================================
-- Bill format checks (migration 20270122000000_bill_formats.sql): the defaults, set_location_bill_formats and who may use it,
-- and that clients cannot write the columns straight to the table.
-- Run after every migration, with psql -v ON_ERROR_STOP=1. One transaction, ends with ROLLBACK.
-- Failure convention: 'FAIL <id>: <reason>'.
-- Fixtures, tenant fmt-a: owner-a (Admin), manager-a (Store Manager: locations.manage, no settings.manage). One location.
-- =============================================================================
begin;
create function pg_temp.act_as(p_user text) returns void language plpgsql as $$
begin
  perform set_config('request.jwt.claims',
    case when p_user is null then '{}' else json_build_object('sub', p_user)::text end, true);
end $$;
create function pg_temp.expect_fail(p_id text, p_sql text, p_like text) returns void language plpgsql as $$
begin
  begin
    execute p_sql;
  exception when others then
    if sqlerrm not like p_like then
      raise exception 'FAIL %: wrong error "%", expected "%"', p_id, sqlerrm, p_like;
    end if;
    return;
  end;
  raise exception 'FAIL %: no error, expected "%"', p_id, p_like;
end $$;
do $$
declare
  v_a uuid;
begin
  insert into public.tenants (slug, name) values ('fmt-a', 'Fmt A') returning id into v_a;
  update public.tenant_subscriptions set plan_code = 'standard' where tenant_id = v_a;
  insert into auth.users (id, email) values
    ('7f700000-0000-4000-8000-00000000a001', 'owner-a@example.invalid'),
    ('7f700000-0000-4000-8000-00000000a002', 'manager-a@example.invalid');
  insert into public.users (id, tenant_id, email, full_name, role_id)
  select x.id::uuid, v_a, x.email, x.full_name, r.id
    from (values
      ('7f700000-0000-4000-8000-00000000a001', 'owner-a@example.invalid', 'Owner A', 'Admin'),
      ('7f700000-0000-4000-8000-00000000a002', 'manager-a@example.invalid', 'Manager A', 'Store Manager')
    ) as x (id, email, full_name, role_name)
    join public.roles as r on r.tenant_id = v_a and r.name = x.role_name;
  perform set_config('fx.loc', (select l.id::text from public.locations as l where l.tenant_id = v_a limit 1), true);
end $$;
-- F1 a location starts with the A4 invoice and the 80 mm receipt, A4 first.
do $$
begin
  if (select l.bill_formats from public.locations as l where l.id = current_setting('fx.loc')::uuid) <> array['a4-classic', 'thermal-80']
     or (select l.default_bill_format from public.locations as l where l.id = current_setting('fx.loc')::uuid) <> 'a4-classic' then
    raise exception 'FAIL F1.1: the starting formats are not the A4 invoice and the 80 mm receipt';
  end if;
end $$;
-- F2 an admin sets the formats. Repeats and spaces are dropped and the chosen order is kept.
do $$
declare
  v_loc uuid := current_setting('fx.loc')::uuid;
begin
  set local role authenticated;
  perform pg_temp.act_as('7f700000-0000-4000-8000-00000000a001');
  perform public.set_location_bill_formats(v_loc, array['thermal-58', ' dot-matrix-full', 'thermal-58', 'a4-classic'], 'dot-matrix-full');
  reset role;
  if (select l.bill_formats from public.locations as l where l.id = v_loc) <> array['thermal-58', 'dot-matrix-full', 'a4-classic']
     or (select l.default_bill_format from public.locations as l where l.id = v_loc) <> 'dot-matrix-full' then
    raise exception 'FAIL F2.1: formats were %', (select l.bill_formats from public.locations as l where l.id = v_loc);
  end if;
end $$;
-- F3 refused: nothing chosen, a default that is not chosen, odd text, too many, an unknown location.
do $$
declare
  v_loc uuid := current_setting('fx.loc')::uuid;
begin
  set local role authenticated;
  perform pg_temp.act_as('7f700000-0000-4000-8000-00000000a001');
  perform pg_temp.expect_fail('F3.1', format('select public.set_location_bill_formats(%L, %L, %L)', v_loc, '{}', 'a4-classic'), 'Choose at least one bill format.');
  perform pg_temp.expect_fail('F3.2', format('select public.set_location_bill_formats(%L, %L, %L)', v_loc, '{a4-classic}', 'thermal-80'), 'The default format must be one of the chosen formats.');
  perform pg_temp.expect_fail('F3.3', format('select public.set_location_bill_formats(%L, %L, %L)', v_loc, '{"A4 Classic"}', 'A4 Classic'), 'Those bill formats are not allowed.');
  perform pg_temp.expect_fail('F3.4', format('select public.set_location_bill_formats(%L, %L, %L)', v_loc, '{a,b,c,d,e,f,g,h,i}', 'a'), 'Those bill formats are not allowed.');
  perform pg_temp.expect_fail('F3.5', format('select public.set_location_bill_formats(%L, %L, %L)', gen_random_uuid(), '{a4-classic}', 'a4-classic'), 'That location was not found.');
  reset role;
end $$;
-- F4 only settings.manage may change formats, and nobody writes the columns straight to the table.
do $$
declare
  v_loc uuid := current_setting('fx.loc')::uuid;
begin
  set local role authenticated;
  perform pg_temp.act_as('7f700000-0000-4000-8000-00000000a002');
  perform pg_temp.expect_fail('F4.1', format('select public.set_location_bill_formats(%L, %L, %L)', v_loc, '{a4-classic}', 'a4-classic'), 'permission denied');
  perform pg_temp.act_as('7f700000-0000-4000-8000-00000000a001');
  perform pg_temp.expect_fail('F4.2', format('update public.locations set default_bill_format = %L where id = %L', 'a4-classic', v_loc), 'Bill formats are changed in Settings.');
  perform pg_temp.expect_fail('F4.3', format('update public.locations set bill_formats = %L where id = %L', '{a4-classic}', v_loc), 'Bill formats are changed in Settings.');
  reset role;
end $$;
rollback;
