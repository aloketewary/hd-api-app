-- =============================================================================
-- Khata checks (migration 20270109000000_khata.sql): opening balances, collect_payment, void_collection, the credit list and
-- statement, bills that follow their collections, and who may do what.
-- Run after every migration, with psql -v ON_ERROR_STOP=1. One transaction, ends with ROLLBACK.
-- Failure convention: 'FAIL <id>: <reason>'.
--
-- Fixtures, tenant kha-a (standard plan): owner-a (Admin), counter-a (Billing: bills.create, khata.view and collect),
-- acct-a (Accountant: khata.view and collect, bills.view), audit-a (Auditor: khata.view, bills.view), sales-a (Sales: no khata
-- permission), scoped-a (custom: khata.view, khata.collect, bills.view, only Market store). Tenant kha-b: owner-b.
-- Catalog: Nut (sells 5, no tax), 1000 at Main store and at Market store.
-- Customers: Ramesh and Anita. Bills (credit = what was not paid when the bill was made):
--   B1 Main, Ramesh, 100 nuts = 500, paid 200, credit 300     B2 Main, Ramesh, 40 nuts = 200, paid 0, credit 200
--   B3 Market, Ramesh, 20 nuts = 100, paid 0, credit 100      B4 Main, Anita, 10 nuts = 50, paid 50, no credit
--   B5 Main, Anita, 20 nuts = 100, paid 0, credit 100
-- =============================================================================
begin;
create function pg_temp.act_as(p_user text) returns void language plpgsql as $$
begin
  perform set_config('request.jwt.claims',
    case when p_user is null then '{}' else json_build_object('sub', p_user)::text end, true);
end $$;
create function pg_temp.fx(p_name text) returns uuid language sql as $$ select current_setting('fx.' || p_name)::uuid $$;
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
create function pg_temp.bill_row(p_name text) returns public.bills language sql as $$ select b.* from public.bills as b where b.id = pg_temp.fx(p_name) $$;
do $$
declare
  v_a uuid;
  v_b uuid;
  v_scoped uuid;
begin
  insert into public.tenants (slug, name) values ('kha-a', 'Kha A') returning id into v_a;
  update public.tenant_subscriptions set plan_code = 'standard' where tenant_id = v_a;
  insert into public.tenants (slug, name) values ('kha-b', 'Kha B') returning id into v_b;
  insert into auth.users (id, email) values
    ('4a1a0000-0000-4000-8000-00000000a001', 'owner-a@example.invalid'),
    ('4a1a0000-0000-4000-8000-00000000a002', 'counter-a@example.invalid'),
    ('4a1a0000-0000-4000-8000-00000000a003', 'acct-a@example.invalid'),
    ('4a1a0000-0000-4000-8000-00000000a004', 'audit-a@example.invalid'),
    ('4a1a0000-0000-4000-8000-00000000a005', 'sales-a@example.invalid'),
    ('4a1a0000-0000-4000-8000-00000000a006', 'scoped-a@example.invalid'),
    ('4a1a0000-0000-4000-8000-00000000b001', 'owner-b@example.invalid');
  insert into public.roles (tenant_id, name, description) values (v_a, 'Market collector', 'Test: credit at one store.') returning id into v_scoped;
  insert into public.role_permissions (tenant_id, role_id, permission_code) values
    (v_a, v_scoped, 'khata.view'), (v_a, v_scoped, 'khata.collect'), (v_a, v_scoped, 'bills.view');
  insert into public.users (id, tenant_id, email, full_name, role_id)
  select x.id::uuid, x.tenant, x.email, x.full_name, r.id
    from (values
      ('4a1a0000-0000-4000-8000-00000000a001', v_a, 'owner-a@example.invalid', 'Owner A', 'Admin'),
      ('4a1a0000-0000-4000-8000-00000000a002', v_a, 'counter-a@example.invalid', 'Counter A', 'Billing'),
      ('4a1a0000-0000-4000-8000-00000000a003', v_a, 'acct-a@example.invalid', 'Accountant A', 'Accountant'),
      ('4a1a0000-0000-4000-8000-00000000a004', v_a, 'audit-a@example.invalid', 'Audit A', 'Auditor'),
      ('4a1a0000-0000-4000-8000-00000000a005', v_a, 'sales-a@example.invalid', 'Sales A', 'Sales'),
      ('4a1a0000-0000-4000-8000-00000000a006', v_a, 'scoped-a@example.invalid', 'Scoped A', 'Market collector'),
      ('4a1a0000-0000-4000-8000-00000000b001', v_b, 'owner-b@example.invalid', 'Owner B', 'Admin')
    ) as x (id, tenant, email, full_name, role_name)
    join public.roles as r on r.tenant_id = x.tenant and r.name = x.role_name;
end $$;
do $$
declare
  v_pc uuid;
  v_main uuid;
  v_market uuid;
  v_nut uuid;
  v_ramesh uuid;
  v_anita uuid;
  function_line jsonb;
begin
  set local role authenticated;
  perform pg_temp.act_as('4a1a0000-0000-4000-8000-00000000a001');
  select u.id into v_pc from public.product_units as u where u.symbol = 'pc';
  select l.id into v_main from public.locations as l order by l.created_at limit 1;
  insert into public.locations (name, kind, created_at) values ('Market store', 'store', now() + interval '1 minute') returning id into v_market;
  v_nut := public.save_variant(null, 'Nut', null, 'NT-1', 'M8', v_pc, 1000, 2, 4, 5, false, 0);
  perform public.set_stock(v_nut, v_market, 1000, null, 'Count');
  perform public.set_user_locations('4a1a0000-0000-4000-8000-00000000a006', false, array[v_market]);
  v_ramesh := public.save_party(null, 'Ramesh', '98200 11111', null, null, null, 'Pune', null, true, false, false);
  v_anita := public.save_party(null, 'Anita', null, null, null, null, null, null, true, false, false);
  perform set_config('fx.main', v_main::text, true);
  perform set_config('fx.market', v_market::text, true);
  perform set_config('fx.nut', v_nut::text, true);
  perform set_config('fx.ramesh', v_ramesh::text, true);
  perform set_config('fx.anita', v_anita::text, true);
  perform set_config('fx.b1', public.create_bill(gen_random_uuid(), v_main, v_ramesh, jsonb_build_array(jsonb_build_object('variant_id', v_nut, 'quantity', 100)), jsonb_build_array(jsonb_build_object('mode', 'cash', 'amount', 200)))::text, true);
  perform pg_sleep(0.01);
  perform set_config('fx.b2', public.create_bill(gen_random_uuid(), v_main, v_ramesh, jsonb_build_array(jsonb_build_object('variant_id', v_nut, 'quantity', 40)), '[]')::text, true);
  perform set_config('fx.b3', public.create_bill(gen_random_uuid(), v_market, v_ramesh, jsonb_build_array(jsonb_build_object('variant_id', v_nut, 'quantity', 20)), '[]')::text, true);
  perform set_config('fx.b4', public.create_bill(gen_random_uuid(), v_main, v_anita, jsonb_build_array(jsonb_build_object('variant_id', v_nut, 'quantity', 10)), jsonb_build_array(jsonb_build_object('mode', 'cash', 'amount', 50)))::text, true);
  perform set_config('fx.b5', public.create_bill(gen_random_uuid(), v_main, v_anita, jsonb_build_array(jsonb_build_object('variant_id', v_nut, 'quantity', 20)), '[]')::text, true);
  reset role;
  -- now() is fixed in a transaction, so spread the bills over time. B1 is the oldest.
  update public.bills set created_at = now() - interval '5 days' where id = pg_temp.fx('b1');
  update public.bills set created_at = now() - interval '4 days' where id = pg_temp.fx('b2');
  update public.bills set created_at = now() - interval '3 days' where id = pg_temp.fx('b3');
  update public.bills set created_at = now() - interval '2 days' where id = pg_temp.fx('b4');
  update public.bills set created_at = now() - interval '1 day' where id = pg_temp.fx('b5');
end $$;
-- K1 the credit before any collection: nothing yet is opening, and the list only holds people who owe.
do $$
declare
  r record;
begin
  set local role authenticated;
  perform pg_temp.act_as('4a1a0000-0000-4000-8000-00000000a002');
  select * into r from public.list_credit_parties() limit 1;
  if r.name <> 'Ramesh' or r.owed <> 600 or r.open_bills <> 3 or r.total_owed <> 700 or r.total_count <> 2 then
    raise exception 'FAIL K1.1: first row is % / % / % / % / %', r.name, r.owed, r.open_bills, r.total_owed, r.total_count;
  end if;
  if (select string_agg(name || ':' || owed, ',' order by owed desc) from public.list_credit_parties()) <> 'Ramesh:600.00,Anita:100.00' then raise exception 'FAIL K1.2: list is wrong'; end if;
  if (select count(*) from public.list_credit_parties('anit')) <> 1 or (select count(*) from public.list_credit_parties('zzz')) <> 0 then raise exception 'FAIL K1.3: search is wrong'; end if;
  -- The dashboard figure follows.
  if (select credit_outstanding from public.sales_summary()) <> 700 then raise exception 'FAIL K1.4: dashboard credit is %', (select credit_outstanding from public.sales_summary()); end if;
  reset role;
end $$;
-- K2 opening balance.
do $$
declare
  v_ramesh uuid := pg_temp.fx('ramesh');
  r record;
begin
  set local role authenticated;
  perform pg_temp.act_as('4a1a0000-0000-4000-8000-00000000a003');
  perform public.set_party_opening_balance(v_ramesh, 120, (now() - interval '30 days')::date);
  perform public.set_party_opening_balance(v_ramesh, 150, null);
  select * into r from public.get_party_credit(v_ramesh) as j, jsonb_to_record(j) as x("openingBalance" numeric, "openingOpen" numeric, outstanding numeric, "openingAsOf" date);
  if r."openingBalance" <> 150 or r."openingOpen" <> 150 or r.outstanding <> 750 or r."openingAsOf" <> (now() - interval '30 days')::date then
    raise exception 'FAIL K2.1: opening is % / % / % / %', r."openingBalance", r."openingOpen", r.outstanding, r."openingAsOf";
  end if;
  if (select credit_outstanding from public.sales_summary()) <> 850 then raise exception 'FAIL K2.2: dashboard credit is %', (select credit_outstanding from public.sales_summary()); end if;
  perform pg_temp.expect_fail('K2.3', format($q$select public.set_party_opening_balance(%L, -1)$q$, v_ramesh), 'An opening balance is an amount%');
  perform pg_temp.expect_fail('K2.4', format($q$select public.set_party_opening_balance(%L, null)$q$, v_ramesh), 'An opening balance is an amount%');
  perform pg_temp.expect_fail('K2.5', format($q$select public.set_party_opening_balance(%L, 5)$q$, gen_random_uuid()), 'That customer no longer exists.');
  -- Credit sorts oldest first, and the opening balance counts as the oldest.
  if (select oldest_at::date from public.list_credit_parties() where name = 'Ramesh') <> (now() - interval '30 days')::date then raise exception 'FAIL K2.6: oldest is the opening date'; end if;
  perform pg_temp.act_as('4a1a0000-0000-4000-8000-00000000a004');
  perform pg_temp.expect_fail('K2.7', format($q$select public.set_party_opening_balance(%L, 5)$q$, v_ramesh), 'You are not allowed to record collections.');
  perform pg_temp.act_as('4a1a0000-0000-4000-8000-00000000b001');
  perform pg_temp.expect_fail('K2.8', format($q$select public.set_party_opening_balance(%L, 5)$q$, v_ramesh), 'That customer no longer exists.');
  reset role;
end $$;
-- K3 collecting: the oldest credit first. 400 clears the opening balance (150) and 250 of B1.
do $$
declare
  v_c uuid;
  v_again uuid;
  c record;
  b record;
begin
  set local role authenticated;
  perform pg_temp.act_as('4a1a0000-0000-4000-8000-00000000a002');
  v_c := public.collect_payment('c0110000-0000-4000-8000-000000000001', pg_temp.fx('ramesh'), pg_temp.fx('main'), 'cash', 400, ' ', ' Part payment ');
  perform set_config('fx.c1', v_c::text, true);
  -- The same request again returns the same collection and changes nothing.
  v_again := public.collect_payment('c0110000-0000-4000-8000-000000000001', pg_temp.fx('ramesh'), pg_temp.fx('main'), 'cash', 400);
  if v_again <> v_c then raise exception 'FAIL K3.1: a repeated request made a new collection'; end if;
  reset role;
  select * into c from public.party_collections where id = v_c;
  if c.amount <> 400 or c.opening_amount <> 150 or c.status <> 'final' or c.reference is not null or c.note <> 'Part payment' or c.location_id <> pg_temp.fx('main') then
    raise exception 'FAIL K3.2: collection is % / % / % / %', c.amount, c.opening_amount, c.reference, c.note;
  end if;
  if (select opening_open from public.parties where id = pg_temp.fx('ramesh')) <> 0 then raise exception 'FAIL K3.3: opening balance not cleared'; end if;
  b := pg_temp.bill_row('b1');
  if b.paid_total <> 450 or b.balance <> 50 or b.paid_total + b.balance <> b.grand_total then raise exception 'FAIL K3.4: B1 is paid % / owes %', b.paid_total, b.balance; end if;
  if (pg_temp.bill_row('b2')).balance <> 200 or (pg_temp.bill_row('b3')).balance <> 100 then raise exception 'FAIL K3.5: a later bill was touched'; end if;
  if (select count(*) || ':' || sum(amount) from public.collection_allocations where collection_id = v_c) <> '1:250.00' then raise exception 'FAIL K3.6: allocations are wrong'; end if;
  -- A second collection continues where the first stopped: B1 50, then B2 50.
  set local role authenticated;
  perform pg_temp.act_as('4a1a0000-0000-4000-8000-00000000a003');
  v_c := public.collect_payment('c0110000-0000-4000-8000-000000000002', pg_temp.fx('ramesh'), pg_temp.fx('main'), 'upi', 100, 'UTR1');
  perform set_config('fx.c2', v_c::text, true);
  reset role;
  if (pg_temp.bill_row('b1')).balance <> 0 or (pg_temp.bill_row('b1')).paid_total <> 500 or (pg_temp.bill_row('b2')).balance <> 150 then raise exception 'FAIL K3.7: second collection went to the wrong bills'; end if;
  if (select count(*) from public.collection_allocations where collection_id = v_c) <> 2 then raise exception 'FAIL K3.8: second collection allocations'; end if;
  if (select reference from public.party_collections where id = v_c) <> 'UTR1' then raise exception 'FAIL K3.9: reference'; end if;
end $$;
-- K4 what is refused.
do $$
declare
  v_r uuid := pg_temp.fx('ramesh');
  v_main uuid := pg_temp.fx('main');
  v_q text := $q$select public.collect_payment(gen_random_uuid(), %L, %L, %L, %s, '', '', %L)$q$;
begin
  set local role authenticated;
  perform pg_temp.act_as('4a1a0000-0000-4000-8000-00000000a002');
  -- Ramesh now owes B2 150 and B3 100.
  perform pg_temp.expect_fail('K4.1', format(v_q, v_r, v_main, 'cash', 250.01, null), 'The amount is more than the customer owes (250.00).');
  perform pg_temp.expect_fail('K4.2', format(v_q, v_r, v_main, 'cash', 0, null), 'Enter an amount above zero.');
  perform pg_temp.expect_fail('K4.3', format(v_q, v_r, v_main, 'cash', -5, null), 'Enter an amount above zero.');
  perform pg_temp.expect_fail('K4.4', format(v_q, v_r, v_main, 'cheque', 5, null), 'Choose how the money was paid.');
  perform pg_temp.expect_fail('K4.5', format(v_q, gen_random_uuid(), v_main, 'cash', 5, null), 'That customer no longer exists.');
  perform pg_temp.expect_fail('K4.6', format(v_q, v_r, gen_random_uuid(), 'cash', 5, null), 'Choose an active store or warehouse.');
  perform pg_temp.expect_fail('K4.7', format(v_q, pg_temp.fx('anita'), v_main, 'cash', 100.01, null), 'The amount is more than the customer owes (100.00).');
  perform pg_temp.expect_fail('K4.8', format($q$select public.collect_payment(gen_random_uuid(), %L, %L, 'cash', 5, %L)$q$, v_r, v_main, repeat('x', 61)), 'A reference can have 60 characters at most.');
  perform pg_temp.expect_fail('K4.9', format($q$select public.collect_payment(null, %L, %L, 'cash', 5)$q$, v_r, v_main), 'The collection has no request id.');
  -- One bill only: B1 is paid in full, B3 owes 100.
  perform pg_temp.expect_fail('K4.10', format(v_q, v_r, v_main, 'cash', 5, pg_temp.fx('b1')), 'That bill has nothing left to pay.');
  perform pg_temp.expect_fail('K4.11', format(v_q, v_r, v_main, 'cash', 100.01, pg_temp.fx('b3')), 'The amount is more than the bill still owes (100.00).');
  perform pg_temp.expect_fail('K4.12', format(v_q, v_r, v_main, 'cash', 5, pg_temp.fx('b5')), 'That bill has nothing left to pay.');
  perform pg_temp.expect_fail('K4.13', format(v_q, v_r, v_main, 'cash', 5, gen_random_uuid()), 'That bill has nothing left to pay.');
  -- Paying one chosen bill leaves the older one alone.
  perform public.collect_payment(gen_random_uuid(), v_r, v_main, 'cash', 60, '', '', pg_temp.fx('b3'));
  reset role;
  if (pg_temp.bill_row('b3')).balance <> 40 or (pg_temp.bill_row('b2')).balance <> 150 then raise exception 'FAIL K4.14: a chosen bill was not paid alone'; end if;
end $$;
-- K5 who may collect, where, and in which workspace.
do $$
declare
  v_r uuid := pg_temp.fx('ramesh');
  v_c text := $q$select public.collect_payment(gen_random_uuid(), %L, %L, 'cash', %s)$q$;
  r record;
begin
  set local role authenticated;
  perform pg_temp.act_as('4a1a0000-0000-4000-8000-00000000a005');
  perform pg_temp.expect_fail('K5.1', format(v_c, v_r, pg_temp.fx('main'), 5), 'You are not allowed to record collections.');
  perform pg_temp.act_as('4a1a0000-0000-4000-8000-00000000a004');
  perform pg_temp.expect_fail('K5.2', format(v_c, v_r, pg_temp.fx('main'), 5), 'You are not allowed to record collections.');
  perform pg_temp.act_as('4a1a0000-0000-4000-8000-00000000b001');
  perform pg_temp.expect_fail('K5.3', format(v_c, v_r, pg_temp.fx('main'), 5), 'Choose an active store or warehouse.');
  -- Limited to Market store: only the Market bill, and only at Market.
  perform pg_temp.act_as('4a1a0000-0000-4000-8000-00000000a006');
  perform pg_temp.expect_fail('K5.4', format(v_c, v_r, pg_temp.fx('main'), 5), 'You do not have access to that location.');
  select * into r from public.list_credit_parties() where name = 'Ramesh';
  if r.owed <> 40 or r.open_bills <> 1 then raise exception 'FAIL K5.5: the Market-only person sees % owed on % bills', r.owed, r.open_bills; end if;
  perform pg_temp.expect_fail('K5.6', format(v_c, v_r, pg_temp.fx('market'), 40.01), 'The amount is more than the customer owes (40.00).');
  perform public.collect_payment(gen_random_uuid(), v_r, pg_temp.fx('market'), 'cash', 10);
  reset role;
  if (pg_temp.bill_row('b3')).balance <> 30 or (pg_temp.bill_row('b2')).balance <> 150 then raise exception 'FAIL K5.7: the Market-only collection touched a Main store bill'; end if;
  set local role anon;
  perform pg_temp.expect_fail('K5.8', format(v_c, v_r, pg_temp.fx('main'), 5), 'permission denied%');
  perform pg_temp.expect_fail('K5.9', 'select * from public.list_credit_parties()', 'permission denied%');
  perform pg_temp.expect_fail('K5.10', format($q$select public.get_party_credit(%L)$q$, v_r), 'permission denied%');
  perform pg_temp.expect_fail('K5.11', format($q$select public.void_collection(%L, 'x')$q$, gen_random_uuid()), 'permission denied%');
  reset role;
  set local role authenticated;
  perform pg_temp.act_as('4a1a0000-0000-4000-8000-00000000a001');
  perform pg_temp.expect_fail('K5.12', 'insert into public.party_collections (party_id, location_id, request_id, mode, amount) values (gen_random_uuid(), gen_random_uuid(), gen_random_uuid(), ''cash'', 5)', 'permission denied%');
  perform pg_temp.expect_fail('K5.13', 'update public.bills set balance = 0', 'permission denied%');
  perform pg_temp.expect_fail('K5.14', 'delete from public.collection_allocations', 'permission denied%');
  reset role;
end $$;
-- K6 the statement ends where the credit does, whoever is looking.
do $$
declare
  j jsonb;
  v_end numeric;
  v_line jsonb;
begin
  set local role authenticated;
  perform pg_temp.act_as('4a1a0000-0000-4000-8000-00000000a004');
  j := public.get_party_credit(pg_temp.fx('ramesh'));
  -- Opening 150 + B1 300 + B2 200 + B3 100 - collections 400, 100, 60, 10 = 180: B2 150 and B3 30.
  if (j ->> 'outstanding')::numeric <> 180 then raise exception 'FAIL K6.1: outstanding is %', j ->> 'outstanding'; end if;
  select sum((l ->> 'debit')::numeric - (l ->> 'credit')::numeric) into v_end from jsonb_array_elements(j -> 'statement') as l;
  if v_end <> 180 then raise exception 'FAIL K6.2: the statement ends at % instead of 180', v_end; end if;
  if jsonb_array_length(j -> 'statement') <> 8 then raise exception 'FAIL K6.3: % statement lines', jsonb_array_length(j -> 'statement'); end if;
  if (j -> 'statement' -> 0 ->> 'kind') <> 'opening' or (j -> 'statement' -> 0 ->> 'debit')::numeric <> 150 then raise exception 'FAIL K6.4: first line is %', j -> 'statement' -> 0; end if;
  if jsonb_array_length(j -> 'openBills') <> 2 or jsonb_array_length(j -> 'collections') <> 4 then raise exception 'FAIL K6.5: open bills or collections'; end if;
  -- B1 had 200 paid when it was made, so only its credit of 300 is a debit.
  select l into v_line from jsonb_array_elements(j -> 'statement') as l where l ->> 'kind' = 'bill' order by (l ->> 'at') limit 1;
  if (v_line ->> 'debit')::numeric <> 300 then raise exception 'FAIL K6.6: the first bill is a debit of %', v_line ->> 'debit'; end if;
  -- Limited to Market store: the Market bill, the Market collection, and the opening balance.
  perform pg_temp.act_as('4a1a0000-0000-4000-8000-00000000a006');
  j := public.get_party_credit(pg_temp.fx('ramesh'));
  select sum((l ->> 'debit')::numeric - (l ->> 'credit')::numeric) into v_end from jsonb_array_elements(j -> 'statement') as l;
  if (j ->> 'outstanding')::numeric <> 30 or v_end <> 30 then raise exception 'FAIL K6.7: Market-only statement ends at % (outstanding %)', v_end, j ->> 'outstanding'; end if;
  -- Their view has the Market bill and the Market collections, but not the Main store bills or collections.
  if jsonb_array_length(j -> 'openBills') <> 1 or jsonb_array_length(j -> 'collections') <> 1 then raise exception 'FAIL K6.7b: open bills or collections of a Market-only person'; end if;
  perform pg_temp.act_as('4a1a0000-0000-4000-8000-00000000a005');
  if public.get_party_credit(pg_temp.fx('ramesh')) is not null then raise exception 'FAIL K6.8: a person with no khata permission reads credit'; end if;
  perform pg_temp.act_as('4a1a0000-0000-4000-8000-00000000b001');
  if public.get_party_credit(pg_temp.fx('ramesh')) is not null or (select count(*) from public.list_credit_parties()) <> 0 then raise exception 'FAIL K6.9: another workspace reads this credit'; end if;
  reset role;
end $$;
-- K7 a bill shows what was collected against it, and cannot be voided while collections stand.
do $$
declare
  j jsonb;
begin
  set local role authenticated;
  perform pg_temp.act_as('4a1a0000-0000-4000-8000-00000000a004');
  j := public.get_bill(pg_temp.fx('b1'));
  if jsonb_array_length(j -> 'collections') <> 2 or (j -> 'collections' -> 0 ->> 'amount')::numeric <> 250 or (j -> 'collections' -> 1 ->> 'amount')::numeric <> 50
     or (j ->> 'paidTotal')::numeric <> 500 or (j ->> 'balance')::numeric <> 0 then
    raise exception 'FAIL K7.1: get_bill shows %', j -> 'collections';
  end if;
  perform pg_temp.act_as('4a1a0000-0000-4000-8000-00000000a001');
  perform pg_temp.expect_fail('K7.2', format($q$select public.void_bill(%L, 'mistake')$q$, pg_temp.fx('b1')), 'Money was collected against this bill. Void those collections first.');
  -- A credit bill with nothing collected can be voided, and its credit leaves the customer's account.
  perform public.void_bill(pg_temp.fx('b5'), 'Wrong customer');
  reset role;
  if exists (select 1 from public.list_credit_parties() where name = 'Anita') then raise exception 'FAIL K7.3: a voided bill still counts as credit'; end if;
end $$;
-- K8 voiding a collection puts the credit back.
do $$
begin
  set local role authenticated;
  perform pg_temp.act_as('4a1a0000-0000-4000-8000-00000000a004');
  perform pg_temp.expect_fail('K8.1', format($q$select public.void_collection(%L, 'x')$q$, pg_temp.fx('c2')), 'You are not allowed to record collections.');
  perform pg_temp.act_as('4a1a0000-0000-4000-8000-00000000a003');
  perform pg_temp.expect_fail('K8.2', format($q$select public.void_collection(%L, '  ')$q$, pg_temp.fx('c2')), 'Give a reason of 1 to 300 characters.');
  perform pg_temp.expect_fail('K8.3', format($q$select public.void_collection(%L, 'x')$q$, gen_random_uuid()), 'That collection no longer exists.');
  perform pg_temp.act_as('4a1a0000-0000-4000-8000-00000000a006');
  perform pg_temp.expect_fail('K8.4', format($q$select public.void_collection(%L, 'x')$q$, pg_temp.fx('c2')), 'That collection no longer exists.');
  perform pg_temp.act_as('4a1a0000-0000-4000-8000-00000000a003');
  perform public.void_collection(pg_temp.fx('c2'), '  Entered twice ');
  reset role;
  -- c2 was B1 50 and B2 50: B1 owes 50 again, B2 owes 200 again (minus nothing else).
  if (pg_temp.bill_row('b1')).balance <> 50 or (pg_temp.bill_row('b1')).paid_total <> 450 or (pg_temp.bill_row('b2')).balance <> 150 + 50 then raise exception 'FAIL K8.5: bills after voiding c2: B1 owes %, B2 owes %', (pg_temp.bill_row('b1')).balance, (pg_temp.bill_row('b2')).balance; end if;
  if (select status || ':' || void_reason from public.party_collections where id = pg_temp.fx('c2')) <> 'voided:Entered twice' then raise exception 'FAIL K8.6: c2 not marked void'; end if;
  set local role authenticated;
  perform pg_temp.act_as('4a1a0000-0000-4000-8000-00000000a003');
  perform pg_temp.expect_fail('K8.7', format($q$select public.void_collection(%L, 'again')$q$, pg_temp.fx('c2')), 'That collection is already void.');
  -- c1 had 150 for the opening balance and 250 for B1.
  perform public.void_collection(pg_temp.fx('c1'), 'Wrong customer');
  reset role;
  if (select opening_open from public.parties where id = pg_temp.fx('ramesh')) <> 150 then raise exception 'FAIL K8.8: opening balance not restored'; end if;
  if (pg_temp.bill_row('b1')).balance <> 300 or (pg_temp.bill_row('b1')).paid_total <> 200 then raise exception 'FAIL K8.9: B1 is not back to its first state'; end if;
  -- The statement and the list agree: opening 150, B1 300, B2 200, B3 30 after the Market collections still standing (60 and 10).
  set local role authenticated;
  perform pg_temp.act_as('4a1a0000-0000-4000-8000-00000000a003');
  if (select owed from public.list_credit_parties() where name = 'Ramesh') <> 150 + 300 + 200 + 30 then raise exception 'FAIL K8.10: owed after voids is %', (select owed from public.list_credit_parties() where name = 'Ramesh'); end if;
  -- With the collections void, B1 can be voided, and what is left of the credit shrinks by its 300.
  perform pg_temp.act_as('4a1a0000-0000-4000-8000-00000000a001');
  perform public.void_bill(pg_temp.fx('b1'), 'Entered by mistake');
  perform pg_temp.act_as('4a1a0000-0000-4000-8000-00000000a003');
  if (select owed from public.list_credit_parties() where name = 'Ramesh') <> 150 + 200 + 30 then raise exception 'FAIL K8.11: owed after voiding B1 is wrong'; end if;
  reset role;
end $$;
-- K9 the opening balance cannot drop below what was collected against it.
do $$
begin
  set local role authenticated;
  perform pg_temp.act_as('4a1a0000-0000-4000-8000-00000000a003');
  perform public.collect_payment(gen_random_uuid(), pg_temp.fx('ramesh'), pg_temp.fx('main'), 'cash', 100);
  perform pg_temp.expect_fail('K9.1', format($q$select public.set_party_opening_balance(%L, 99)$q$, pg_temp.fx('ramesh')), 'The opening balance cannot be less than the 100.00 already collected against it.');
  perform public.set_party_opening_balance(pg_temp.fx('ramesh'), 300);
  if (select opening_open from public.parties where id = pg_temp.fx('ramesh')) <> 200 then raise exception 'FAIL K9.2: opening_open after raising is %', (select opening_open from public.parties where id = pg_temp.fx('ramesh')); end if;
  reset role;
end $$;
rollback;
