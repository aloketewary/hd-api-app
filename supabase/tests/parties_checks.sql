-- =============================================================================
-- Parties checks (migration 20270103000000_parties.sql): save_party, list_parties and who may read or write.
-- Run after every migration, with psql -v ON_ERROR_STOP=1. One transaction, ends with ROLLBACK.
-- Failure convention: 'FAIL <id>: <reason>'.
-- Fixtures: tenant party-a with owner-a (Admin), bill-a (Billing: parties.manage), audit-a (Auditor: no parties access);
-- tenant party-b with owner-b.
-- =============================================================================
begin;
create function pg_temp.act_as(p_user text) returns void language plpgsql as $$
begin
  perform set_config('request.jwt.claims',
    case when p_user is null then '{}' else json_build_object('sub', p_user)::text end, true);
end $$;
do $$
declare
  v_a uuid;
  v_b uuid;
begin
  insert into public.tenants (slug, name) values ('party-a', 'Party A') returning id into v_a;
  insert into public.tenants (slug, name) values ('party-b', 'Party B') returning id into v_b;
  insert into auth.users (id, email) values
    ('9a470000-0000-4000-8000-00000000a001', 'owner-a@example.invalid'),
    ('9a470000-0000-4000-8000-00000000a002', 'bill-a@example.invalid'),
    ('9a470000-0000-4000-8000-00000000a003', 'audit-a@example.invalid'),
    ('9a470000-0000-4000-8000-00000000b001', 'owner-b@example.invalid');
  insert into public.users (id, tenant_id, email, full_name, role_id)
  select x.id::uuid, x.tenant, x.email, x.full_name, r.id
    from (values
      ('9a470000-0000-4000-8000-00000000a001', v_a, 'owner-a@example.invalid', 'Owner A', 'Admin'),
      ('9a470000-0000-4000-8000-00000000a002', v_a, 'bill-a@example.invalid', 'Bill A', 'Billing'),
      ('9a470000-0000-4000-8000-00000000a003', v_a, 'audit-a@example.invalid', 'Audit A', 'Auditor'),
      ('9a470000-0000-4000-8000-00000000b001', v_b, 'owner-b@example.invalid', 'Owner B', 'Admin')
    ) as x (id, tenant, email, full_name, role_name)
    join public.roles as r on r.tenant_id = x.tenant and r.name = x.role_name;
end $$;
-- P1 saving: trims, normalises and reads back.
do $$
declare
  v_id uuid;
  r record;
begin
  set local role authenticated;
  perform pg_temp.act_as('9a470000-0000-4000-8000-00000000a001');
  v_id := public.save_party(null, '  Ramesh Traders  ', ' 98200 11111 ', ' Ramesh@Shop.test ', ' 27aapfu0939f1zv ', ' Shop 4 ', ' Pune ', '  ', true, false, true);
  select * into r from public.parties where id = v_id;
  if r.name <> 'Ramesh Traders' or r.phone <> '98200 11111' or r.gstin <> '27AAPFU0939F1ZV' or r.city <> 'Pune'
     or r.address <> 'Shop 4' or r.notes is not null or not r.is_customer or r.is_contractor or not r.is_supplier or not r.is_active then
    raise exception 'FAIL P1.1: saved row is wrong: %', r;
  end if;
  if r.created_by is distinct from '9a470000-0000-4000-8000-00000000a001'::uuid then
    raise exception 'FAIL P1.2: created_by was not stamped';
  end if;
  perform public.save_party(v_id, 'Ramesh & Sons', null, null, null, null, null, 'Pays on Friday', false, true, false, false);
  select * into r from public.parties where id = v_id;
  if r.name <> 'Ramesh & Sons' or r.phone is not null or r.is_customer or not r.is_contractor or r.is_active or r.notes <> 'Pays on Friday' then
    raise exception 'FAIL P1.3: update did not apply: %', r;
  end if;
  reset role;
end $$;
-- P2 validation says what is wrong.
do $$
declare
  v_msg text;
begin
  set local role authenticated;
  perform pg_temp.act_as('9a470000-0000-4000-8000-00000000a001');
  begin perform public.save_party(null, '   ', null, null, null, null, null, null, true, false, false);
    raise exception 'FAIL P2.1: empty name accepted';
  exception when raise_exception then if sqlerrm <> 'Enter a name of 1 to 200 characters.' then raise; end if; end;
  begin perform public.save_party(null, 'X', null, 'not-an-email', null, null, null, null, true, false, false);
    raise exception 'FAIL P2.2: bad email accepted';
  exception when raise_exception then if sqlerrm <> 'Enter a valid email address.' then raise; end if; end;
  begin perform public.save_party(null, 'X', null, null, '12345', null, null, null, true, false, false);
    raise exception 'FAIL P2.3: bad GSTIN accepted';
  exception when raise_exception then if sqlerrm not like 'A GSTIN has 15 letters%' then raise; end if; end;
  begin perform public.save_party(null, 'X', null, null, null, null, null, null, false, false, false);
    raise exception 'FAIL P2.4: a party of no kind accepted';
  exception when raise_exception then if sqlerrm <> 'Choose at least one: customer, contractor or supplier.' then raise; end if; end;
  begin perform public.save_party(null, 'X', repeat('1', 31), null, null, null, null, null, true, false, false);
    raise exception 'FAIL P2.5: a 31 character phone accepted';
  exception when raise_exception then if sqlerrm <> 'A phone number can have 30 characters at most.' then raise; end if; end;
  begin perform public.save_party('00000000-0000-4000-8000-000000000001', 'X', null, null, null, null, null, null, true, false, false);
    raise exception 'FAIL P2.6: unknown id accepted';
  exception when raise_exception then if sqlerrm <> 'That contact no longer exists.' then raise; end if; end;
  reset role;
end $$;
-- P3 listing: filters, search, paging, inactive hidden by default.
do $$
declare
  v_n int;
  v_total bigint;
begin
  set local role authenticated;
  perform pg_temp.act_as('9a470000-0000-4000-8000-00000000a001');
  perform public.save_party(null, 'Anita Builders', '99999 00000', null, null, null, 'Mumbai', null, true, true, false);
  perform public.save_party(null, 'Zed Supplies', null, null, null, null, 'Pune', null, false, false, true);
  -- Ramesh & Sons is inactive from P1.
  select count(*) into v_n from public.list_parties();
  if v_n <> 2 then raise exception 'FAIL P3.1: % active parties listed, expected 2', v_n; end if;
  select count(*) into v_n from public.list_parties('', 'all', true);
  if v_n <> 3 then raise exception 'FAIL P3.2: % parties with inactive, expected 3', v_n; end if;
  select count(*) into v_n from public.list_parties('', 'supplier');
  if v_n <> 1 then raise exception 'FAIL P3.3: supplier filter returned %', v_n; end if;
  select count(*) into v_n from public.list_parties('', 'contractor', true);
  if v_n <> 2 then raise exception 'FAIL P3.4: contractor filter with inactive returned %', v_n; end if;
  select count(*) into v_n from public.list_parties('99999');
  if v_n <> 1 then raise exception 'FAIL P3.5: phone search returned %', v_n; end if;
  select count(*) into v_n from public.list_parties('pune');
  if v_n <> 1 then raise exception 'FAIL P3.6: city search returned % (inactive Ramesh must not show)', v_n; end if;
  select total_count into v_total from public.list_parties('', 'all', true, 1, 1);
  if v_total <> 3 then raise exception 'FAIL P3.7: total_count is %', v_total; end if;
  if (select name from public.list_parties('', 'all', true, 1, 0)) <> 'Anita Builders' then
    raise exception 'FAIL P3.8: first page is not alphabetical with active first';
  end if;
  reset role;
end $$;
-- P4 who may do what.
do $$
declare
  v_id uuid;
  v_n int;
begin
  set local role authenticated;
  -- Billing holds parties.manage.
  perform pg_temp.act_as('9a470000-0000-4000-8000-00000000a002');
  v_id := public.save_party(null, 'Counter customer', null, null, null, null, null, null, true, false, false);
  select count(*) into v_n from public.list_parties();
  if v_n <> 3 then raise exception 'FAIL P4.1: billing sees % parties', v_n; end if;
  -- Auditor holds bills.view, so it can read the contacts that appear on bills, but it cannot change them (P4.3 to P4.5).
  perform pg_temp.act_as('9a470000-0000-4000-8000-00000000a003');
  select count(*) into v_n from public.list_parties('', 'all', true);
  if v_n <> 4 then raise exception 'FAIL P4.2: auditor reads % parties, expected 4', v_n; end if;
  begin perform public.save_party(null, 'Sneaky', null, null, null, null, null, null, true, false, false);
    raise exception 'FAIL P4.3: auditor saved a party';
  exception when raise_exception then if sqlerrm <> 'You are not allowed to change contacts.' then raise; end if; end;
  begin insert into public.parties (name) values ('Direct');
    raise exception 'FAIL P4.4: auditor inserted directly';
  exception when insufficient_privilege then null; end;
  begin delete from public.parties;
    raise exception 'FAIL P4.5: delete is allowed';
  exception when insufficient_privilege then null; end;
  -- Another workspace sees none of them and cannot change them.
  perform pg_temp.act_as('9a470000-0000-4000-8000-00000000b001');
  select count(*) into v_n from public.list_parties('', 'all', true);
  if v_n <> 0 then raise exception 'FAIL P4.6: another tenant reads % parties', v_n; end if;
  begin perform public.save_party(v_id, 'Hijacked', null, null, null, null, null, null, true, false, false);
    raise exception 'FAIL P4.7: another tenant changed a party';
  exception when raise_exception then if sqlerrm <> 'That contact no longer exists.' then raise; end if; end;
  reset role;
  set local role anon;
  begin perform public.list_parties();
    raise exception 'FAIL P4.8: anon may list parties';
  exception when insufficient_privilege then null; end;
  begin perform public.save_party(null, 'Anon', null, null, null, null, null, null, true, false, false);
    raise exception 'FAIL P4.9: anon may save parties';
  exception when insufficient_privilege then null; end;
  reset role;
end $$;
rollback;
