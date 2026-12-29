-- =============================================================================
-- Returns checks (migration 20270114000000_returns.sql): create_credit_note, numbering, stock, how a return first cancels credit
-- and then refunds, bills that cannot be voided after a return, sales figures net of returns, and who may do what.
-- Run after every migration, with psql -v ON_ERROR_STOP=1. One transaction, ends with ROLLBACK.
-- Failure convention: 'FAIL <id>: <reason>'.
--
-- Fixtures, tenant ret-a (standard plan): owner-a (Admin), counter-a (Billing: bills.create, no bills.void), manager-a (Store
-- Manager: bills.void), audit-a (Auditor: bills.view), sales-a (Sales: no bill permission), scoped-a (custom: bills.view +
-- bills.void, only Market store). Tenant ret-b: owner-b. Locations: Main store, Market store.
-- Catalog: Bolt (sells 60, tax 18 percent), Nut (sells 5, no tax). Stock: 100 of each at both locations. Customer: Ramesh.
-- Bills (all made by owner-a):
--   A  Main, Ramesh, Bolt x3, 18 off = net 162, tax 29.16, total 191.16, paid in full (cash)
--   B  Main, Ramesh, Nut x3, 1 off = 14, all on credit
--   C  Main, Ramesh, Nut x10 = 50, paid 20 (upi), credit 30
--   D  Main, Ramesh, Bolt x2 = 120 + 21.60 = 141.60, paid in full (no return in the first groups)
--   E  Main, Ramesh, Nut x10 = 50, all on credit
--   F  Market, no customer, Nut x2 = 10, paid in full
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
create function pg_temp.stock(p_variant text, p_location text) returns numeric language sql as $$
  select coalesce((select s.quantity from public.stock_levels as s where s.variant_id = pg_temp.fx(p_variant) and s.location_id = pg_temp.fx(p_location)), 0)
$$;
-- A line for create_credit_note.
create function pg_temp.ln(p_line int, p_qty numeric, p_restock boolean default true) returns jsonb language sql as $$
  select jsonb_build_object('line_no', p_line, 'quantity', p_qty, 'restock', p_restock)
$$;
do $$
declare
  v_a uuid;
  v_b uuid;
  v_scoped uuid;
begin
  insert into public.tenants (slug, name) values ('ret-a', 'Ret A') returning id into v_a;
  update public.tenant_subscriptions set plan_code = 'standard' where tenant_id = v_a;
  insert into public.tenants (slug, name) values ('ret-b', 'Ret B') returning id into v_b;
  insert into auth.users (id, email) values
    ('7e700000-0000-4000-8000-00000000a001', 'owner-a@example.invalid'),
    ('7e700000-0000-4000-8000-00000000a002', 'counter-a@example.invalid'),
    ('7e700000-0000-4000-8000-00000000a003', 'manager-a@example.invalid'),
    ('7e700000-0000-4000-8000-00000000a004', 'audit-a@example.invalid'),
    ('7e700000-0000-4000-8000-00000000a005', 'sales-a@example.invalid'),
    ('7e700000-0000-4000-8000-00000000a006', 'scoped-a@example.invalid'),
    ('7e700000-0000-4000-8000-00000000b001', 'owner-b@example.invalid');
  insert into public.roles (tenant_id, name, description) values (v_a, 'Market returns', 'Test: returns at one store.') returning id into v_scoped;
  insert into public.role_permissions (tenant_id, role_id, permission_code) values
    (v_a, v_scoped, 'bills.view'), (v_a, v_scoped, 'bills.void');
  insert into public.users (id, tenant_id, email, full_name, role_id)
  select x.id::uuid, x.tenant, x.email, x.full_name, r.id
    from (values
      ('7e700000-0000-4000-8000-00000000a001', v_a, 'owner-a@example.invalid', 'Owner A', 'Admin'),
      ('7e700000-0000-4000-8000-00000000a002', v_a, 'counter-a@example.invalid', 'Counter A', 'Billing'),
      ('7e700000-0000-4000-8000-00000000a003', v_a, 'manager-a@example.invalid', 'Manager A', 'Store Manager'),
      ('7e700000-0000-4000-8000-00000000a004', v_a, 'audit-a@example.invalid', 'Audit A', 'Auditor'),
      ('7e700000-0000-4000-8000-00000000a005', v_a, 'sales-a@example.invalid', 'Sales A', 'Sales'),
      ('7e700000-0000-4000-8000-00000000a006', v_a, 'scoped-a@example.invalid', 'Scoped A', 'Market returns'),
      ('7e700000-0000-4000-8000-00000000b001', v_b, 'owner-b@example.invalid', 'Owner B', 'Admin')
    ) as x (id, tenant, email, full_name, role_name)
    join public.roles as r on r.tenant_id = x.tenant and r.name = x.role_name;
end $$;
do $$
declare
  v_pc uuid;
  v_main uuid;
  v_market uuid;
  v_bolt uuid;
  v_nut uuid;
  v_ramesh uuid;
begin
  set local role authenticated;
  perform pg_temp.act_as('7e700000-0000-4000-8000-00000000a001');
  select u.id into v_pc from public.product_units as u where u.symbol = 'pc';
  select l.id into v_main from public.locations as l order by l.created_at limit 1;
  insert into public.locations (name, kind, created_at) values ('Market store', 'store', now() + interval '1 minute') returning id into v_market;
  v_bolt := public.save_variant(null, 'Bolt', null, 'BT-1', '8 mm', v_pc, 100, 40, 50, 60, false, 0);
  perform public.set_stock(v_bolt, v_market, 100, null, 'Count');
  v_nut := public.save_variant(null, 'Nut', null, 'NT-1', 'M8', v_pc, 100, 2, 4, 5, false, 0);
  perform public.set_stock(v_nut, v_market, 100, null, 'Count');
  perform public.set_user_locations('7e700000-0000-4000-8000-00000000a006', false, array[v_market]);
  v_ramesh := public.save_party(null, 'Ramesh', '98200 11111', null, null, null, 'Pune', null, true, false, false);
  perform set_config('fx.main', v_main::text, true);
  perform set_config('fx.market', v_market::text, true);
  perform set_config('fx.bolt', v_bolt::text, true);
  perform set_config('fx.nut', v_nut::text, true);
  perform set_config('fx.ramesh', v_ramesh::text, true);
  reset role;
  update public.product_variants set tax_rate_pct = 18 where id = v_bolt;
  set local role authenticated;
  perform pg_temp.act_as('7e700000-0000-4000-8000-00000000a001');
  perform set_config('fx.a', public.create_bill(gen_random_uuid(), v_main, v_ramesh,
    jsonb_build_array(jsonb_build_object('variant_id', v_bolt, 'quantity', 3, 'discount', 18)),
    jsonb_build_array(jsonb_build_object('mode', 'cash', 'amount', 191.16)))::text, true);
  perform set_config('fx.b', public.create_bill(gen_random_uuid(), v_main, v_ramesh,
    jsonb_build_array(jsonb_build_object('variant_id', v_nut, 'quantity', 3, 'discount', 1)), '[]')::text, true);
  perform set_config('fx.c', public.create_bill(gen_random_uuid(), v_main, v_ramesh,
    jsonb_build_array(jsonb_build_object('variant_id', v_nut, 'quantity', 10)),
    jsonb_build_array(jsonb_build_object('mode', 'upi', 'amount', 20)))::text, true);
  perform set_config('fx.d', public.create_bill(gen_random_uuid(), v_main, v_ramesh,
    jsonb_build_array(jsonb_build_object('variant_id', v_bolt, 'quantity', 2)),
    jsonb_build_array(jsonb_build_object('mode', 'cash', 'amount', 141.6)))::text, true);
  perform set_config('fx.e', public.create_bill(gen_random_uuid(), v_main, v_ramesh,
    jsonb_build_array(jsonb_build_object('variant_id', v_nut, 'quantity', 10)), '[]')::text, true);
  perform set_config('fx.f', public.create_bill(gen_random_uuid(), v_market, null,
    jsonb_build_array(jsonb_build_object('variant_id', v_nut, 'quantity', 2)),
    jsonb_build_array(jsonb_build_object('mode', 'cash', 'amount', 10)))::text, true);
  reset role;
  if (pg_temp.bill_row('a')).grand_total <> 191.16 or (pg_temp.bill_row('b')).grand_total <> 14 or (pg_temp.bill_row('b')).balance <> 14
     or (pg_temp.bill_row('c')).balance <> 30 or (pg_temp.bill_row('d')).grand_total <> 141.6 then
    raise exception 'FAIL R0.1: the fixture bills are not what the checks expect';
  end if;
end $$;
-- R1 a return of paid items refunds their value, puts them back on the shelf, and gets its own number.
do $$
declare
  v_note uuid;
  j jsonb;
  v_before numeric := pg_temp.stock('bolt', 'main');
begin
  set local role authenticated;
  perform pg_temp.act_as('7e700000-0000-4000-8000-00000000a003');
  v_note := public.create_credit_note(gen_random_uuid(), pg_temp.fx('a'), jsonb_build_array(pg_temp.ln(1, 1)), 'Wrong size', 'cash');
  perform set_config('fx.n1', v_note::text, true);
  reset role;
  select to_jsonb(n) into j from public.credit_notes as n where n.id = v_note;
  if j ->> 'number' not like 'CMS/%/00001' or (j ->> 'subtotal')::numeric <> 54 or (j ->> 'tax_total')::numeric <> 9.72
     or (j ->> 'grand_total')::numeric <> 63.72 or (j ->> 'applied_amount')::numeric <> 0 or (j ->> 'refund_amount')::numeric <> 63.72
     or j ->> 'refund_mode' <> 'cash' or j ->> 'reason' <> 'Wrong size' then
    raise exception 'FAIL R1.1: the credit note is %', j;
  end if;
  if pg_temp.stock('bolt', 'main') <> v_before + 1 then raise exception 'FAIL R1.2: the returned bolt is not back in stock'; end if;
  if not exists (select 1 from public.stock_movements as m where m.credit_note_id = v_note and m.reason = 'sale_return' and m.change = 1 and m.bill_id = pg_temp.fx('a')) then
    raise exception 'FAIL R1.3: no stock movement was recorded for the return';
  end if;
  if (pg_temp.bill_row('a')).returned_total <> 63.72 or (pg_temp.bill_row('a')).refunded_total <> 63.72 or (pg_temp.bill_row('a')).balance <> 0
     or (pg_temp.bill_row('a')).paid_total <> 191.16 or (pg_temp.bill_row('a')).grand_total <> 191.16 then
    raise exception 'FAIL R1.4: the bill after the return is %', to_jsonb(pg_temp.bill_row('a'));
  end if;
  -- Same request id again: the same credit note, and nothing moves a second time.
  set local role authenticated;
  perform pg_temp.act_as('7e700000-0000-4000-8000-00000000a003');
  if public.create_credit_note((select request_id from public.credit_notes where id = v_note), pg_temp.fx('a'), jsonb_build_array(pg_temp.ln(1, 1)), 'Wrong size', 'cash') <> v_note then
    raise exception 'FAIL R1.5: asking again made a second credit note';
  end if;
  reset role;
  if pg_temp.stock('bolt', 'main') <> v_before + 1 or (pg_temp.bill_row('a')).returned_total <> 63.72 then raise exception 'FAIL R1.6: asking again moved stock or money'; end if;
end $$;
-- R2 the lines of all returns add up to the bill, to the paisa. Nothing can be returned twice.
do $$
declare
  v_second uuid;
  v_third uuid;
begin
  set local role authenticated;
  perform pg_temp.act_as('7e700000-0000-4000-8000-00000000a003');
  v_second := public.create_credit_note(gen_random_uuid(), pg_temp.fx('a'), jsonb_build_array(pg_temp.ln(1, 1)), 'Second', 'cash');
  v_third := public.create_credit_note(gen_random_uuid(), pg_temp.fx('a'), jsonb_build_array(pg_temp.ln(1, 1)), 'Third', 'upi');
  perform pg_temp.expect_fail('R2.1', format($q$select public.create_credit_note(gen_random_uuid(), %L, %L::jsonb, 'Again', 'cash')$q$, pg_temp.fx('a'), jsonb_build_array(pg_temp.ln(1, 1))),
    'Only 0 of Bolt 8 mm pc can still be returned.');
  reset role;
  if (select sum(ci.line_net) from public.credit_note_items as ci where ci.bill_item_id = (select id from public.bill_items where bill_id = pg_temp.fx('a'))) <> 162
     or (select sum(ci.line_tax) from public.credit_note_items as ci where ci.bill_item_id = (select id from public.bill_items where bill_id = pg_temp.fx('a'))) <> 29.16 then
    raise exception 'FAIL R2.2: the three returns do not add up to the bill line';
  end if;
  if (pg_temp.bill_row('a')).returned_total <> 191.16 or (pg_temp.bill_row('a')).refunded_total <> 191.16 then raise exception 'FAIL R2.3: bill A is not fully returned'; end if;
  if (select number from public.credit_notes where id = v_third) not like 'CMS/%/00003' then raise exception 'FAIL R2.4: the third number is %', (select number from public.credit_notes where id = v_third); end if;
  -- Nut has a 1 discount over 3 pieces: the parts are 4.67, 4.67 and the rest.
end $$;
-- R3 a return on a credit bill cancels what is owed, and needs no refund.
do $$
declare
  v_note uuid;
begin
  set local role authenticated;
  perform pg_temp.act_as('7e700000-0000-4000-8000-00000000a003');
  v_note := public.create_credit_note(gen_random_uuid(), pg_temp.fx('b'), jsonb_build_array(pg_temp.ln(1, 1)), 'Not needed', null);
  reset role;
  if (select applied_amount from public.credit_notes where id = v_note) <> 4.67 or (select refund_amount from public.credit_notes where id = v_note) <> 0
     or (select refund_mode from public.credit_notes where id = v_note) is not null then
    raise exception 'FAIL R3.1: the first part is %', (select to_jsonb(n) from public.credit_notes as n where n.id = v_note);
  end if;
  if (pg_temp.bill_row('b')).balance <> 9.33 or (pg_temp.bill_row('b')).paid_total <> 0 or (pg_temp.bill_row('b')).returned_total <> 4.67 then
    raise exception 'FAIL R3.2: bill B is %', to_jsonb(pg_temp.bill_row('b'));
  end if;
  -- Thirds of 14.00 are 4.67, 4.67 and 4.66: the last one takes what is left.
  set local role authenticated;
  perform pg_temp.act_as('7e700000-0000-4000-8000-00000000a003');
  v_note := public.create_credit_note(gen_random_uuid(), pg_temp.fx('b'), jsonb_build_array(pg_temp.ln(1, 1)), 'Second', null);
  if (select grand_total from public.credit_notes where id = v_note) <> 4.67 then raise exception 'FAIL R3.3: the second third is %', (select grand_total from public.credit_notes where id = v_note); end if;
  v_note := public.create_credit_note(gen_random_uuid(), pg_temp.fx('b'), jsonb_build_array(pg_temp.ln(1, 1)), 'Last', null);
  reset role;
  if (select grand_total from public.credit_notes where id = v_note) <> 4.66 or (pg_temp.bill_row('b')).balance <> 0 or (pg_temp.bill_row('b')).returned_total <> 14 then
    raise exception 'FAIL R3.3: the last third is %, bill B is %', (select grand_total from public.credit_notes where id = v_note), to_jsonb(pg_temp.bill_row('b'));
  end if;
  -- The customer's credit and statement follow.
  set local role authenticated;
  perform pg_temp.act_as('7e700000-0000-4000-8000-00000000a001');
  if (select owed from public.list_credit_parties() where name = 'Ramesh') <> 30 + 50 then
    raise exception 'FAIL R3.4: Ramesh owes % (bills C and E)', (select owed from public.list_credit_parties() where name = 'Ramesh');
  end if;
  reset role;
end $$;
-- R4 a return bigger than the credit left cancels the credit and refunds the rest, and says how it was refunded.
do $$
declare
  v_note uuid;
begin
  set local role authenticated;
  perform pg_temp.act_as('7e700000-0000-4000-8000-00000000a003');
  perform pg_temp.expect_fail('R4.1', format($q$select public.create_credit_note(gen_random_uuid(), %L, %L::jsonb, 'All back', null)$q$, pg_temp.fx('c'), jsonb_build_array(pg_temp.ln(1, 10))), 'Choose how the refund was paid.');
  perform pg_temp.expect_fail('R4.2', format($q$select public.create_credit_note(gen_random_uuid(), %L, %L::jsonb, 'All back', 'gift card')$q$, pg_temp.fx('c'), jsonb_build_array(pg_temp.ln(1, 10))), 'Choose how the refund was paid.');
  v_note := public.create_credit_note(gen_random_uuid(), pg_temp.fx('c'), jsonb_build_array(pg_temp.ln(1, 10)), 'All back', 'upi');
  reset role;
  if (select applied_amount from public.credit_notes where id = v_note) <> 30 or (select refund_amount from public.credit_notes where id = v_note) <> 20
     or (select refund_mode from public.credit_notes where id = v_note) <> 'upi' then
    raise exception 'FAIL R4.3: the split is %', (select to_jsonb(n) from public.credit_notes as n where n.id = v_note);
  end if;
  if (pg_temp.bill_row('c')).balance <> 0 or (pg_temp.bill_row('c')).paid_total <> 20 or (pg_temp.bill_row('c')).returned_total <> 50 or (pg_temp.bill_row('c')).refunded_total <> 20 then
    raise exception 'FAIL R4.4: bill C is %', to_jsonb(pg_temp.bill_row('c'));
  end if;
end $$;
-- R5 what a return refuses.
do $$
declare
  v_main_stock numeric := pg_temp.stock('bolt', 'main');
begin
  set local role authenticated;
  perform pg_temp.act_as('7e700000-0000-4000-8000-00000000a003');
  perform pg_temp.expect_fail('R5.1', format($q$select public.create_credit_note(gen_random_uuid(), %L, %L::jsonb, '', 'cash')$q$, pg_temp.fx('d'), jsonb_build_array(pg_temp.ln(1, 1))), 'Give a reason of 1 to 300 characters.');
  perform pg_temp.expect_fail('R5.2', format($q$select public.create_credit_note(gen_random_uuid(), %L, '[]'::jsonb, 'x', 'cash')$q$, pg_temp.fx('d')), 'Choose at least one item to return.');
  perform pg_temp.expect_fail('R5.3', format($q$select public.create_credit_note(gen_random_uuid(), %L, %L::jsonb, 'x', 'cash')$q$, pg_temp.fx('d'), jsonb_build_array(pg_temp.ln(1, 1), pg_temp.ln(1, 1))), 'Each item can be on a return once.');
  perform pg_temp.expect_fail('R5.4', format($q$select public.create_credit_note(gen_random_uuid(), %L, %L::jsonb, 'x', 'cash')$q$, pg_temp.fx('d'), jsonb_build_array(pg_temp.ln(1, 0))), 'Enter a quantity above zero%');
  perform pg_temp.expect_fail('R5.5', format($q$select public.create_credit_note(gen_random_uuid(), %L, %L::jsonb, 'x', 'cash')$q$, pg_temp.fx('d'), jsonb_build_array(pg_temp.ln(1, 3))), 'Only 2 of Bolt 8 mm pc can still be returned.');
  perform pg_temp.expect_fail('R5.6', format($q$select public.create_credit_note(gen_random_uuid(), %L, %L::jsonb, 'x', 'cash')$q$, pg_temp.fx('d'), jsonb_build_array(pg_temp.ln(2, 1))), 'Line 2 is not on this bill.');
  perform pg_temp.expect_fail('R5.7', $q$select public.create_credit_note(gen_random_uuid(), gen_random_uuid(), '[{"line_no":1,"quantity":1}]'::jsonb, 'x', 'cash')$q$, 'That bill no longer exists.');
  perform pg_temp.expect_fail('R5.8', format($q$select public.create_credit_note(null, %L, %L::jsonb, 'x', 'cash')$q$, pg_temp.fx('d'), jsonb_build_array(pg_temp.ln(1, 1))), 'The return has no request id.');
  -- Who may.
  perform pg_temp.act_as('7e700000-0000-4000-8000-00000000a002');
  perform pg_temp.expect_fail('R5.9', format($q$select public.create_credit_note(gen_random_uuid(), %L, %L::jsonb, 'x', 'cash')$q$, pg_temp.fx('d'), jsonb_build_array(pg_temp.ln(1, 1))), 'You are not allowed to take returns.');
  perform pg_temp.act_as('7e700000-0000-4000-8000-00000000a004');
  perform pg_temp.expect_fail('R5.10', format($q$select public.create_credit_note(gen_random_uuid(), %L, %L::jsonb, 'x', 'cash')$q$, pg_temp.fx('d'), jsonb_build_array(pg_temp.ln(1, 1))), 'You are not allowed to take returns.');
  perform pg_temp.act_as('7e700000-0000-4000-8000-00000000a006');
  perform pg_temp.expect_fail('R5.11', format($q$select public.create_credit_note(gen_random_uuid(), %L, %L::jsonb, 'x', 'cash')$q$, pg_temp.fx('d'), jsonb_build_array(pg_temp.ln(1, 1))), 'That bill no longer exists.');
  perform pg_temp.act_as('7e700000-0000-4000-8000-00000000b001');
  perform pg_temp.expect_fail('R5.12', format($q$select public.create_credit_note(gen_random_uuid(), %L, %L::jsonb, 'x', 'cash')$q$, pg_temp.fx('d'), jsonb_build_array(pg_temp.ln(1, 1))), 'That bill no longer exists.');
  reset role;
  if pg_temp.stock('bolt', 'main') <> v_main_stock or (pg_temp.bill_row('d')).returned_total <> 0 then raise exception 'FAIL R5.13: a refused return changed stock or the bill'; end if;
  -- A person limited to Market store may take a return there.
  set local role authenticated;
  perform pg_temp.act_as('7e700000-0000-4000-8000-00000000a006');
  perform public.create_credit_note(gen_random_uuid(), pg_temp.fx('f'), jsonb_build_array(pg_temp.ln(1, 1)), 'Market return', 'cash');
  reset role;
  if (pg_temp.bill_row('f')).refunded_total <> 5 or pg_temp.stock('nut', 'market') <> 99 then
    raise exception 'FAIL R5.14: Market bill F is % and Market nut stock is %', to_jsonb(pg_temp.bill_row('f')), pg_temp.stock('nut', 'market');
  end if;
end $$;
-- R6 goods that cannot be sold again do not go back on the shelf. A void bill takes no returns.
do $$
declare
  v_before numeric := pg_temp.stock('bolt', 'main');
  v_note uuid;
begin
  set local role authenticated;
  perform pg_temp.act_as('7e700000-0000-4000-8000-00000000a003');
  v_note := public.create_credit_note(gen_random_uuid(), pg_temp.fx('d'), jsonb_build_array(pg_temp.ln(1, 1, false)), 'Damaged', 'cash');
  reset role;
  if pg_temp.stock('bolt', 'main') <> v_before then raise exception 'FAIL R6.1: stock grew for goods that were not put back'; end if;
  if exists (select 1 from public.stock_movements as m where m.credit_note_id = v_note) then raise exception 'FAIL R6.2: a stock movement was made for goods that were not put back'; end if;
  if (select restock from public.credit_note_items where credit_note_id = v_note) is not false then raise exception 'FAIL R6.3: restock was not kept'; end if;
  -- A void bill.
  set local role authenticated;
  perform pg_temp.act_as('7e700000-0000-4000-8000-00000000a001');
  perform public.void_bill(pg_temp.fx('e'), 'Mistake');
  perform pg_temp.expect_fail('R6.4', format($q$select public.create_credit_note(gen_random_uuid(), %L, %L::jsonb, 'x', 'cash')$q$, pg_temp.fx('e'), jsonb_build_array(pg_temp.ln(1, 1))), 'A void bill cannot take returns.');
  reset role;
end $$;
-- R7 a bill with a return cannot be voided.
do $$
begin
  set local role authenticated;
  perform pg_temp.act_as('7e700000-0000-4000-8000-00000000a001');
  perform pg_temp.expect_fail('R7.1', format($q$select public.void_bill(%L, 'Try')$q$, pg_temp.fx('d')), 'Items were returned against this bill, so it cannot be voided.');
  reset role;
  if (pg_temp.bill_row('d')).status <> 'final' then raise exception 'FAIL R7.2: the bill was voided'; end if;
end $$;
-- R8 a return after money was collected, and the collection after a return.
do $$
declare
  v_bill uuid;
  v_collection uuid;
  v_note uuid;
begin
  -- A new credit bill: Nut x10 = 50 on credit. Return 4 (20) first, then collect what is left.
  set local role authenticated;
  perform pg_temp.act_as('7e700000-0000-4000-8000-00000000a001');
  v_bill := public.create_bill(gen_random_uuid(), pg_temp.fx('main'), pg_temp.fx('ramesh'),
    jsonb_build_array(jsonb_build_object('variant_id', pg_temp.fx('nut'), 'quantity', 10)), '[]');
  perform set_config('fx.g', v_bill::text, true);
  perform public.create_credit_note(gen_random_uuid(), v_bill, jsonb_build_array(pg_temp.ln(1, 4)), 'Four back', null);
  reset role;
  if (pg_temp.bill_row('g')).balance <> 30 or (pg_temp.bill_row('g')).returned_total <> 20 then raise exception 'FAIL R8.1: bill G is %', to_jsonb(pg_temp.bill_row('g')); end if;
  set local role authenticated;
  perform pg_temp.act_as('7e700000-0000-4000-8000-00000000a001');
  perform pg_temp.expect_fail('R8.2', format($q$select public.collect_payment(gen_random_uuid(), %L, %L, 'cash', 31, '', '', %L)$q$, pg_temp.fx('ramesh'), pg_temp.fx('main'), v_bill), 'The amount is more than the bill still owes (30.00).');
  v_collection := public.collect_payment(gen_random_uuid(), pg_temp.fx('ramesh'), pg_temp.fx('main'), 'cash', 30, '', '', v_bill);
  reset role;
  if (pg_temp.bill_row('g')).balance <> 0 or (pg_temp.bill_row('g')).paid_total <> 30 then raise exception 'FAIL R8.3: bill G after collecting is %', to_jsonb(pg_temp.bill_row('g')); end if;
  -- The rest comes back as a refund, since nothing is owed any more.
  set local role authenticated;
  perform pg_temp.act_as('7e700000-0000-4000-8000-00000000a003');
  v_note := public.create_credit_note(gen_random_uuid(), v_bill, jsonb_build_array(pg_temp.ln(1, 6)), 'Rest back', 'cash');
  reset role;
  if (select refund_amount from public.credit_notes where id = v_note) <> 30 or (pg_temp.bill_row('g')).refunded_total <> 30 or (pg_temp.bill_row('g')).returned_total <> 50 then
    raise exception 'FAIL R8.4: the refund after collecting is %', (select to_jsonb(n) from public.credit_notes as n where n.id = v_note);
  end if;
  -- The collection can still be voided while the bill's own rule holds.
  set local role authenticated;
  perform pg_temp.act_as('7e700000-0000-4000-8000-00000000a001');
  perform public.void_collection(v_collection, 'Entered twice');
  reset role;
  if (pg_temp.bill_row('g')).balance <> 30 or (pg_temp.bill_row('g')).paid_total <> 0 then raise exception 'FAIL R8.5: bill G after voiding the collection is %', to_jsonb(pg_temp.bill_row('g')); end if;
end $$;
-- R9 the customer's statement lists the credit a return cancelled.
do $$
declare
  j jsonb;
begin
  set local role authenticated;
  perform pg_temp.act_as('7e700000-0000-4000-8000-00000000a001');
  j := public.get_party_credit(pg_temp.fx('ramesh'));
  if (select count(*) from jsonb_array_elements(j -> 'statement') as s where s ->> 'kind' = 'return') <> 5 then
    raise exception 'FAIL R9.1: the statement has % return lines (expected 5: B three times, C, G)', (select count(*) from jsonb_array_elements(j -> 'statement') as s where s ->> 'kind' = 'return');
  end if;
  -- Credit on the statement equals what the list says is owed: bills' debits less collections and returns.
  if (select sum((s ->> 'debit')::numeric - (s ->> 'credit')::numeric) from jsonb_array_elements(j -> 'statement') as s) <> (j ->> 'outstanding')::numeric then
    raise exception 'FAIL R9.2: the statement adds up to % but the customer owes %', (select sum((s ->> 'debit')::numeric - (s ->> 'credit')::numeric) from jsonb_array_elements(j -> 'statement') as s), j ->> 'outstanding';
  end if;
  reset role;
end $$;
-- R10 reading: a credit note, the list, the bill's returns, and who sees what.
do $$
declare
  j jsonb;
  r record;
begin
  set local role authenticated;
  perform pg_temp.act_as('7e700000-0000-4000-8000-00000000a004');
  j := public.get_credit_note(pg_temp.fx('n1'));
  if j ->> 'number' not like 'CMS/%/00001' or (j -> 'bill' ->> 'number') <> (select number from public.bills where id = pg_temp.fx('a'))
     or (j ->> 'grandTotal')::numeric <> 63.72 or jsonb_array_length(j -> 'items') <> 1 or (j -> 'items' -> 0 ->> 'quantity')::numeric <> 1
     or (j -> 'party' ->> 'name') <> 'Ramesh' or (j ->> 'refundMode') <> 'cash' or coalesce(j -> 'workspace' ->> 'name', '') = '' then
    raise exception 'FAIL R10.1: the credit note reads %', j;
  end if;
  if j::text ilike '%cost%' or j::text ilike '%buy%' then raise exception 'FAIL R10.2: cost leaked through get_credit_note'; end if;
  select * into r from public.list_credit_notes() limit 1;
  if r.total_count <> (select count(*) from public.credit_notes where tenant_id = (select tenant_id from public.users where id = '7e700000-0000-4000-8000-00000000a004'))
     or r.range_total <> (select sum(grand_total) from public.credit_notes where tenant_id = (select tenant_id from public.users where id = '7e700000-0000-4000-8000-00000000a004')) then
    raise exception 'FAIL R10.3: the list says % notes worth %', r.total_count, r.range_total;
  end if;
  if (select count(*) from public.list_credit_notes('ramesh')) = 0 or (select count(*) from public.list_credit_notes('zzzz')) <> 0
     or (select count(*) from public.list_credit_notes((select number from public.bills where id = pg_temp.fx('a')))) <> 3 then
    raise exception 'FAIL R10.4: search is wrong';
  end if;
  j := public.get_bill(pg_temp.fx('a'));
  if jsonb_array_length(j -> 'returns') <> 3 or (j ->> 'returnedTotal')::numeric <> 191.16 or (j -> 'items' -> 0 ->> 'returnedQuantity')::numeric <> 3 then
    raise exception 'FAIL R10.5: bill A reads %', j;
  end if;
  -- The scoped person sees Market returns only, a Sales person none, another workspace none.
  perform pg_temp.act_as('7e700000-0000-4000-8000-00000000a006');
  if (select count(*) from public.list_credit_notes()) <> 1 or public.get_credit_note(pg_temp.fx('n1')) is not null then raise exception 'FAIL R10.6: the Market person sees Main store returns'; end if;
  perform pg_temp.act_as('7e700000-0000-4000-8000-00000000a005');
  if (select count(*) from public.list_credit_notes()) <> 0 or public.get_credit_note(pg_temp.fx('n1')) is not null then raise exception 'FAIL R10.7: a Sales person reads returns'; end if;
  perform pg_temp.act_as('7e700000-0000-4000-8000-00000000b001');
  if (select count(*) from public.list_credit_notes()) <> 0 or public.get_credit_note(pg_temp.fx('n1')) is not null then raise exception 'FAIL R10.8: another workspace reads returns'; end if;
  reset role;
  -- Nobody can write the tables directly.
  set local role authenticated;
  perform pg_temp.act_as('7e700000-0000-4000-8000-00000000a001');
  perform pg_temp.expect_fail('R10.9', $q$delete from public.credit_notes$q$, 'permission denied%');
  perform pg_temp.expect_fail('R10.10', $q$update public.bills set returned_total = 0$q$, 'permission denied%');
  reset role;
end $$;
-- R11 sales figures are net of returns, on the day of the return.
do $$
declare
  v_sold numeric;
  v_returned numeric;
  r record;
  j jsonb;
begin
  select coalesce(sum(b.grand_total), 0) into v_sold from public.bills as b where b.status = 'final' and b.tenant_id = (select tenant_id from public.users where id = '7e700000-0000-4000-8000-00000000a001');
  select coalesce(sum(n.grand_total), 0) into v_returned from public.credit_notes as n where n.tenant_id = (select tenant_id from public.users where id = '7e700000-0000-4000-8000-00000000a001');
  if v_returned <= 0 or v_sold <= 0 then raise exception 'FAIL R11.1: the fixtures made no sales or returns to measure'; end if;
  set local role authenticated;
  perform pg_temp.act_as('7e700000-0000-4000-8000-00000000a001');
  select * into r from public.sales_summary();
  if r.sales_today <> v_sold - v_returned then raise exception 'FAIL R11.2: sales today is % but sold % less returned %', r.sales_today, v_sold, v_returned; end if;
  if (select sum(s.sales) from public.sales_series(14) as s) <> v_sold - v_returned then raise exception 'FAIL R11.3: the series adds up to %', (select sum(s.sales) from public.sales_series(14) as s); end if;
  -- Bolt: sold 3 + 2, returned 3 + 1 (the damaged one counts too) = 1 left. Nut: all of B and C came back, E was voided, G came back, F has 2 - 1.
  if (select string_agg(t.product_name || ':' || t.quantity, ',' order by t.product_name) from public.top_products(30, 10) as t) <> 'Bolt:1.000,Nut:1.000' then
    raise exception 'FAIL R11.4: top products are %', (select string_agg(t.product_name || ':' || t.quantity, ',' order by t.product_name) from public.top_products(30, 10) as t);
  end if;
  perform public.save_billing_settings(null, 4, 'Asia/Kolkata', 1000);
  if (select sales_month from public.sales_target_progress()) <> v_sold - v_returned then raise exception 'FAIL R11.5: this month is %', (select sales_month from public.sales_target_progress()); end if;
  reset role;
end $$;
rollback;
