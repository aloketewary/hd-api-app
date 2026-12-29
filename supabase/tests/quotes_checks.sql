-- =============================================================================
-- Quotation checks (migration 20270108000000_quotes.sql): create_quote, approve_quote, reject_quote, cancel_quote,
-- bill_from_quote, list_quotes, get_quote, quotes_summary, and that no client can send a price.
-- Run after every migration, with psql -v ON_ERROR_STOP=1. One transaction, ends with ROLLBACK.
-- Failure convention: 'FAIL <id>: <reason>'.
--
-- Fixtures, tenant quo-a (standard plan):
--   owner-a (Admin), sales-a and sales2-a (Sales: quotes.create, discounts.apply, limit 5 percent), mgr-a (Store Manager:
--   approves, discounts override, bills), counter-a (Billing: bills.create, limit 5 percent), audit-a (Auditor: bills.view),
--   blank-a (no billing or quote permission), plain-a (custom: quotes.create only, no discounts), scoped-a (custom:
--   quotes.create and bills.create, only Market store). Tenant quo-b: owner-b.
-- Catalog: Bolt (sells 60, tax 18 percent), Nut (sells 5, no tax). Stock: Bolt 10 and Nut 100 at Main store, Bolt 4 at Market.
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
create function pg_temp.line(p_variant text, p_qty numeric, p_disc numeric default 0) returns jsonb language sql as $$
  select jsonb_build_object('variant_id', pg_temp.fx(p_variant), 'quantity', p_qty, 'discount', p_disc)
$$;
do $$
declare
  v_a uuid;
  v_b uuid;
  v_blank uuid;
  v_plain uuid;
  v_scoped uuid;
begin
  insert into public.tenants (slug, name) values ('quo-a', 'Quo A') returning id into v_a;
  update public.tenant_subscriptions set plan_code = 'standard' where tenant_id = v_a;
  insert into public.tenants (slug, name) values ('quo-b', 'Quo B') returning id into v_b;
  insert into auth.users (id, email) values
    ('9a0e0000-0000-4000-8000-00000000a001', 'owner-a@example.invalid'),
    ('9a0e0000-0000-4000-8000-00000000a002', 'sales-a@example.invalid'),
    ('9a0e0000-0000-4000-8000-00000000a003', 'sales2-a@example.invalid'),
    ('9a0e0000-0000-4000-8000-00000000a004', 'mgr-a@example.invalid'),
    ('9a0e0000-0000-4000-8000-00000000a005', 'counter-a@example.invalid'),
    ('9a0e0000-0000-4000-8000-00000000a006', 'audit-a@example.invalid'),
    ('9a0e0000-0000-4000-8000-00000000a007', 'blank-a@example.invalid'),
    ('9a0e0000-0000-4000-8000-00000000a008', 'plain-a@example.invalid'),
    ('9a0e0000-0000-4000-8000-00000000a009', 'scoped-a@example.invalid'),
    ('9a0e0000-0000-4000-8000-00000000b001', 'owner-b@example.invalid');
  insert into public.roles (tenant_id, name, description) values (v_a, 'Blank', 'Test: nothing.') returning id into v_blank;
  insert into public.role_permissions (tenant_id, role_id, permission_code) values (v_a, v_blank, 'products.view');
  insert into public.roles (tenant_id, name, description) values (v_a, 'Plain quoter', 'Test: quotations, no discounts.') returning id into v_plain;
  insert into public.role_permissions (tenant_id, role_id, permission_code) values (v_a, v_plain, 'quotes.create');
  insert into public.roles (tenant_id, name, description) values (v_a, 'Scoped', 'Test: quotations and bills at one store.') returning id into v_scoped;
  insert into public.role_permissions (tenant_id, role_id, permission_code) values (v_a, v_scoped, 'quotes.create'), (v_a, v_scoped, 'bills.create');
  insert into public.users (id, tenant_id, email, full_name, role_id)
  select x.id::uuid, x.tenant, x.email, x.full_name, r.id
    from (values
      ('9a0e0000-0000-4000-8000-00000000a001', v_a, 'owner-a@example.invalid', 'Owner A', 'Admin'),
      ('9a0e0000-0000-4000-8000-00000000a002', v_a, 'sales-a@example.invalid', 'Sales A', 'Sales'),
      ('9a0e0000-0000-4000-8000-00000000a003', v_a, 'sales2-a@example.invalid', 'Sales Two', 'Sales'),
      ('9a0e0000-0000-4000-8000-00000000a004', v_a, 'mgr-a@example.invalid', 'Manager A', 'Store Manager'),
      ('9a0e0000-0000-4000-8000-00000000a005', v_a, 'counter-a@example.invalid', 'Counter A', 'Billing'),
      ('9a0e0000-0000-4000-8000-00000000a006', v_a, 'audit-a@example.invalid', 'Audit A', 'Auditor'),
      ('9a0e0000-0000-4000-8000-00000000a007', v_a, 'blank-a@example.invalid', 'Blank A', 'Blank'),
      ('9a0e0000-0000-4000-8000-00000000a008', v_a, 'plain-a@example.invalid', 'Plain A', 'Plain quoter'),
      ('9a0e0000-0000-4000-8000-00000000a009', v_a, 'scoped-a@example.invalid', 'Scoped A', 'Scoped'),
      ('9a0e0000-0000-4000-8000-00000000b001', v_b, 'owner-b@example.invalid', 'Owner B', 'Admin')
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
begin
  set local role authenticated;
  perform pg_temp.act_as('9a0e0000-0000-4000-8000-00000000a001');
  select u.id into v_pc from public.product_units as u where u.symbol = 'pc';
  select l.id into v_main from public.locations as l order by l.created_at limit 1;
  insert into public.locations (name, kind, created_at) values ('Market store', 'store', now() + interval '1 minute') returning id into v_market;
  v_bolt := public.save_variant(null, 'Bolt', null, 'BT-1', '8 mm', v_pc, 10, 40, 50, 60, false, 0);
  perform public.set_stock(v_bolt, v_market, 4, null, 'Count');
  v_nut := public.save_variant(null, 'Nut', null, 'NT-1', 'M8', v_pc, 100, 2, 4, 5, false, 0);
  perform public.set_user_locations('9a0e0000-0000-4000-8000-00000000a009', false, array[v_market]);
  perform set_config('fx.main', v_main::text, true);
  perform set_config('fx.market', v_market::text, true);
  perform set_config('fx.bolt', v_bolt::text, true);
  perform set_config('fx.nut', v_nut::text, true);
  perform set_config('fx.cust', public.save_party(null, 'Regular customer', null, null, null, null, null, null, true, false, false)::text, true);
  perform set_config('fx.cust2', public.save_party(null, 'Second customer', null, null, null, null, null, null, true, false, false)::text, true);
  perform set_config('fx.contractor', public.save_party(null, 'Only a contractor', null, null, null, null, null, null, false, true, false)::text, true);
  perform set_config('fx.retired', public.save_party(null, 'Retired customer', null, null, null, null, null, null, true, false, false, false)::text, true);
  reset role;
  update public.product_variants set tax_rate_pct = 18 where id = v_bolt;
end $$;
-- Q1 making a quotation.
do $$
declare
  v_quote uuid;
  q record;
  v_fy text := public.financial_year_label((now() at time zone 'Asia/Kolkata')::date, 4);
  v_today date := (now() at time zone 'Asia/Kolkata')::date;
begin
  set local role authenticated;
  perform pg_temp.act_as('9a0e0000-0000-4000-8000-00000000a002');
  -- 2 Bolts = 120, discount 3 (within 5 percent), tax 18 percent on 117 = 21.06, total 138.06. A client price and tax rate are ignored.
  v_quote := public.create_quote('aaaa0000-0000-4000-8000-000000000001', pg_temp.fx('main'), pg_temp.fx('cust'),
    jsonb_build_array(jsonb_build_object('variant_id', pg_temp.fx('bolt'), 'quantity', 2, 'discount', 3, 'unit_price', 1, 'tax_rate_pct', 0)), 7, '  Delivery on Friday ');
  -- The whole row includes the hidden referrer column, which clients cannot read, so read it as the owner.
  reset role;
  select * into q from public.quotes where id = v_quote;
  set local role authenticated;
  if q.number <> 'QMS/' || v_fy || '/00001' then raise exception 'FAIL Q1.1: number is %', q.number; end if;
  if q.status <> 'pending' or q.subtotal <> 120 or q.discount_total <> 3 or q.tax_total <> 21.06 or q.grand_total <> 138.06 then
    raise exception 'FAIL Q1.2: % / % / % / % / %', q.status, q.subtotal, q.discount_total, q.tax_total, q.grand_total;
  end if;
  if q.valid_until <> v_today + 7 or q.note <> 'Delivery on Friday' or q.party_id <> pg_temp.fx('cust') then raise exception 'FAIL Q1.3: dates, note or party are wrong'; end if;
  if (select unit_price from public.quote_items where quote_id = v_quote) <> 60 or (select tax_rate_pct from public.quote_items where quote_id = v_quote) <> 18 then
    raise exception 'FAIL Q1.4: the client price or tax rate was used';
  end if;
  perform set_config('fx.q1', v_quote::text, true);
  -- Asking again returns the same quotation.
  if public.create_quote('aaaa0000-0000-4000-8000-000000000001', pg_temp.fx('main'), pg_temp.fx('cust'), jsonb_build_array(pg_temp.line('nut', 1))) <> v_quote then
    raise exception 'FAIL Q1.5: a repeated request made a new quotation';
  end if;
  -- More than is in stock is fine. Nothing is held.
  perform public.create_quote('aaaa0000-0000-4000-8000-000000000002', pg_temp.fx('main'), pg_temp.fx('cust'), jsonb_build_array(pg_temp.line('bolt', 50)));
  reset role;
  if (select quantity from public.stock_levels where variant_id = pg_temp.fx('bolt') and location_id = pg_temp.fx('main')) <> 10 then
    raise exception 'FAIL Q1.6: a quotation changed stock';
  end if;
  if (select count(*) from public.quotes) <> 2 then raise exception 'FAIL Q1.7: % quotations', (select count(*) from public.quotes); end if;
  -- The second number follows the first, and invoices are a separate series.
  if (select number from public.quotes where request_id = 'aaaa0000-0000-4000-8000-000000000002') <> 'QMS/' || v_fy || '/00002' then raise exception 'FAIL Q1.8: second number'; end if;
end $$;
-- Q2 refused quotations.
do $$
declare
  v_main uuid := pg_temp.fx('main');
  v_cust uuid := pg_temp.fx('cust');
  v_q text := $q$select public.create_quote(gen_random_uuid(), %L, %L, %L::jsonb, %s, %L)$q$;
  v_ok jsonb := jsonb_build_array(pg_temp.line('nut', 1));
begin
  set local role authenticated;
  perform pg_temp.act_as('9a0e0000-0000-4000-8000-00000000a002');
  perform pg_temp.expect_fail('Q2.1', format(v_q, v_main, null, v_ok, 7, ''), 'Choose an active customer.');
  perform pg_temp.expect_fail('Q2.2', format(v_q, v_main, pg_temp.fx('contractor'), v_ok, 7, ''), 'Choose an active customer.');
  perform pg_temp.expect_fail('Q2.3', format(v_q, v_main, pg_temp.fx('retired'), v_ok, 7, ''), 'Choose an active customer.');
  perform pg_temp.expect_fail('Q2.4', format(v_q, v_main, v_cust, v_ok, 0, ''), 'A quotation can be valid for 1 to 90 days.');
  perform pg_temp.expect_fail('Q2.5', format(v_q, v_main, v_cust, v_ok, 91, ''), 'A quotation can be valid for 1 to 90 days.');
  perform pg_temp.expect_fail('Q2.6', format(v_q, v_main, v_cust, v_ok, 7, repeat('x', 301)), 'A note can have 300 characters at most.');
  perform pg_temp.expect_fail('Q2.7', format(v_q, v_main, v_cust, '[]', 7, ''), 'A quotation needs 1 to 100 items.');
  perform pg_temp.expect_fail('Q2.8', format(v_q, v_main, v_cust, jsonb_build_array(pg_temp.line('nut', 1), pg_temp.line('nut', 2)), 7, ''), 'Each item can be on the quotation once. Change its quantity instead.');
  perform pg_temp.expect_fail('Q2.9', format(v_q, v_main, v_cust, jsonb_build_array(pg_temp.line('nut', 0)), 7, ''), 'Quantities must be above zero, with up to 3 decimals.');
  perform pg_temp.expect_fail('Q2.10', format(v_q, v_main, v_cust, jsonb_build_array(pg_temp.line('nut', 1.2345)), 7, ''), 'Quantities must be above zero, with up to 3 decimals.');
  perform pg_temp.expect_fail('Q2.11', format(v_q, v_main, v_cust, '[{"variant_id": "nope", "quantity": 1}]', 7, ''), 'An item on the quotation is not valid.');
  perform pg_temp.expect_fail('Q2.12', format(v_q, v_main, v_cust, jsonb_build_array(jsonb_build_object('variant_id', gen_random_uuid(), 'quantity', 1)), 7, ''), 'An item on the quotation is no longer available.');
  -- Sales holds a 5 percent limit: 3.01 on 60 is over.
  perform pg_temp.expect_fail('Q2.13', format(v_q, v_main, v_cust, jsonb_build_array(pg_temp.line('bolt', 1, 3.01)), 7, ''), 'The discount on Bolt is above your limit of 5.00 percent.');
  perform pg_temp.expect_fail('Q2.14', format(v_q, v_main, v_cust, jsonb_build_array(pg_temp.line('bolt', 1, 61)), 7, ''), 'The discount on Bolt cannot be more than the item total.');
  -- A person who may quote but not discount, and people who may not quote at all.
  perform pg_temp.act_as('9a0e0000-0000-4000-8000-00000000a008');
  perform pg_temp.expect_fail('Q2.15', format(v_q, v_main, v_cust, jsonb_build_array(pg_temp.line('bolt', 1, 0.5)), 7, ''), 'You are not allowed to give discounts.');
  perform pg_temp.act_as('9a0e0000-0000-4000-8000-00000000a006');
  perform pg_temp.expect_fail('Q2.17', format(v_q, v_main, v_cust, v_ok, 7, ''), 'You are not allowed to create quotations.');
  perform pg_temp.act_as('9a0e0000-0000-4000-8000-00000000a007');
  perform pg_temp.expect_fail('Q2.18', format(v_q, v_main, v_cust, v_ok, 7, ''), 'You are not allowed to create quotations.');
  -- Scoped to Market store: Main store is refused. Another workspace sees none of this.
  perform pg_temp.act_as('9a0e0000-0000-4000-8000-00000000a009');
  perform pg_temp.expect_fail('Q2.19', format(v_q, v_main, v_cust, v_ok, 7, ''), 'You do not have access to that location.');
  perform pg_temp.act_as('9a0e0000-0000-4000-8000-00000000b001');
  perform pg_temp.expect_fail('Q2.20', format(v_q, v_main, v_cust, v_ok, 7, ''), 'Choose an active store or warehouse.');
  reset role;
  set local role anon;
  perform pg_temp.expect_fail('Q2.21', format(v_q, v_main, v_cust, v_ok, 7, ''), 'permission denied%');
  reset role;
  if (select count(*) from public.quotes) <> 2 then raise exception 'FAIL Q2.22: refused quotations left rows (% quotations)', (select count(*) from public.quotes); end if;
end $$;
-- Q3 approving, rejecting and cancelling.
do $$
declare
  v_q1 uuid := pg_temp.fx('q1');
  v_q2 uuid;
begin
  select id into v_q2 from public.quotes where request_id = 'aaaa0000-0000-4000-8000-000000000002';
  set local role authenticated;
  -- Only an approver approves. The person who made it, and billing, cannot.
  perform pg_temp.act_as('9a0e0000-0000-4000-8000-00000000a002');
  perform pg_temp.expect_fail('Q3.1', format($q$select public.approve_quote(%L)$q$, v_q1), 'You are not allowed to approve quotations.');
  perform pg_temp.act_as('9a0e0000-0000-4000-8000-00000000a005');
  perform pg_temp.expect_fail('Q3.2', format($q$select public.reject_quote(%L, 'no')$q$, v_q1), 'You are not allowed to approve quotations.');
  perform pg_temp.act_as('9a0e0000-0000-4000-8000-00000000a004');
  perform pg_temp.expect_fail('Q3.3', format($q$select public.approve_quote(%L)$q$, gen_random_uuid()), 'That quotation no longer exists.');
  perform pg_temp.expect_fail('Q3.4', format($q$select public.reject_quote(%L, '   ')$q$, v_q1), 'Give a reason of 1 to 300 characters.');
  perform public.approve_quote(v_q1);
  reset role;
  if (select status || ':' || (approved_by is not null)::text from public.quotes where id = v_q1) <> 'approved:true' then raise exception 'FAIL Q3.5: not approved'; end if;
  set local role authenticated;
  perform pg_temp.act_as('9a0e0000-0000-4000-8000-00000000a004');
  perform pg_temp.expect_fail('Q3.6', format($q$select public.approve_quote(%L)$q$, v_q1), 'Only a quotation that is waiting for approval can be approved.');
  perform pg_temp.expect_fail('Q3.7', format($q$select public.reject_quote(%L, 'late')$q$, v_q1), 'Only a quotation that is waiting for approval can be rejected.');
  -- Reject the other one.
  perform public.reject_quote(v_q2, '  Too much stock needed  ');
  reset role;
  if (select status || ':' || closing_reason from public.quotes where id = v_q2) <> 'rejected:Too much stock needed' then raise exception 'FAIL Q3.8: not rejected'; end if;
  -- A quotation past its date cannot be approved.
  insert into public.quotes (tenant_id, location_id, number, party_id, request_id, valid_until, status)
  values ((select tenant_id from public.quotes where id = v_q1), pg_temp.fx('main'), 'OLD/1', pg_temp.fx('cust'), gen_random_uuid(), (now() at time zone 'Asia/Kolkata')::date - 1, 'pending');
  set local role authenticated;
  perform pg_temp.act_as('9a0e0000-0000-4000-8000-00000000a004');
  perform pg_temp.expect_fail('Q3.9', format($q$select public.approve_quote(%L)$q$, (select id from public.quotes where number = 'OLD/1')), 'This quotation has expired. Make a new one.');
  reset role;
end $$;
-- Q4 cancelling.
do $$
declare
  v_new uuid;
begin
  set local role authenticated;
  perform pg_temp.act_as('9a0e0000-0000-4000-8000-00000000a002');
  v_new := public.create_quote(gen_random_uuid(), pg_temp.fx('main'), pg_temp.fx('cust'), jsonb_build_array(pg_temp.line('nut', 4)));
  perform pg_temp.act_as('9a0e0000-0000-4000-8000-00000000a003');
  perform pg_temp.expect_fail('Q4.1', format($q$select public.cancel_quote(%L, 'mine')$q$, v_new), 'Only the person who made a quotation, or an approver, can cancel it.');
  perform pg_temp.act_as('9a0e0000-0000-4000-8000-00000000a002');
  perform pg_temp.expect_fail('Q4.2', format($q$select public.cancel_quote(%L, ' ')$q$, v_new), 'Give a reason of 1 to 300 characters.');
  perform public.cancel_quote(v_new, 'Customer changed mind');
  perform pg_temp.expect_fail('Q4.3', format($q$select public.cancel_quote(%L, 'again')$q$, v_new), 'Only a quotation that is not yet billed can be cancelled.');
  perform pg_temp.act_as('9a0e0000-0000-4000-8000-00000000a007');
  perform pg_temp.expect_fail('Q4.4', format($q$select public.cancel_quote(%L, 'x')$q$, v_new), 'You are not allowed to cancel quotations.');
  -- An approver can cancel someone else's quotation, even an approved one.
  perform pg_temp.act_as('9a0e0000-0000-4000-8000-00000000a002');
  v_new := public.create_quote(gen_random_uuid(), pg_temp.fx('main'), pg_temp.fx('cust'), jsonb_build_array(pg_temp.line('nut', 4)));
  perform pg_temp.act_as('9a0e0000-0000-4000-8000-00000000a004');
  perform public.approve_quote(v_new);
  perform public.cancel_quote(v_new, 'Withdrawn');
  reset role;
  if (select status from public.quotes where id = v_new) <> 'cancelled' then raise exception 'FAIL Q4.5: not cancelled'; end if;
end $$;
-- Q5 billing an approved quotation.
do $$
declare
  v_q1 uuid := pg_temp.fx('q1');
  v_pending uuid;
  v_qm uuid;
  v_big uuid;
  v_old uuid;
  v_bill uuid;
  v_bill2 uuid;
  v_fy text := public.financial_year_label((now() at time zone 'Asia/Kolkata')::date, 4);
  v_tenant uuid := (select tenant_id from public.quotes where id = pg_temp.fx('q1'));
  v_rejected uuid := (select id from public.quotes where request_id = 'aaaa0000-0000-4000-8000-000000000002');
  v_cancelled uuid := (select id from public.quotes where status = 'cancelled' limit 1);
  b record;
begin
  set local role authenticated;
  perform pg_temp.act_as('9a0e0000-0000-4000-8000-00000000a002');
  v_pending := public.create_quote(gen_random_uuid(), pg_temp.fx('main'), pg_temp.fx('cust'), jsonb_build_array(pg_temp.line('nut', 1)));
  v_big := public.create_quote(gen_random_uuid(), pg_temp.fx('main'), pg_temp.fx('cust'), jsonb_build_array(pg_temp.line('nut', 200)));
  perform pg_temp.act_as('9a0e0000-0000-4000-8000-00000000a004');
  -- The manager holds the override, so half off is allowed on a quotation. Billing, limited to 5 percent, can still bill it.
  v_qm := public.create_quote(gen_random_uuid(), pg_temp.fx('main'), pg_temp.fx('cust2'), jsonb_build_array(pg_temp.line('bolt', 1, 30)));
  perform public.approve_quote(v_qm);
  perform public.approve_quote(v_big);
  perform set_config('fx.pending', v_pending::text, true);
  perform set_config('fx.qm', v_qm::text, true);
  perform set_config('fx.big', v_big::text, true);
  -- Refusals.
  perform pg_temp.act_as('9a0e0000-0000-4000-8000-00000000a005');
  perform pg_temp.expect_fail('Q5.1', format($q$select public.bill_from_quote(gen_random_uuid(), %L, '[]')$q$, v_pending), 'This quotation has not been approved yet.');
  perform pg_temp.expect_fail('Q5.2', format($q$select public.bill_from_quote(gen_random_uuid(), %L, '[]')$q$, v_rejected), 'This quotation was rejected.');
  perform pg_temp.expect_fail('Q5.3', format($q$select public.bill_from_quote(gen_random_uuid(), %L, '[]')$q$, v_cancelled), 'This quotation was cancelled.');
  perform pg_temp.expect_fail('Q5.4', format($q$select public.bill_from_quote(null, %L, '[]')$q$, v_q1), 'The bill has no request id.');
  perform pg_temp.expect_fail('Q5.5', format($q$select public.bill_from_quote(gen_random_uuid(), %L, '[]')$q$, gen_random_uuid()), 'That quotation no longer exists.');
  -- Making a quotation does not let a person bill it: sales has no bills.create. Another workspace cannot reach it. A
  -- person limited to Market store cannot bill a Main store quotation.
  perform pg_temp.act_as('9a0e0000-0000-4000-8000-00000000a002');
  perform pg_temp.expect_fail('Q5.6', format($q$select public.bill_from_quote(gen_random_uuid(), %L, '[]')$q$, v_qm), 'You are not allowed to create bills.');
  perform pg_temp.act_as('9a0e0000-0000-4000-8000-00000000b001');
  perform pg_temp.expect_fail('Q5.7', format($q$select public.bill_from_quote(gen_random_uuid(), %L, '[]')$q$, v_qm), 'That quotation no longer exists.');
  perform pg_temp.act_as('9a0e0000-0000-4000-8000-00000000a009');
  perform pg_temp.expect_fail('Q5.8', format($q$select public.bill_from_quote(gen_random_uuid(), %L, '[]')$q$, v_qm), 'That quotation no longer exists.');
  -- The catalogue changes after the quotation was made.
  reset role;
  update public.product_variants set selling_price = 100, tax_rate_pct = 5 where id = pg_temp.fx('bolt');
  set local role authenticated;
  perform pg_temp.act_as('9a0e0000-0000-4000-8000-00000000a005');
  -- Quoted: 2 x 60, discount 3, tax 18 percent. The bill keeps all of it.
  v_bill := public.bill_from_quote('bbbb0000-0000-4000-8000-000000000001', v_q1, jsonb_build_array(jsonb_build_object('mode', 'cash', 'amount', 138.06)));
  reset role;
  select * into b from public.bills where id = v_bill;
  if b.grand_total <> 138.06 or b.discount_total <> 3 or b.tax_total <> 21.06 or b.paid_total <> 138.06 or b.balance <> 0 then
    raise exception 'FAIL Q5.9: bill is % / % / % / %', b.grand_total, b.discount_total, b.tax_total, b.balance;
  end if;
  if b.quote_id <> v_q1 or b.party_id <> pg_temp.fx('cust') or b.location_id <> pg_temp.fx('main') then raise exception 'FAIL Q5.10: the bill is not linked to the quotation'; end if;
  if b.number <> 'MS/' || v_fy || '/00001' then raise exception 'FAIL Q5.11: bill number is % (invoices have their own series)', b.number; end if;
  if (select unit_price || ':' || tax_rate_pct from public.bill_items where bill_id = v_bill) <> '60.00:18.00' then raise exception 'FAIL Q5.12: quoted price or tax rate lost'; end if;
  if (select unit_cost from public.bill_items where bill_id = v_bill) <> 40 then raise exception 'FAIL Q5.13: cost not snapshotted for a quoted bill'; end if;
  if (select status from public.quotes where id = v_q1) <> 'billed' or (select billed_at from public.quotes where id = v_q1) is null then raise exception 'FAIL Q5.14: quotation not marked billed'; end if;
  if (select quantity from public.stock_levels where variant_id = pg_temp.fx('bolt') and location_id = pg_temp.fx('main')) <> 8 then raise exception 'FAIL Q5.15: stock not taken'; end if;
  if (select count(*) from public.stock_movements where bill_id = v_bill and reason = 'sale') <> 1 then raise exception 'FAIL Q5.16: sale movement missing'; end if;
  set local role authenticated;
  perform pg_temp.act_as('9a0e0000-0000-4000-8000-00000000a005');
  -- Asking again with the same request id returns the same bill. Another request id for the same quotation is refused.
  if public.bill_from_quote('bbbb0000-0000-4000-8000-000000000001', v_q1, '[]') <> v_bill then raise exception 'FAIL Q5.17: a repeated request made another bill'; end if;
  perform pg_temp.expect_fail('Q5.18', format($q$select public.bill_from_quote(gen_random_uuid(), %L, '[]')$q$, v_q1), 'That quotation has already been billed.');
  -- A discount beyond billing's limit was approved on the quotation, so billing can bill it at the quoted price (60, not the new 100).
  v_bill2 := public.bill_from_quote(gen_random_uuid(), v_qm, jsonb_build_array(jsonb_build_object('mode', 'upi', 'amount', 20, 'reference', 'UTR1')));
  reset role;
  select * into b from public.bills where id = v_bill2;
  if b.grand_total <> 35.4 or b.discount_total <> 30 or b.balance <> 15.4 or b.party_id <> pg_temp.fx('cust2') then
    raise exception 'FAIL Q5.19: discounted quoted bill is % / % / %', b.grand_total, b.discount_total, b.balance;
  end if;
  if (select quantity from public.stock_levels where variant_id = pg_temp.fx('bolt') and location_id = pg_temp.fx('main')) <> 7 then raise exception 'FAIL Q5.20: stock after two quoted bills'; end if;
  -- Not enough stock: the whole thing is refused and the quotation stays approved.
  set local role authenticated;
  perform pg_temp.act_as('9a0e0000-0000-4000-8000-00000000a005');
  perform pg_temp.expect_fail('Q5.21', format($q$select public.bill_from_quote(gen_random_uuid(), %L, '[]')$q$, v_big), 'Not enough stock for: Nut M8 (100 pc here).');
  reset role;
  if (select status from public.quotes where id = v_big) <> 'approved' then raise exception 'FAIL Q5.22: a refused bill changed the quotation'; end if;
  -- An approved quotation past its date cannot be billed.
  insert into public.quotes (tenant_id, location_id, number, party_id, request_id, valid_until, status, subtotal, grand_total, approved_at)
  values (v_tenant, pg_temp.fx('main'), 'OLD/2', pg_temp.fx('cust'), gen_random_uuid(), (now() at time zone 'Asia/Kolkata')::date - 1, 'approved', 5, 5, now())
  returning id into v_old;
  insert into public.quote_items (tenant_id, quote_id, line_no, variant_id, product_name, variant_name, unit_symbol, quantity, unit_price, line_gross, line_total)
  values (v_tenant, v_old, 1, pg_temp.fx('nut'), 'Nut', 'M8', 'pc', 1, 5, 5, 5);
  set local role authenticated;
  perform pg_temp.act_as('9a0e0000-0000-4000-8000-00000000a005');
  perform pg_temp.expect_fail('Q5.23', format($q$select public.bill_from_quote(gen_random_uuid(), %L, '[]')$q$, v_old), 'This quotation has expired. Make a new one.');
  -- A bill made the ordinary way is priced from the catalogue now (100, tax 5), whatever the client sends.
  if (select grand_total from public.bills where id = public.create_bill(gen_random_uuid(), pg_temp.fx('main'), null,
        jsonb_build_array(jsonb_build_object('variant_id', pg_temp.fx('bolt'), 'quantity', 1, 'unit_price', 1, 'tax_rate_pct', 0)),
        jsonb_build_array(jsonb_build_object('mode', 'cash', 'amount', 105)))) <> 105 then
    raise exception 'FAIL Q5.25: create_bill trusted a price or tax rate from the client';
  end if;
  -- The bill shows its quotation.
  if (public.get_bill(v_bill) -> 'quote' ->> 'number') <> (select number from public.quotes where id = v_q1) then raise exception 'FAIL Q5.26: get_bill does not name the quotation'; end if;
  reset role;
end $$;
-- Q6 reading.
do $$
declare
  v_n int;
  j jsonb;
  r record;
  v_q1 uuid := pg_temp.fx('q1');
begin
  set local role authenticated;
  perform pg_temp.act_as('9a0e0000-0000-4000-8000-00000000a001');
  select count(*) into v_n from public.list_quotes();
  if v_n <> 9 then raise exception 'FAIL Q6.1: % quotations listed, expected 9', v_n; end if;
  if (select count(*) from public.list_quotes('', 'billed')) <> 2 or (select count(*) from public.list_quotes('', 'rejected')) <> 1
     or (select count(*) from public.list_quotes('', 'cancelled')) <> 2 or (select count(*) from public.list_quotes('', 'pending')) <> 1
     or (select count(*) from public.list_quotes('', 'approved')) <> 1 or (select count(*) from public.list_quotes('', 'expired')) <> 2 then
    raise exception 'FAIL Q6.2: status filters are wrong (billed %, rejected %, cancelled %, pending %, approved %, expired %)',
      (select count(*) from public.list_quotes('', 'billed')), (select count(*) from public.list_quotes('', 'rejected')),
      (select count(*) from public.list_quotes('', 'cancelled')), (select count(*) from public.list_quotes('', 'pending')),
      (select count(*) from public.list_quotes('', 'approved')), (select count(*) from public.list_quotes('', 'expired'));
  end if;
  if (select count(*) from public.list_quotes('Second')) <> 1 or (select count(*) from public.list_quotes('QMS/')) <> 7 then raise exception 'FAIL Q6.3: search is wrong'; end if;
  if (select count(*) from public.list_quotes('', 'all', (now() at time zone 'Asia/Kolkata')::date + 1)) <> 0 then raise exception 'FAIL Q6.4: a future start date still lists quotations'; end if;
  select * into r from public.list_quotes('', 'all', null, null, 2, 2);
  if r.total_count <> 9 then raise exception 'FAIL Q6.5: total_count is %', r.total_count; end if;
  -- Who can read.
  perform pg_temp.act_as('9a0e0000-0000-4000-8000-00000000a006');
  if (select count(*) from public.list_quotes()) <> 9 then raise exception 'FAIL Q6.6: the auditor cannot read quotations'; end if;
  perform pg_temp.act_as('9a0e0000-0000-4000-8000-00000000a007');
  if (select count(*) from public.list_quotes()) <> 0 or public.get_quote(v_q1) is not null then raise exception 'FAIL Q6.7: a person with no quotation permission reads quotations'; end if;
  perform pg_temp.act_as('9a0e0000-0000-4000-8000-00000000a009');
  if (select count(*) from public.list_quotes()) <> 0 or public.get_quote(v_q1) is not null then raise exception 'FAIL Q6.8: a Market-only person reads Main store quotations'; end if;
  perform pg_temp.act_as('9a0e0000-0000-4000-8000-00000000b001');
  if (select count(*) from public.list_quotes()) <> 0 or public.get_quote(v_q1) is not null then raise exception 'FAIL Q6.9: another workspace reads these quotations'; end if;
  -- One quotation, in full.
  perform pg_temp.act_as('9a0e0000-0000-4000-8000-00000000a002');
  j := public.get_quote(v_q1);
  if j ->> 'status' <> 'billed' or j ->> 'createdBy' <> 'Sales A' or j ->> 'approvedBy' <> 'Manager A' or (j ->> 'madeByYou')::boolean is not true
     or (j -> 'party' ->> 'name') <> 'Regular customer' or jsonb_array_length(j -> 'items') <> 1 or (j -> 'bill' ->> 'number') not like 'MS/%/00001'
     or (j ->> 'grandTotal')::numeric <> 138.06 or (j ->> 'note') <> 'Delivery on Friday' or (j -> 'location' ->> 'name') <> 'Main store' then
    raise exception 'FAIL Q6.10: get_quote returned %', j;
  end if;
  perform pg_temp.act_as('9a0e0000-0000-4000-8000-00000000a003');
  if (public.get_quote(v_q1) ->> 'madeByYou')::boolean is not false then raise exception 'FAIL Q6.11: madeByYou is wrong for another person'; end if;
  -- Waiting counts for the dashboard: one pending (Nut x 1 = 5.00) and one approved (Nut x 200 = 1000.00). Expired are left out.
  select * into r from public.quotes_summary();
  if r.pending_count <> 1 or r.pending_value <> 5 or r.approved_count <> 1 or r.approved_value <> 1000 then
    raise exception 'FAIL Q6.12: summary is % / % / % / %', r.pending_count, r.pending_value, r.approved_count, r.approved_value;
  end if;
  reset role;
end $$;
-- Q7 the item lookup serves quotations too, and who may not write directly.
do $$
begin
  set local role authenticated;
  perform pg_temp.act_as('9a0e0000-0000-4000-8000-00000000a002');
  if (select count(*) from public.search_sellable_items(pg_temp.fx('main'), '')) <> 2 then raise exception 'FAIL Q7.1: sales cannot look items up'; end if;
  perform pg_temp.act_as('9a0e0000-0000-4000-8000-00000000a008');
  if (select count(*) from public.search_sellable_items(pg_temp.fx('main'), 'nut')) <> 1 then raise exception 'FAIL Q7.2: a person who may quote cannot look items up'; end if;
  perform pg_temp.act_as('9a0e0000-0000-4000-8000-00000000a006');
  perform pg_temp.expect_fail('Q7.3', format($q$select * from public.search_sellable_items(%L, '')$q$, pg_temp.fx('main')), 'You are not allowed to create bills.');
  perform pg_temp.act_as('9a0e0000-0000-4000-8000-00000000a001');
  perform pg_temp.expect_fail('Q7.4', $q$insert into public.quotes (location_id, number, party_id, request_id, valid_until) values (gen_random_uuid(), 'X', gen_random_uuid(), gen_random_uuid(), now())$q$, 'permission denied%');
  perform pg_temp.expect_fail('Q7.5', 'update public.quotes set grand_total = 0', 'permission denied%');
  perform pg_temp.expect_fail('Q7.6', 'delete from public.quote_items', 'permission denied%');
  reset role;
  set local role anon;
  perform pg_temp.expect_fail('Q7.7', 'select * from public.list_quotes()', 'permission denied%');
  perform pg_temp.expect_fail('Q7.8', 'select * from public.quotes_summary()', 'permission denied%');
  perform pg_temp.expect_fail('Q7.9', format($q$select public.get_quote(%L)$q$, gen_random_uuid()), 'permission denied%');
  perform pg_temp.expect_fail('Q7.10', format($q$select public.approve_quote(%L)$q$, gen_random_uuid()), 'permission denied%');
  perform pg_temp.expect_fail('Q7.11', format($q$select public.bill_from_quote(gen_random_uuid(), %L)$q$, gen_random_uuid()), 'permission denied%');
  reset role;
end $$;
rollback;
