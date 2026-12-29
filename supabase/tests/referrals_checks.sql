-- =============================================================================
-- Referral checks (migration 20270115000000_referrals.sql): the hidden markup on a quotation, the fee owed to a contractor
-- after the bill, paying it out, voids and returns, and that nobody without referral permissions can see any of it.
-- Run after every migration, with psql -v ON_ERROR_STOP=1. One transaction, ends with ROLLBACK.
-- Failure convention: 'FAIL <id>: <reason>'.
--
-- Fixtures, tenant ref-a (standard plan): owner-a (Admin), sales-a (Sales: quotes.create, no referral permission), counter-a
-- (Billing: bills.create), manager-a (Store Manager: quotes.approve, bills.void, referrals.manage and view), acct-a (Accountant:
-- referrals.manage and view), audit-a (Auditor: referrals.view only). Tenant ref-b: owner-b.
-- Catalog: Bolt (sells 60, tax 18 percent), Nut (sells 5, no tax), 100 of each at Main store.
-- Parties: Priya (customer), Raju (contractor), Meena (customer only), Old Raju (inactive contractor).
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
create function pg_temp.line(p_variant text, p_qty numeric, p_discount numeric default 0) returns jsonb language sql as $$
  select jsonb_build_object('variant_id', pg_temp.fx(p_variant), 'quantity', p_qty, 'discount', p_discount)
$$;
-- A markup list for set_quote_referral.
create function pg_temp.mk(p_line int, p_markup numeric) returns jsonb language sql as $$
  select jsonb_build_object('line_no', p_line, 'markup_per_unit', p_markup)
$$;
create function pg_temp.ledger_of(p_bill text) returns public.referral_ledger language sql as $$
  select f.* from public.referral_ledger as f where f.bill_id = pg_temp.fx(p_bill)
$$;
do $$
declare
  v_a uuid;
  v_b uuid;
begin
  insert into public.tenants (slug, name) values ('ref-a', 'Ref A') returning id into v_a;
  update public.tenant_subscriptions set plan_code = 'standard' where tenant_id = v_a;
  insert into public.tenants (slug, name) values ('ref-b', 'Ref B') returning id into v_b;
  insert into auth.users (id, email) values
    ('f1ee0000-0000-4000-8000-00000000a001', 'owner-a@example.invalid'),
    ('f1ee0000-0000-4000-8000-00000000a002', 'sales-a@example.invalid'),
    ('f1ee0000-0000-4000-8000-00000000a003', 'counter-a@example.invalid'),
    ('f1ee0000-0000-4000-8000-00000000a004', 'manager-a@example.invalid'),
    ('f1ee0000-0000-4000-8000-00000000a005', 'acct-a@example.invalid'),
    ('f1ee0000-0000-4000-8000-00000000a006', 'audit-a@example.invalid'),
    ('f1ee0000-0000-4000-8000-00000000b001', 'owner-b@example.invalid');
  insert into public.users (id, tenant_id, email, full_name, role_id)
  select x.id::uuid, x.tenant, x.email, x.full_name, r.id
    from (values
      ('f1ee0000-0000-4000-8000-00000000a001', v_a, 'owner-a@example.invalid', 'Owner A', 'Admin'),
      ('f1ee0000-0000-4000-8000-00000000a002', v_a, 'sales-a@example.invalid', 'Sales A', 'Sales'),
      ('f1ee0000-0000-4000-8000-00000000a003', v_a, 'counter-a@example.invalid', 'Counter A', 'Billing'),
      ('f1ee0000-0000-4000-8000-00000000a004', v_a, 'manager-a@example.invalid', 'Manager A', 'Store Manager'),
      ('f1ee0000-0000-4000-8000-00000000a005', v_a, 'acct-a@example.invalid', 'Accountant A', 'Accountant'),
      ('f1ee0000-0000-4000-8000-00000000a006', v_a, 'audit-a@example.invalid', 'Audit A', 'Auditor'),
      ('f1ee0000-0000-4000-8000-00000000b001', v_b, 'owner-b@example.invalid', 'Owner B', 'Admin')
    ) as x (id, tenant, email, full_name, role_name)
    join public.roles as r on r.tenant_id = x.tenant and r.name = x.role_name;
end $$;
do $$
declare
  v_pc uuid;
  v_main uuid;
begin
  set local role authenticated;
  perform pg_temp.act_as('f1ee0000-0000-4000-8000-00000000a001');
  select u.id into v_pc from public.product_units as u where u.symbol = 'pc';
  select l.id into v_main from public.locations as l order by l.created_at limit 1;
  perform set_config('fx.main', v_main::text, true);
  perform set_config('fx.bolt', public.save_variant(null, 'Bolt', null, 'BT-1', '8 mm', v_pc, 100, 40, 50, 60, false, 0)::text, true);
  perform set_config('fx.nut', public.save_variant(null, 'Nut', null, 'NT-1', 'M8', v_pc, 100, 2, 4, 5, false, 0)::text, true);
  perform set_config('fx.priya', public.save_party(null, 'Priya', '98200 11111', null, null, null, 'Pune', null, true, false, false)::text, true);
  perform set_config('fx.raju', public.save_party(null, 'Raju', '98300 22222', null, null, null, 'Pune', null, false, true, false)::text, true);
  perform set_config('fx.meena', public.save_party(null, 'Meena', null, null, null, null, null, null, true, false, false)::text, true);
  perform set_config('fx.oldraju', public.save_party(null, 'Old Raju', null, null, null, null, null, null, false, true, false, false)::text, true);
  reset role;
  update public.product_variants set tax_rate_pct = 18 where id = pg_temp.fx('bolt');
end $$;
-- F1 only people with referrals.manage can set a markup, and nobody else sees it.
do $$
declare
  v_q uuid;
  j jsonb;
begin
  set local role authenticated;
  perform pg_temp.act_as('f1ee0000-0000-4000-8000-00000000a002');
  v_q := public.create_quote(gen_random_uuid(), pg_temp.fx('main'), pg_temp.fx('priya'), jsonb_build_array(pg_temp.line('bolt', 2)));
  perform set_config('fx.q1', v_q::text, true);
  perform pg_temp.expect_fail('F1.1', format($q$select public.set_quote_referral(%L, %L, %L::jsonb)$q$, v_q, pg_temp.fx('raju'), jsonb_build_array(pg_temp.mk(1, 20))), 'You are not allowed to set referral fees.');
  perform pg_temp.act_as('f1ee0000-0000-4000-8000-00000000a003');
  perform pg_temp.expect_fail('F1.2', format($q$select public.set_quote_referral(%L, %L, '[]'::jsonb)$q$, v_q, pg_temp.fx('raju')), 'You are not allowed to set referral fees.');
  perform pg_temp.act_as('f1ee0000-0000-4000-8000-00000000a006');
  perform pg_temp.expect_fail('F1.3', format($q$select public.set_quote_referral(%L, %L, '[]'::jsonb)$q$, v_q, pg_temp.fx('raju')), 'You are not allowed to set referral fees.');
  reset role;
  if (select grand_total from public.quotes where id = v_q) <> 141.6 then raise exception 'FAIL F1.4: a refused call changed the quotation'; end if;
end $$;
-- F2 a markup is added to the price. The quotation shows the new price and no fee.
do $$
declare
  v_q uuid := pg_temp.fx('q1');
  j jsonb;
begin
  set local role authenticated;
  perform pg_temp.act_as('f1ee0000-0000-4000-8000-00000000a004');
  perform public.set_quote_referral(v_q, pg_temp.fx('raju'), jsonb_build_array(pg_temp.mk(1, 20)));
  j := public.get_quote(v_q);
  if (j ->> 'subtotal')::numeric <> 160 or (j ->> 'taxTotal')::numeric <> 28.8 or (j ->> 'grandTotal')::numeric <> 188.8 or (j -> 'items' -> 0 ->> 'unitPrice')::numeric <> 80 then
    raise exception 'FAIL F2.1: the marked up quotation reads %', j;
  end if;
  if (j -> 'referral' -> 'referrer' ->> 'name') <> 'Raju' or (j -> 'referral' ->> 'markupTotal')::numeric <> 40
     or (j -> 'referral' -> 'lines' -> 0 ->> 'baseUnitPrice')::numeric <> 60 or (j -> 'referral' -> 'lines' -> 0 ->> 'markupUnit')::numeric <> 20 then
    raise exception 'FAIL F2.2: the referral side reads %', j -> 'referral';
  end if;
  -- Another markup starts again from the base price, it does not add up.
  perform public.set_quote_referral(v_q, pg_temp.fx('raju'), jsonb_build_array(pg_temp.mk(1, 10)));
  j := public.get_quote(v_q);
  if (j -> 'items' -> 0 ->> 'unitPrice')::numeric <> 70 or (j ->> 'grandTotal')::numeric <> 165.2 or (j -> 'referral' ->> 'markupTotal')::numeric <> 20 then
    raise exception 'FAIL F2.3: the second markup reads %', j;
  end if;
  -- The auditor (referrals.view) sees the referral side. Sales and billing see the price only.
  perform pg_temp.act_as('f1ee0000-0000-4000-8000-00000000a006');
  if (public.get_quote(v_q) -> 'referral' -> 'referrer' ->> 'name') <> 'Raju' then raise exception 'FAIL F2.4: the auditor cannot see the referral side'; end if;
  perform pg_temp.act_as('f1ee0000-0000-4000-8000-00000000a002');
  j := public.get_quote(v_q);
  if (j -> 'items' -> 0 ->> 'unitPrice')::numeric <> 70 or (j ->> 'grandTotal')::numeric <> 165.2 then raise exception 'FAIL F2.5: sales sees a different price'; end if;
  if j -> 'referral' is distinct from 'null'::jsonb or j::text ilike '%markup%' or j::text ilike '%raju%' then raise exception 'FAIL F2.6: the quotation shows a referral to Sales: %', j; end if;
  perform pg_temp.act_as('f1ee0000-0000-4000-8000-00000000a003');
  if public.get_quote(v_q) -> 'referral' is distinct from 'null'::jsonb then raise exception 'FAIL F2.7: the referral side shows to billing'; end if;
  -- The columns themselves are closed to clients.
  perform pg_temp.expect_fail('F2.8', 'select markup_unit from public.quote_items', 'permission denied%');
  perform pg_temp.expect_fail('F2.9', 'select referrer_party_id from public.quotes', 'permission denied%');
  perform pg_temp.expect_fail('F2.10', 'select * from public.quote_items', 'permission denied%');
  perform pg_temp.act_as('f1ee0000-0000-4000-8000-00000000a004');
  perform pg_temp.expect_fail('F2.11', 'select markup_unit from public.quote_items', 'permission denied%');
  -- Clearing everything restores the catalogue price.
  perform public.set_quote_referral(v_q, null, '[]'::jsonb);
  j := public.get_quote(v_q);
  if (j ->> 'grandTotal')::numeric <> 141.6 or (j -> 'items' -> 0 ->> 'unitPrice')::numeric <> 60 or (j -> 'referral' ->> 'markupTotal')::numeric <> 0 or (j -> 'referral' -> 'referrer') is distinct from 'null'::jsonb then
    raise exception 'FAIL F2.12: clearing did not restore the quotation: %', j;
  end if;
  reset role;
end $$;
-- F3 what is refused.
do $$
declare
  v_q uuid := pg_temp.fx('q1');
begin
  set local role authenticated;
  perform pg_temp.act_as('f1ee0000-0000-4000-8000-00000000a004');
  perform pg_temp.expect_fail('F3.1', format($q$select public.set_quote_referral(%L, %L, %L::jsonb)$q$, v_q, pg_temp.fx('raju'), jsonb_build_array(pg_temp.mk(1, 60.01))), 'The markup on Bolt cannot be negative or more than its price (60.00).');
  perform pg_temp.expect_fail('F3.2', format($q$select public.set_quote_referral(%L, %L, %L::jsonb)$q$, v_q, pg_temp.fx('raju'), jsonb_build_array(pg_temp.mk(1, -1))), 'The markup on Bolt cannot be negative or more than its price (60.00).');
  perform pg_temp.expect_fail('F3.3', format($q$select public.set_quote_referral(%L, %L, %L::jsonb)$q$, v_q, pg_temp.fx('raju'), jsonb_build_array(pg_temp.mk(2, 5))), 'A markup was given for an item that is not on this quotation.');
  perform pg_temp.expect_fail('F3.4', format($q$select public.set_quote_referral(%L, %L, %L::jsonb)$q$, v_q, pg_temp.fx('raju'), jsonb_build_array(pg_temp.mk(1, 5), pg_temp.mk(1, 6))), 'Each item can have one markup.');
  perform pg_temp.expect_fail('F3.5', format($q$select public.set_quote_referral(%L, null, %L::jsonb)$q$, v_q, jsonb_build_array(pg_temp.mk(1, 5))), 'Choose who is owed the referral fee.');
  perform pg_temp.expect_fail('F3.6', format($q$select public.set_quote_referral(%L, %L, %L::jsonb)$q$, v_q, pg_temp.fx('meena'), jsonb_build_array(pg_temp.mk(1, 5))), 'Choose an active contractor.');
  perform pg_temp.expect_fail('F3.7', format($q$select public.set_quote_referral(%L, %L, %L::jsonb)$q$, v_q, pg_temp.fx('oldraju'), jsonb_build_array(pg_temp.mk(1, 5))), 'Choose an active contractor.');
  perform pg_temp.expect_fail('F3.8', format($q$select public.set_quote_referral(%L, %L, '{}'::jsonb)$q$, v_q, pg_temp.fx('raju')), 'The markups must be a list.');
  perform pg_temp.expect_fail('F3.9', format($q$select public.set_quote_referral(gen_random_uuid(), %L, '[]'::jsonb)$q$, pg_temp.fx('raju')), 'That quotation no longer exists.');
  perform pg_temp.act_as('f1ee0000-0000-4000-8000-00000000b001');
  perform pg_temp.expect_fail('F3.10', format($q$select public.set_quote_referral(%L, %L, '[]'::jsonb)$q$, v_q, pg_temp.fx('raju')), 'That quotation no longer exists.');
  reset role;
  if (select grand_total from public.quotes where id = v_q) <> 141.6 then raise exception 'FAIL F3.11: a refused call changed the quotation'; end if;
end $$;
-- F4 the quotation is approved and billed: the markup is in the bill's price, and the fee is owed to the contractor.
do $$
declare
  v_q uuid := pg_temp.fx('q1');
  v_bill uuid;
  j jsonb;
begin
  set local role authenticated;
  perform pg_temp.act_as('f1ee0000-0000-4000-8000-00000000a004');
  perform public.set_quote_referral(v_q, pg_temp.fx('raju'), jsonb_build_array(pg_temp.mk(1, 20)));
  perform public.approve_quote(v_q);
  perform pg_temp.expect_fail('F4.1', format($q$select public.set_quote_referral(%L, %L, '[]'::jsonb)$q$, v_q, pg_temp.fx('raju')), 'A referral fee can only be set on a quotation that is waiting for approval.');
  perform pg_temp.act_as('f1ee0000-0000-4000-8000-00000000a003');
  v_bill := public.bill_from_quote(gen_random_uuid(), v_q);
  perform set_config('fx.b1', v_bill::text, true);
  j := public.get_bill(v_bill);
  if (j ->> 'grandTotal')::numeric <> 188.8 or (j -> 'items' -> 0 ->> 'unitPrice')::numeric <> 80 then raise exception 'FAIL F4.2: the bill reads %', j; end if;
  if j::text ilike '%markup%' or j::text ilike '%referr%' or j::text ilike '%raju%' then raise exception 'FAIL F4.3: the bill shows the referral: %', j; end if;
  perform pg_temp.expect_fail('F4.4', 'select markup_unit from public.bill_items', 'permission denied%');
  if (select count(*) from public.referral_ledger) <> 0 then raise exception 'FAIL F4.5: billing reads the referral ledger'; end if;
  reset role;
  if (pg_temp.ledger_of('b1')).calculated_amount <> 40 or (pg_temp.ledger_of('b1')).beneficiary_party_id <> pg_temp.fx('raju') or (pg_temp.ledger_of('b1')).settled_amount <> 0 then
    raise exception 'FAIL F4.6: the ledger is %', to_jsonb(pg_temp.ledger_of('b1'));
  end if;
  if (select markup_unit from public.bill_items where bill_id = v_bill) <> 20 then raise exception 'FAIL F4.7: the bill line did not keep its markup'; end if;
  -- A quotation with no markup makes no fee.
  set local role authenticated;
  perform pg_temp.act_as('f1ee0000-0000-4000-8000-00000000a004');
  perform set_config('fx.q0', public.create_quote(gen_random_uuid(), pg_temp.fx('main'), pg_temp.fx('priya'), jsonb_build_array(pg_temp.line('nut', 4)))::text, true);
  perform public.set_quote_referral(pg_temp.fx('q0'), pg_temp.fx('raju'), '[]'::jsonb);
  perform public.approve_quote(pg_temp.fx('q0'));
  perform set_config('fx.b0', public.bill_from_quote(gen_random_uuid(), pg_temp.fx('q0'))::text, true);
  reset role;
  if exists (select 1 from public.referral_ledger where bill_id = pg_temp.fx('b0')) then raise exception 'FAIL F4.8: a fee was made without a markup'; end if;
  -- A plain bill makes no fee either.
  set local role authenticated;
  perform pg_temp.act_as('f1ee0000-0000-4000-8000-00000000a003');
  perform public.create_bill(gen_random_uuid(), pg_temp.fx('main'), pg_temp.fx('priya'), jsonb_build_array(pg_temp.line('nut', 1)), jsonb_build_array(jsonb_build_object('mode', 'cash', 'amount', 5)));
  reset role;
  if (select count(*) from public.referral_ledger) <> 1 then raise exception 'FAIL F4.9: a bill without a quotation made a fee'; end if;
end $$;
-- F5 who reads what is owed.
do $$
declare
  r record;
  j jsonb;
  v_who text;
begin
  set local role authenticated;
  perform pg_temp.act_as('f1ee0000-0000-4000-8000-00000000a005');
  select * into r from public.referrals_summary();
  if r.owed <> 40 or r.parties <> 1 or r.open_bills <> 1 then raise exception 'FAIL F5.1: summary is % / % / %', r.owed, r.parties, r.open_bills; end if;
  select * into r from public.list_referral_parties();
  if r.name <> 'Raju' or r.owed <> 40 or r.paid <> 0 or r.open_bills <> 1 or r.total_count <> 1 or r.total_owed <> 40 then raise exception 'FAIL F5.2: the list says % / % / %', r.name, r.owed, r.total_owed; end if;
  j := public.get_party_referrals(pg_temp.fx('raju'));
  if (j ->> 'owed')::numeric <> 40 or jsonb_array_length(j -> 'fees') <> 1 or (j -> 'fees' -> 0 ->> 'status') <> 'owed' or (j -> 'fees' -> 0 ->> 'billNumber') <> (select number from public.bills where id = pg_temp.fx('b1')) then
    raise exception 'FAIL F5.3: the contractor reads %', j;
  end if;
  perform pg_temp.act_as('f1ee0000-0000-4000-8000-00000000a006');
  if (select owed from public.referrals_summary()) <> 40 then raise exception 'FAIL F5.4: the auditor cannot read what is owed'; end if;
  foreach v_who in array array['sales', 'counter', 'other'] loop
    perform pg_temp.act_as(case v_who when 'sales' then 'f1ee0000-0000-4000-8000-00000000a002' when 'counter' then 'f1ee0000-0000-4000-8000-00000000a003' else 'f1ee0000-0000-4000-8000-00000000b001' end);
    if (select owed from public.referrals_summary()) <> 0 or (select count(*) from public.list_referral_parties()) <> 0 or public.get_party_referrals(pg_temp.fx('raju')) is not null then
      raise exception 'FAIL F5.5: % reads referral figures', v_who;
    end if;
  end loop;
  reset role;
end $$;
-- F6 paying: the oldest fee first, no more than is owed, and only for people who may.
do $$
declare
  v_q uuid;
  v_payout uuid;
  v_req uuid := gen_random_uuid();
begin
  -- A second fee: 10 Nuts with 1 a unit on top = 10.
  set local role authenticated;
  perform pg_temp.act_as('f1ee0000-0000-4000-8000-00000000a004');
  v_q := public.create_quote(gen_random_uuid(), pg_temp.fx('main'), pg_temp.fx('priya'), jsonb_build_array(pg_temp.line('nut', 10)));
  perform public.set_quote_referral(v_q, pg_temp.fx('raju'), jsonb_build_array(pg_temp.mk(1, 1)));
  perform public.approve_quote(v_q);
  perform set_config('fx.b2', public.bill_from_quote(gen_random_uuid(), v_q)::text, true);
  reset role;
  update public.referral_ledger set created_at = now() + interval '1 hour' where bill_id = pg_temp.fx('b2');
  if (pg_temp.ledger_of('b2')).calculated_amount <> 10 then raise exception 'FAIL F6.1: the second fee is %', (pg_temp.ledger_of('b2')).calculated_amount; end if;
  set local role authenticated;
  perform pg_temp.act_as('f1ee0000-0000-4000-8000-00000000a006');
  perform pg_temp.expect_fail('F6.2', format($q$select public.pay_referral(gen_random_uuid(), %L, 'cash', 10)$q$, pg_temp.fx('raju')), 'You are not allowed to pay referral fees.');
  perform pg_temp.act_as('f1ee0000-0000-4000-8000-00000000a003');
  perform pg_temp.expect_fail('F6.3', format($q$select public.pay_referral(gen_random_uuid(), %L, 'cash', 10)$q$, pg_temp.fx('raju')), 'You are not allowed to pay referral fees.');
  perform pg_temp.act_as('f1ee0000-0000-4000-8000-00000000a005');
  perform pg_temp.expect_fail('F6.4', format($q$select public.pay_referral(gen_random_uuid(), %L, 'cash', 51)$q$, pg_temp.fx('raju')), 'The amount is more than is owed (50.00).');
  perform pg_temp.expect_fail('F6.5', format($q$select public.pay_referral(gen_random_uuid(), %L, 'cash', 0)$q$, pg_temp.fx('raju')), 'Enter an amount above zero.');
  perform pg_temp.expect_fail('F6.6', format($q$select public.pay_referral(gen_random_uuid(), %L, 'gift', 5)$q$, pg_temp.fx('raju')), 'Choose how the money was paid.');
  perform pg_temp.expect_fail('F6.7', format($q$select public.pay_referral(gen_random_uuid(), %L, 'cash', 5)$q$, pg_temp.fx('priya')), 'Nothing is owed to this contractor.');
  v_payout := public.pay_referral(v_req, pg_temp.fx('raju'), 'upi', 45, 'UTR9', 'Diwali settlement');
  if public.pay_referral(v_req, pg_temp.fx('raju'), 'upi', 45, 'UTR9', 'Diwali settlement') <> v_payout then raise exception 'FAIL F6.8: asking again made a second payout'; end if;
  reset role;
  if (pg_temp.ledger_of('b1')).settled_amount <> 40 or (pg_temp.ledger_of('b2')).settled_amount <> 5 then
    raise exception 'FAIL F6.9: the oldest was not paid first: % and %', (pg_temp.ledger_of('b1')).settled_amount, (pg_temp.ledger_of('b2')).settled_amount;
  end if;
  if (select count(*) from public.referral_payout_allocations where payout_id = v_payout) <> 2 or (select sum(amount) from public.referral_payout_allocations where payout_id = v_payout) <> 45 then
    raise exception 'FAIL F6.10: the allocations do not add up to the payout';
  end if;
  set local role authenticated;
  perform pg_temp.act_as('f1ee0000-0000-4000-8000-00000000a005');
  perform pg_temp.expect_fail('F6.11', format($q$select public.pay_referral(gen_random_uuid(), %L, 'cash', 6)$q$, pg_temp.fx('raju')), 'The amount is more than is owed (5.00).');
  if (select owed from public.referrals_summary()) <> 5 or (select paid from public.list_referral_parties()) <> 45 then raise exception 'FAIL F6.12: owed or paid is wrong after paying'; end if;
  if (public.get_party_referrals(pg_temp.fx('raju')) -> 'payouts' -> 0 ->> 'reference') <> 'UTR9' or (select f ->> 'status' from jsonb_array_elements(public.get_party_referrals(pg_temp.fx('raju')) -> 'fees') as f where f ->> 'billId' = pg_temp.fx('b2')::text) <> 'part paid' then
    raise exception 'FAIL F6.13: the payout or status reads %', public.get_party_referrals(pg_temp.fx('raju'));
  end if;
  reset role;
end $$;
-- F7 a bill whose fee was paid cannot be voided. A bill whose fee was not paid can, and its fee is cancelled.
do $$
declare
  v_q uuid;
  v_bill uuid;
begin
  set local role authenticated;
  perform pg_temp.act_as('f1ee0000-0000-4000-8000-00000000a004');
  perform pg_temp.expect_fail('F7.1', format($q$select public.void_bill(%L, 'Try')$q$, pg_temp.fx('b1')), 'A referral fee on this bill was already paid, so it cannot be voided.');
  v_q := public.create_quote(gen_random_uuid(), pg_temp.fx('main'), pg_temp.fx('priya'), jsonb_build_array(pg_temp.line('bolt', 1)));
  perform public.set_quote_referral(v_q, pg_temp.fx('raju'), jsonb_build_array(pg_temp.mk(1, 30)));
  perform public.approve_quote(v_q);
  v_bill := public.bill_from_quote(gen_random_uuid(), v_q);
  perform set_config('fx.b3', v_bill::text, true);
  if (select owed from public.referrals_summary()) <> 35 then raise exception 'FAIL F7.2: owed is %', (select owed from public.referrals_summary()); end if;
  perform public.void_bill(v_bill, 'Customer changed their mind');
  reset role;
  if (pg_temp.ledger_of('b3')).cancelled_at is null then raise exception 'FAIL F7.3: the fee of a void bill is still owed'; end if;
  set local role authenticated;
  perform pg_temp.act_as('f1ee0000-0000-4000-8000-00000000a005');
  if (select owed from public.referrals_summary()) <> 5 then raise exception 'FAIL F7.4: owed after the void is %', (select owed from public.referrals_summary()); end if;
  if (select f ->> 'status' from jsonb_array_elements(public.get_party_referrals(pg_temp.fx('raju')) -> 'fees') as f where f ->> 'billId' = pg_temp.fx('b3')::text) <> 'cancelled' then raise exception 'FAIL F7.5: the cancelled fee is not shown as cancelled'; end if;
  reset role;
end $$;
-- F8 a return takes back the markup of the returned items from what is owed. The print of a credit note shows no fee.
do $$
declare
  v_q uuid;
  v_bill uuid;
  v_note uuid;
  j jsonb;
begin
  set local role authenticated;
  perform pg_temp.act_as('f1ee0000-0000-4000-8000-00000000a004');
  v_q := public.create_quote(gen_random_uuid(), pg_temp.fx('main'), pg_temp.fx('priya'), jsonb_build_array(pg_temp.line('bolt', 4)));
  perform public.set_quote_referral(v_q, pg_temp.fx('raju'), jsonb_build_array(pg_temp.mk(1, 10)));
  perform public.approve_quote(v_q);
  v_bill := public.bill_from_quote(gen_random_uuid(), v_q);
  perform set_config('fx.b4', v_bill::text, true);
  reset role;
  if (pg_temp.ledger_of('b4')).calculated_amount <> 40 then raise exception 'FAIL F8.1: the fee is %', (pg_temp.ledger_of('b4')).calculated_amount; end if;
  set local role authenticated;
  perform pg_temp.act_as('f1ee0000-0000-4000-8000-00000000a004');
  v_note := public.create_credit_note(gen_random_uuid(), v_bill, jsonb_build_array(jsonb_build_object('line_no', 1, 'quantity', 1)), 'One back', 'cash');
  j := public.get_credit_note(v_note);
  if j::text ilike '%markup%' or j::text ilike '%referr%' or j::text ilike '%raju%' then raise exception 'FAIL F8.2: the credit note shows the referral: %', j; end if;
  reset role;
  if (pg_temp.ledger_of('b4')).calculated_amount <> 30 then raise exception 'FAIL F8.3: the fee after one return is %', (pg_temp.ledger_of('b4')).calculated_amount; end if;
  set local role authenticated;
  perform pg_temp.act_as('f1ee0000-0000-4000-8000-00000000a004');
  perform public.create_credit_note(gen_random_uuid(), v_bill, jsonb_build_array(jsonb_build_object('line_no', 1, 'quantity', 3)), 'The rest', 'cash');
  reset role;
  if (pg_temp.ledger_of('b4')).calculated_amount <> 0 then raise exception 'FAIL F8.4: the fee after returning everything is %', (pg_temp.ledger_of('b4')).calculated_amount; end if;
  set local role authenticated;
  perform pg_temp.act_as('f1ee0000-0000-4000-8000-00000000a005');
  if (select owed from public.referrals_summary()) <> 5 then raise exception 'FAIL F8.5: owed is %', (select owed from public.referrals_summary()); end if;
  reset role;
end $$;
rollback;
