-- =============================================================================
-- Billing checks (migration 20270104000000_bills.sql): create_bill, void_bill, list_bills, get_bill, numbering,
-- discount limits, stock, credit, and who may read or write.
-- Run after every migration, with psql -v ON_ERROR_STOP=1. One transaction, ends with ROLLBACK.
-- Failure convention: 'FAIL <id>: <reason>'.
--
-- Fixtures, tenant bill-a (standard plan):
--   owner-a (Admin), counter-a (Billing, limit 5 percent), manager-a (Store Manager, limit 20), audit-a (Auditor:
--   bills.view only), sales-a (Sales: no bills.create), cashier-a (custom: bills.create, no discounts.apply),
--   scoped-a (custom: bills.create + discounts.apply, only Market store).
--   Locations: Main store (oldest) and Market store. Both would take the prefix MS.
--   Catalog: Bolt 8 mm (sells 60, costs 40, tax 18), Nut M8 (sells 5, costs 2), Cement 50 kg (on sale 300, list 350).
--   Stock: Bolt 10 Main + 4 Market, Nut 100 Main, Cement 20 Main.
-- Tenant bill-b has owner-b.
-- =============================================================================
begin;
create function pg_temp.act_as(p_user text) returns void language plpgsql as $$
begin
  perform set_config('request.jwt.claims',
    case when p_user is null then '{}' else json_build_object('sub', p_user)::text end, true);
end $$;
create function pg_temp.fx(p_name text) returns uuid language sql as $$ select current_setting('fx.' || p_name)::uuid $$;
-- Runs a statement and requires it to fail with a message matching p_like.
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
-- Fixtures, as the database owner.
do $$
declare
  v_a uuid;
  v_b uuid;
  v_cashier uuid;
  v_scoped uuid;
begin
  insert into public.tenants (slug, name) values ('bill-a', 'Bill A') returning id into v_a;
  update public.tenant_subscriptions set plan_code = 'standard' where tenant_id = v_a;
  insert into public.tenants (slug, name) values ('bill-b', 'Bill B') returning id into v_b;
  insert into auth.users (id, email) values
    ('b1110000-0000-4000-8000-00000000a001', 'owner-a@example.invalid'),
    ('b1110000-0000-4000-8000-00000000a002', 'counter-a@example.invalid'),
    ('b1110000-0000-4000-8000-00000000a003', 'manager-a@example.invalid'),
    ('b1110000-0000-4000-8000-00000000a004', 'audit-a@example.invalid'),
    ('b1110000-0000-4000-8000-00000000a005', 'sales-a@example.invalid'),
    ('b1110000-0000-4000-8000-00000000a006', 'cashier-a@example.invalid'),
    ('b1110000-0000-4000-8000-00000000a007', 'scoped-a@example.invalid'),
    ('b1110000-0000-4000-8000-00000000b001', 'owner-b@example.invalid');
  insert into public.roles (tenant_id, name, description) values (v_a, 'Cashier', 'Test: bills, no discounts.') returning id into v_cashier;
  insert into public.role_permissions (tenant_id, role_id, permission_code) values (v_a, v_cashier, 'bills.create');
  insert into public.roles (tenant_id, name, description) values (v_a, 'Scoped cashier', 'Test: bills and discounts.') returning id into v_scoped;
  insert into public.role_permissions (tenant_id, role_id, permission_code) values
    (v_a, v_scoped, 'bills.create'), (v_a, v_scoped, 'discounts.apply');
  update public.roles set max_discount_pct = 10 where id = v_scoped;
  insert into public.users (id, tenant_id, email, full_name, role_id)
  select x.id::uuid, x.tenant, x.email, x.full_name, r.id
    from (values
      ('b1110000-0000-4000-8000-00000000a001', v_a, 'owner-a@example.invalid', 'Owner A', 'Admin'),
      ('b1110000-0000-4000-8000-00000000a002', v_a, 'counter-a@example.invalid', 'Counter A', 'Billing'),
      ('b1110000-0000-4000-8000-00000000a003', v_a, 'manager-a@example.invalid', 'Manager A', 'Store Manager'),
      ('b1110000-0000-4000-8000-00000000a004', v_a, 'audit-a@example.invalid', 'Audit A', 'Auditor'),
      ('b1110000-0000-4000-8000-00000000a005', v_a, 'sales-a@example.invalid', 'Sales A', 'Sales'),
      ('b1110000-0000-4000-8000-00000000a006', v_a, 'cashier-a@example.invalid', 'Cashier A', 'Cashier'),
      ('b1110000-0000-4000-8000-00000000a007', v_a, 'scoped-a@example.invalid', 'Scoped A', 'Scoped cashier'),
      ('b1110000-0000-4000-8000-00000000b001', v_b, 'owner-b@example.invalid', 'Owner B', 'Admin')
    ) as x (id, tenant, email, full_name, role_name)
    join public.roles as r on r.tenant_id = x.tenant and r.name = x.role_name;
end $$;
-- Catalog, stock and contacts, written as the app writes them.
do $$
declare
  v_pc uuid;
  v_bag uuid;
  v_main uuid;
  v_market uuid;
  v_bolt uuid;
  v_nut uuid;
  v_cement uuid;
begin
  set local role authenticated;
  perform pg_temp.act_as('b1110000-0000-4000-8000-00000000a001');
  select u.id into v_pc from public.product_units as u where u.symbol = 'pc';
  insert into public.product_units (name, symbol) values ('Bag', 'bag') returning id into v_bag;
  select l.id into v_main from public.locations as l order by l.created_at limit 1;
  -- Explicit created_at: now() is fixed in a transaction, and opening stock goes to the oldest location.
  insert into public.locations (name, kind, created_at) values ('Market store', 'store', now() + interval '1 minute')
  returning id into v_market;
  v_bolt := public.save_variant(null, 'Bolt', null, 'BT-1', '8 mm', v_pc, 10, 40, 50, 60, false, 0);
  perform public.set_stock(v_bolt, v_market, 4, null, 'Count');
  v_nut := public.save_variant(null, 'Nut', null, 'NT-1', 'M8', v_pc, 100, 2, 4, 5, false, 0);
  v_cement := public.save_variant(null, 'Cement', null, 'CM-1', '50 kg', v_bag, 20, 250, 340, 350, true, 300);
  perform public.set_user_locations('b1110000-0000-4000-8000-00000000a007', false, array[v_market]);
  perform set_config('fx.main', v_main::text, true);
  perform set_config('fx.market', v_market::text, true);
  perform set_config('fx.bolt', v_bolt::text, true);
  perform set_config('fx.nut', v_nut::text, true);
  perform set_config('fx.cement', v_cement::text, true);
  perform set_config('fx.walkin', public.save_party(null, 'Regular customer', '99999 00000', null, null, null, 'Pune', null, true, false, false)::text, true);
  perform set_config('fx.contractor', public.save_party(null, 'Only a contractor', null, null, null, null, null, null, false, true, false)::text, true);
  perform set_config('fx.retired', public.save_party(null, 'Retired customer', null, null, null, null, null, null, true, false, false, false)::text, true);
  reset role;
  update public.product_variants set tax_rate_pct = 18 where id = v_bolt;
end $$;
-- B0 helpers and seeds.
do $$
begin
  if public.financial_year_label('2027-03-31', 4) <> '2026-27' or public.financial_year_label('2027-04-01', 4) <> '2027-28'
     or public.financial_year_label('2027-12-31', 4) <> '2027-28' or public.financial_year_label('2027-06-01', 1) <> '2027'
     or public.financial_year_label('2099-05-01', 4) <> '2099-00' then
    raise exception 'FAIL B0.1: financial year labels are wrong';
  end if;
  if (select array_agg(r.name || ':' || r.max_discount_pct order by r.name) from public.roles as r
       where r.tenant_id = (select id from public.tenants where slug = 'bill-b'))
     is distinct from array['Accountant:0.00', 'Admin:0.00', 'Auditor:0.00', 'Billing:5.00', 'Sales:5.00', 'Store Manager:20.00', 'Warehouse:0.00'] then
    raise exception 'FAIL B0.2: default discount limits are %', (select array_agg(r.name || ':' || r.max_discount_pct order by r.name) from public.roles as r where r.tenant_id = (select id from public.tenants where slug = 'bill-b'));
  end if;
  if (select array_agg(r.name order by r.name) from public.roles as r
        join public.role_permissions as rp on rp.role_id = r.id and rp.permission_code = 'bills.view'
       where r.tenant_id = (select id from public.tenants where slug = 'bill-b'))
     is distinct from array['Accountant', 'Admin', 'Auditor', 'Billing', 'Store Manager'] then
    raise exception 'FAIL B0.3: bills.view holders are %', (select array_agg(r.name order by r.name) from public.roles as r join public.role_permissions as rp on rp.role_id = r.id and rp.permission_code = 'bills.view' where r.tenant_id = (select id from public.tenants where slug = 'bill-b'));
  end if;
end $$;
-- B1 a normal bill: prices from the database, tax on top, stock taken, movements linked.
do $$
declare
  v_bill uuid;
  v_fy text := public.financial_year_label((now() at time zone 'Asia/Kolkata')::date, 4);
  b record;
  v_n int;
begin
  set local role authenticated;
  perform pg_temp.act_as('b1110000-0000-4000-8000-00000000a002');
  -- A client-supplied price is ignored: the bill is priced from the variant.
  v_bill := public.create_bill('11111111-0000-4000-8000-000000000001', pg_temp.fx('main'), null,
    jsonb_build_array(
      jsonb_build_object('variant_id', pg_temp.fx('bolt'), 'quantity', 2, 'unit_price', 1),
      jsonb_build_object('variant_id', pg_temp.fx('nut'), 'quantity', 10),
      jsonb_build_object('variant_id', pg_temp.fx('cement'), 'quantity', 1)),
    jsonb_build_array(jsonb_build_object('mode', 'cash', 'amount', 100), jsonb_build_object('mode', 'upi', 'amount', 391.6, 'reference', ' UTR123 ')));
  select * into b from public.bills where id = v_bill;
  -- Bolt 2 x 60 = 120 + 18 percent = 21.60. Nut 10 x 5 = 50. Cement 1 x 300 (on sale) = 300. Total 491.60.
  if b.number <> 'MS/' || v_fy || '/00001' then raise exception 'FAIL B1.1: number is %', b.number; end if;
  if b.subtotal <> 470 or b.discount_total <> 0 or b.tax_total <> 21.6 or b.grand_total <> 491.6 or b.paid_total <> 491.6 or b.balance <> 0 then
    raise exception 'FAIL B1.2: totals are % / % / % / % / % / %', b.subtotal, b.discount_total, b.tax_total, b.grand_total, b.paid_total, b.balance;
  end if;
  reset role;
  if (select count(*) from public.bill_items where bill_id = v_bill) <> 3 then raise exception 'FAIL B1.3: wrong item count'; end if;
  if (select unit_price from public.bill_items where bill_id = v_bill and variant_name = '8 mm') <> 60 then raise exception 'FAIL B1.4: the client price was used'; end if;
  if (select unit_price from public.bill_items where bill_id = v_bill and product_name = 'Cement') <> 300 then raise exception 'FAIL B1.5: the sale price was not used'; end if;
  if (select unit_cost from public.bill_items where bill_id = v_bill and variant_name = '8 mm') <> 40 then raise exception 'FAIL B1.6: cost was not snapshotted'; end if;
  if (select string_agg(line_no::text || product_name, ',' order by line_no) from public.bill_items where bill_id = v_bill) <> '1Bolt,2Nut,3Cement' then
    raise exception 'FAIL B1.7: line order is not the order entered';
  end if;
  if (select quantity from public.stock_levels where variant_id = pg_temp.fx('bolt') and location_id = pg_temp.fx('main')) <> 8
     or (select quantity from public.stock_levels where variant_id = pg_temp.fx('nut') and location_id = pg_temp.fx('main')) <> 90
     or (select quantity from public.stock_levels where variant_id = pg_temp.fx('bolt') and location_id = pg_temp.fx('market')) <> 4 then
    raise exception 'FAIL B1.8: stock after the bill is wrong';
  end if;
  if (select stock from public.product_variants where id = pg_temp.fx('bolt')) <> 12 then raise exception 'FAIL B1.9: variant total did not follow'; end if;
  select count(*) into v_n from public.stock_movements where bill_id = v_bill and reason = 'sale' and note = b.number and change < 0;
  if v_n <> 3 then raise exception 'FAIL B1.10: % sale movements linked to the bill', v_n; end if;
  if (select reference from public.bill_payments where bill_id = v_bill and mode = 'upi') <> 'UTR123' then raise exception 'FAIL B1.11: reference not trimmed'; end if;
end $$;

-- B2 asking again with the same request id returns the same bill and changes nothing.
do $$
declare
  v_again uuid;
  v_first uuid;
begin
  select id into v_first from public.bills where request_id = '11111111-0000-4000-8000-000000000001';
  set local role authenticated;
  perform pg_temp.act_as('b1110000-0000-4000-8000-00000000a002');
  v_again := public.create_bill('11111111-0000-4000-8000-000000000001', pg_temp.fx('main'), null,
    jsonb_build_array(jsonb_build_object('variant_id', pg_temp.fx('bolt'), 'quantity', 5)), '[]'::jsonb);
  reset role;
  if v_again <> v_first then raise exception 'FAIL B2.1: a repeated request made a new bill'; end if;
  if (select count(*) from public.bills) <> 1 then raise exception 'FAIL B2.2: a repeated request left % bills', (select count(*) from public.bills); end if;
  if (select quantity from public.stock_levels where variant_id = pg_temp.fx('bolt') and location_id = pg_temp.fx('main')) <> 8 then
    raise exception 'FAIL B2.3: a repeated request took stock again';
  end if;
end $$;
-- B3 a refused bill leaves no number used and no stock moved. Numbers run on without a gap.
do $$
declare
  v_bill uuid;
  v_fy text := public.financial_year_label((now() at time zone 'Asia/Kolkata')::date, 4);
begin
  set local role authenticated;
  perform pg_temp.act_as('b1110000-0000-4000-8000-00000000a002');
  perform pg_temp.expect_fail('B3.1', format($q$select public.create_bill(gen_random_uuid(), %L, null, %L::jsonb, '[]')$q$,
    pg_temp.fx('main'), jsonb_build_array(jsonb_build_object('variant_id', pg_temp.fx('bolt'), 'quantity', 9), jsonb_build_object('variant_id', pg_temp.fx('nut'), 'quantity', 1))),
    'Not enough stock for: Bolt 8 mm (8 pc here).');
  perform pg_temp.expect_fail('B3.2', format($q$select public.create_bill(gen_random_uuid(), %L, %L, %L::jsonb, '[]')$q$,
    pg_temp.fx('main'), pg_temp.fx('walkin'), jsonb_build_array(jsonb_build_object('variant_id', pg_temp.fx('bolt'), 'quantity', 9), jsonb_build_object('variant_id', pg_temp.fx('nut'), 'quantity', 200))),
    'Not enough stock for: Bolt 8 mm (8 pc here), Nut M8 (90 pc here).');
  v_bill := public.create_bill('11111111-0000-4000-8000-000000000002', pg_temp.fx('main'), pg_temp.fx('walkin'),
    jsonb_build_array(jsonb_build_object('variant_id', pg_temp.fx('nut'), 'quantity', 4)), '[]'::jsonb);
  reset role;
  if (select number from public.bills where id = v_bill) <> 'MS/' || v_fy || '/00002' then
    raise exception 'FAIL B3.3: number after refused bills is %', (select number from public.bills where id = v_bill);
  end if;
  if (select quantity from public.stock_levels where variant_id = pg_temp.fx('nut') and location_id = pg_temp.fx('main')) <> 86 then
    raise exception 'FAIL B3.4: stock after a refused and a good bill is wrong';
  end if;
  if (select balance from public.bills where id = v_bill) <> 20 or (select paid_total from public.bills where id = v_bill) <> 0 then
    raise exception 'FAIL B3.5: credit bill totals are wrong';
  end if;
  set local role authenticated;
  perform pg_temp.act_as('b1110000-0000-4000-8000-00000000a002');
  v_bill := public.create_bill('11111111-0000-4000-8000-000000000003', pg_temp.fx('main'), null,
    jsonb_build_array(jsonb_build_object('variant_id', pg_temp.fx('nut'), 'quantity', 1)), jsonb_build_array(jsonb_build_object('mode', 'cash', 'amount', 5)));
  reset role;
  if (select number from public.bills where id = v_bill) <> 'MS/' || v_fy || '/00003' then raise exception 'FAIL B3.6: third number is wrong'; end if;
end $$;
-- B4 a second location: own series, prefix made unique, and only its own stock.
do $$
declare
  v_bill uuid;
  v_fy text := public.financial_year_label((now() at time zone 'Asia/Kolkata')::date, 4);
begin
  set local role authenticated;
  perform pg_temp.act_as('b1110000-0000-4000-8000-00000000a001');
  v_bill := public.create_bill('11111111-0000-4000-8000-000000000004', pg_temp.fx('market'), null,
    jsonb_build_array(jsonb_build_object('variant_id', pg_temp.fx('bolt'), 'quantity', 4)), jsonb_build_array(jsonb_build_object('mode', 'cash', 'amount', 283.2)));
  if (select number from public.bills where id = v_bill) <> 'MS1/' || v_fy || '/00001' then
    raise exception 'FAIL B4.1: Market store number is %', (select number from public.bills where id = v_bill);
  end if;
  perform pg_temp.expect_fail('B4.2', format($q$select public.create_bill(gen_random_uuid(), %L, null, %L::jsonb, '[]')$q$,
    pg_temp.fx('market'), jsonb_build_array(jsonb_build_object('variant_id', pg_temp.fx('nut'), 'quantity', 1))), 'Not enough stock for: Nut M8 (0 pc here).');
  reset role;
  if (select quantity from public.stock_levels where variant_id = pg_temp.fx('bolt') and location_id = pg_temp.fx('main')) <> 8 then
    raise exception 'FAIL B4.3: a sale at Market store took stock from Main store';
  end if;
end $$;
-- B5 bad lines and payments.
do $$
declare
  v_main uuid := pg_temp.fx('main');
begin
  set local role authenticated;
  perform pg_temp.act_as('b1110000-0000-4000-8000-00000000a001');
  perform pg_temp.expect_fail('B5.1', format($q$select public.create_bill(gen_random_uuid(), %L, null, '[]', '[]')$q$, v_main), 'A bill needs 1 to 100 items.');
  perform pg_temp.expect_fail('B5.2', format($q$select public.create_bill(gen_random_uuid(), %L, null, '{}', '[]')$q$, v_main), 'A bill needs 1 to 100 items.');
  perform pg_temp.expect_fail('B5.3', format($q$select public.create_bill(gen_random_uuid(), %L, null, %L::jsonb, '[]')$q$, v_main,
    jsonb_build_array(jsonb_build_object('variant_id', pg_temp.fx('nut'), 'quantity', 1), jsonb_build_object('variant_id', pg_temp.fx('nut'), 'quantity', 2))),
    'Each item can be on the bill once. Change its quantity instead.');
  perform pg_temp.expect_fail('B5.4', format($q$select public.create_bill(gen_random_uuid(), %L, null, '[{"variant_id": "nope", "quantity": 1}]', '[]')$q$, v_main), 'An item on the bill is not valid.');
  perform pg_temp.expect_fail('B5.5', format($q$select public.create_bill(gen_random_uuid(), %L, null, %L::jsonb, '[]')$q$, v_main,
    jsonb_build_array(jsonb_build_object('variant_id', pg_temp.fx('nut'), 'quantity', 0))), 'Quantities must be above zero, with up to 3 decimals.');
  perform pg_temp.expect_fail('B5.6', format($q$select public.create_bill(gen_random_uuid(), %L, null, %L::jsonb, '[]')$q$, v_main,
    jsonb_build_array(jsonb_build_object('variant_id', pg_temp.fx('nut'), 'quantity', 1.2345))), 'Quantities must be above zero, with up to 3 decimals.');
  perform pg_temp.expect_fail('B5.7', format($q$select public.create_bill(gen_random_uuid(), %L, null, %L::jsonb, '[]')$q$, v_main,
    jsonb_build_array(jsonb_build_object('variant_id', gen_random_uuid(), 'quantity', 1))), 'An item on the bill is no longer available.');
  perform pg_temp.expect_fail('B5.8', format($q$select public.create_bill(null, %L, null, %L::jsonb, '[]')$q$, v_main,
    jsonb_build_array(jsonb_build_object('variant_id', pg_temp.fx('nut'), 'quantity', 1))), 'The bill has no request id.');
  perform pg_temp.expect_fail('B5.9', format($q$select public.create_bill(gen_random_uuid(), %L, null, %L::jsonb, %L::jsonb)$q$, v_main,
    jsonb_build_array(jsonb_build_object('variant_id', pg_temp.fx('nut'), 'quantity', 1)), jsonb_build_array(jsonb_build_object('mode', 'cheque', 'amount', 5))), 'A payment is not valid.');
  perform pg_temp.expect_fail('B5.10', format($q$select public.create_bill(gen_random_uuid(), %L, null, %L::jsonb, %L::jsonb)$q$, v_main,
    jsonb_build_array(jsonb_build_object('variant_id', pg_temp.fx('nut'), 'quantity', 1)), jsonb_build_array(jsonb_build_object('mode', 'cash', 'amount', -5))), 'A payment is not valid.');
  perform pg_temp.expect_fail('B5.11', format($q$select public.create_bill(gen_random_uuid(), %L, null, %L::jsonb, %L::jsonb)$q$, v_main,
    jsonb_build_array(jsonb_build_object('variant_id', pg_temp.fx('nut'), 'quantity', 1)), jsonb_build_array(jsonb_build_object('mode', 'cash', 'amount', 6))), 'The payments are more than the bill total.');
  perform pg_temp.expect_fail('B5.12', format($q$select public.create_bill(gen_random_uuid(), %L, null, %L::jsonb, %L::jsonb)$q$, v_main,
    jsonb_build_array(jsonb_build_object('variant_id', pg_temp.fx('nut'), 'quantity', 2)), jsonb_build_array(jsonb_build_object('mode', 'cash', 'amount', 5))),
    'Choose a customer to sell on credit, or take the full payment.');
  perform pg_temp.expect_fail('B5.13', format($q$select public.create_bill(gen_random_uuid(), %L, %L, %L::jsonb, '[]')$q$, v_main, pg_temp.fx('contractor'),
    jsonb_build_array(jsonb_build_object('variant_id', pg_temp.fx('nut'), 'quantity', 1))), 'Choose an active customer.');
  perform pg_temp.expect_fail('B5.14', format($q$select public.create_bill(gen_random_uuid(), %L, %L, %L::jsonb, '[]')$q$, v_main, pg_temp.fx('retired'),
    jsonb_build_array(jsonb_build_object('variant_id', pg_temp.fx('nut'), 'quantity', 1))), 'Choose an active customer.');
  perform pg_temp.expect_fail('B5.15', format($q$select public.create_bill(gen_random_uuid(), %L, %L, %L::jsonb, '[]')$q$, v_main, gen_random_uuid(),
    jsonb_build_array(jsonb_build_object('variant_id', pg_temp.fx('nut'), 'quantity', 1))), 'Choose an active customer.');
  reset role;
  update public.product_variants set selling_price = 0 where id = pg_temp.fx('nut');
  set local role authenticated;
  perform pg_temp.act_as('b1110000-0000-4000-8000-00000000a001');
  perform pg_temp.expect_fail('B5.16', format($q$select public.create_bill(gen_random_uuid(), %L, null, %L::jsonb, '[]')$q$, v_main,
    jsonb_build_array(jsonb_build_object('variant_id', pg_temp.fx('nut'), 'quantity', 1))), 'Nut M8 has no selling price.%');
  reset role;
  update public.product_variants set selling_price = 5 where id = pg_temp.fx('nut');
  update public.locations set is_active = false where id = pg_temp.fx('market');
  set local role authenticated;
  perform pg_temp.act_as('b1110000-0000-4000-8000-00000000a001');
  perform pg_temp.expect_fail('B5.17', format($q$select public.create_bill(gen_random_uuid(), %L, null, %L::jsonb, '[]')$q$, pg_temp.fx('market'),
    jsonb_build_array(jsonb_build_object('variant_id', pg_temp.fx('bolt'), 'quantity', 1))), 'Choose an active store or warehouse.');
  reset role;
  update public.locations set is_active = true where id = pg_temp.fx('market');
  if (select count(*) from public.bills) <> 4 then raise exception 'FAIL B5.18: refused bills left rows behind (% bills)', (select count(*) from public.bills); end if;
end $$;
-- B6 discounts: limit per role, the apply permission, and the override.
do $$
declare
  v_main uuid := pg_temp.fx('main');
  v_bill uuid;
  v_line text := '[{"variant_id": "%s", "quantity": 1, "discount": %s}]';
  v_sales uuid := (select r.id from public.roles as r where r.name = 'Sales' and r.tenant_id = (select tenant_id from public.users where id = 'b1110000-0000-4000-8000-00000000a001'));
  v_admin uuid := (select r.id from public.roles as r where r.is_system and r.tenant_id = (select tenant_id from public.users where id = 'b1110000-0000-4000-8000-00000000a001'));
  v_billing uuid := (select r.id from public.roles as r where r.name = 'Billing' and r.tenant_id = (select tenant_id from public.users where id = 'b1110000-0000-4000-8000-00000000a001'));
begin
  set local role authenticated;
  perform pg_temp.act_as('b1110000-0000-4000-8000-00000000a002');
  v_bill := public.create_bill(gen_random_uuid(), v_main, null, format(v_line, pg_temp.fx('bolt'), 3)::jsonb, jsonb_build_array(jsonb_build_object('mode', 'cash', 'amount', 67.26)));
  if (select grand_total from public.bills where id = v_bill) <> 67.26 or (select discount_total from public.bills where id = v_bill) <> 3 then
    raise exception 'FAIL B6.1: discounted bill totals are wrong';
  end if;
  perform pg_temp.expect_fail('B6.2', format($q$select public.create_bill(gen_random_uuid(), %L, null, %L::jsonb, '[]')$q$, v_main, format(v_line, pg_temp.fx('bolt'), 3.01)::jsonb),
    'The discount on Bolt is above your limit of 5.00 percent.');
  perform pg_temp.expect_fail('B6.3', format($q$select public.create_bill(gen_random_uuid(), %L, null, %L::jsonb, '[]')$q$, v_main, format(v_line, pg_temp.fx('bolt'), 61)::jsonb),
    'The discount on Bolt cannot be more than the item total.');
  perform pg_temp.expect_fail('B6.4', format($q$select public.create_bill(gen_random_uuid(), %L, null, %L::jsonb, '[]')$q$, v_main, format(v_line, pg_temp.fx('bolt'), -1)::jsonb),
    'The discount on Bolt cannot be more than the item total.');
  perform pg_temp.act_as('b1110000-0000-4000-8000-00000000a003');
  perform public.create_bill(gen_random_uuid(), v_main, null, format(v_line, pg_temp.fx('bolt'), 12)::jsonb, jsonb_build_array(jsonb_build_object('mode', 'cash', 'amount', 56.64)));
  -- The seeded Store Manager role also holds discounts.override, so its limit does not bind: half off is allowed.
  v_bill := public.create_bill(gen_random_uuid(), v_main, null, format(v_line, pg_temp.fx('bolt'), 30)::jsonb, jsonb_build_array(jsonb_build_object('mode', 'cash', 'amount', 35.4)));
  if (select grand_total from public.bills where id = v_bill) <> 35.4 then raise exception 'FAIL B6.5: override bill total is wrong'; end if;
  perform pg_temp.act_as('b1110000-0000-4000-8000-00000000a001');
  v_bill := public.create_bill(gen_random_uuid(), v_main, null, format(v_line, pg_temp.fx('nut'), 5)::jsonb, '[]'::jsonb);
  if (select grand_total from public.bills where id = v_bill) <> 0 then raise exception 'FAIL B6.6: a fully discounted bill is not zero'; end if;
  perform pg_temp.act_as('b1110000-0000-4000-8000-00000000a006');
  perform public.create_bill(gen_random_uuid(), v_main, null, format(v_line, pg_temp.fx('nut'), 0)::jsonb, jsonb_build_array(jsonb_build_object('mode', 'cash', 'amount', 5)));
  perform pg_temp.expect_fail('B6.7', format($q$select public.create_bill(gen_random_uuid(), %L, null, %L::jsonb, '[]')$q$, v_main, format(v_line, pg_temp.fx('nut'), 0.5)::jsonb),
    'You are not allowed to give discounts.');
  perform pg_temp.act_as('b1110000-0000-4000-8000-00000000a001');
  perform public.set_role_max_discount(v_sales, 7.5);
  reset role;
  if (select max_discount_pct from public.roles where id = v_sales) <> 7.5 then raise exception 'FAIL B6.8: the discount limit was not set'; end if;
  set local role authenticated;
  perform pg_temp.act_as('b1110000-0000-4000-8000-00000000a001');
  perform pg_temp.expect_fail('B6.9', format($q$select public.set_role_max_discount(%L, 101)$q$, v_sales), 'A discount limit is between 0 and 100 percent.');
  perform pg_temp.expect_fail('B6.10', format($q$select public.set_role_max_discount(%L, 10)$q$, v_admin), 'That role cannot be changed.');
  perform pg_temp.act_as('b1110000-0000-4000-8000-00000000a002');
  perform pg_temp.expect_fail('B6.11', format($q$select public.set_role_max_discount(%L, 50)$q$, v_billing), 'You are not allowed to change roles.');
  reset role;
end $$;
-- B7 who may make a bill, and where.
do $$
begin
  set local role authenticated;
  perform pg_temp.act_as('b1110000-0000-4000-8000-00000000a004');
  perform pg_temp.expect_fail('B7.1', format($q$select public.create_bill(gen_random_uuid(), %L, null, %L::jsonb, '[]')$q$, pg_temp.fx('main'),
    jsonb_build_array(jsonb_build_object('variant_id', pg_temp.fx('nut'), 'quantity', 1))), 'You are not allowed to create bills.');
  perform pg_temp.act_as('b1110000-0000-4000-8000-00000000a005');
  perform pg_temp.expect_fail('B7.2', format($q$select public.create_bill(gen_random_uuid(), %L, null, %L::jsonb, '[]')$q$, pg_temp.fx('main'),
    jsonb_build_array(jsonb_build_object('variant_id', pg_temp.fx('nut'), 'quantity', 1))), 'You are not allowed to create bills.');
  perform pg_temp.act_as('b1110000-0000-4000-8000-00000000a007');
  perform pg_temp.expect_fail('B7.3', format($q$select public.create_bill(gen_random_uuid(), %L, null, %L::jsonb, '[]')$q$, pg_temp.fx('main'),
    jsonb_build_array(jsonb_build_object('variant_id', pg_temp.fx('nut'), 'quantity', 1))), 'You do not have access to that location.');
  perform pg_temp.act_as('b1110000-0000-4000-8000-00000000b001');
  perform pg_temp.expect_fail('B7.4', format($q$select public.create_bill(gen_random_uuid(), %L, null, %L::jsonb, '[]')$q$, pg_temp.fx('main'),
    jsonb_build_array(jsonb_build_object('variant_id', pg_temp.fx('nut'), 'quantity', 1))), 'Choose an active store or warehouse.');
  reset role;
  set local role anon;
  perform pg_temp.expect_fail('B7.5', format($q$select public.create_bill(gen_random_uuid(), %L, null, '[]', '[]')$q$, pg_temp.fx('main')), 'permission denied%');
  perform pg_temp.expect_fail('B7.6', $q$select public.void_bill(gen_random_uuid(), 'x')$q$, 'permission denied%');
  perform pg_temp.expect_fail('B7.7', $q$select * from public.list_bills()$q$, 'permission denied%');
  perform pg_temp.expect_fail('B7.8', $q$select public.get_bill(gen_random_uuid())$q$, 'permission denied%');
  reset role;
end $$;
-- B8 voiding.
do $$
declare
  v_bill uuid;
  v_nut_before numeric;
begin
  select id into v_bill from public.bills where request_id = '11111111-0000-4000-8000-000000000001';
  select quantity into v_nut_before from public.stock_levels where variant_id = pg_temp.fx('nut') and location_id = pg_temp.fx('main');
  set local role authenticated;
  perform pg_temp.act_as('b1110000-0000-4000-8000-00000000a002');
  perform pg_temp.expect_fail('B8.1', format($q$select public.void_bill(%L, 'mistake')$q$, v_bill), 'You are not allowed to void bills.');
  perform pg_temp.act_as('b1110000-0000-4000-8000-00000000a003');
  perform pg_temp.expect_fail('B8.2', format($q$select public.void_bill(%L, '   ')$q$, v_bill), 'Give a reason of 1 to 300 characters.');
  perform pg_temp.expect_fail('B8.3', format($q$select public.void_bill(%L, 'x')$q$, gen_random_uuid()), 'That bill no longer exists.');
  perform pg_temp.act_as('b1110000-0000-4000-8000-00000000b001');
  perform pg_temp.expect_fail('B8.4', format($q$select public.void_bill(%L, 'x')$q$, v_bill), 'That bill no longer exists.');
  perform pg_temp.act_as('b1110000-0000-4000-8000-00000000a003');
  perform public.void_bill(v_bill, '  Wrong customer  ');
  reset role;
  if (select status || ':' || void_reason from public.bills where id = v_bill) <> 'voided:Wrong customer' then raise exception 'FAIL B8.5: bill not marked void'; end if;
  if (select number from public.bills where id = v_bill) not like 'MS/%/00001' then raise exception 'FAIL B8.6: a voided bill lost its number'; end if;
  if (select quantity from public.stock_levels where variant_id = pg_temp.fx('nut') and location_id = pg_temp.fx('main')) <> v_nut_before + 10 then
    raise exception 'FAIL B8.7: stock did not come back';
  end if;
  if (select count(*) from public.stock_movements where bill_id = v_bill and reason = 'sale_void' and change > 0) <> 3 then
    raise exception 'FAIL B8.8: void movements are missing';
  end if;
  set local role authenticated;
  perform pg_temp.act_as('b1110000-0000-4000-8000-00000000a003');
  perform pg_temp.expect_fail('B8.9', format($q$select public.void_bill(%L, 'again')$q$, v_bill), 'That bill is already void.');
  reset role;
end $$;
-- B9 voiding at a location the person may not use.
do $$
declare
  v_bill uuid;
begin
  select b.id into v_bill from public.bills as b where b.location_id = pg_temp.fx('main') and b.status = 'final' limit 1;
  insert into public.role_permissions (tenant_id, role_id, permission_code)
  select r.tenant_id, r.id, 'bills.void' from public.roles as r where r.name = 'Scoped cashier';
  set local role authenticated;
  perform pg_temp.act_as('b1110000-0000-4000-8000-00000000a007');
  perform pg_temp.expect_fail('B9.1', format($q$select public.void_bill(%L, 'x')$q$, v_bill), 'That bill no longer exists.');
  reset role;
end $$;
-- B10 reading: permissions, locations, tenants, and cost.
do $$
declare
  v_n int;
  v_bill uuid;
  j jsonb;
begin
  select id into v_bill from public.bills where request_id = '11111111-0000-4000-8000-000000000002';
  set local role authenticated;
  perform pg_temp.act_as('b1110000-0000-4000-8000-00000000a004');
  select count(*) into v_n from public.list_bills();
  if v_n = 0 then raise exception 'FAIL B10.1: the auditor cannot read bills'; end if;
  j := public.get_bill(v_bill);
  if j ->> 'number' not like 'MS/%/00002' or jsonb_array_length(j -> 'items') <> 1 or (j -> 'party' ->> 'name') <> 'Regular customer'
     or (j ->> 'balance')::numeric <> 20 or jsonb_array_length(j -> 'payments') <> 0 or (j -> 'location' ->> 'name') <> 'Main store' then
    raise exception 'FAIL B10.2: get_bill returned %', j;
  end if;
  if j::text ilike '%cost%' or j::text ilike '%buy%' then raise exception 'FAIL B10.3: cost leaked through get_bill'; end if;
  perform pg_temp.act_as('b1110000-0000-4000-8000-00000000a005');
  select count(*) into v_n from public.list_bills();
  if v_n <> 0 then raise exception 'FAIL B10.4: sales reads % bills', v_n; end if;
  if public.get_bill(v_bill) is not null then raise exception 'FAIL B10.5: sales reads a bill'; end if;
  perform pg_temp.act_as('b1110000-0000-4000-8000-00000000a007');
  select count(*) into v_n from public.list_bills('', 'all');
  if v_n <> 1 or exists (select 1 from public.list_bills() where location_name <> 'Market store') then raise exception 'FAIL B10.6: scoped user reads % bills', v_n; end if;
  if public.get_bill(v_bill) is not null then raise exception 'FAIL B10.7: scoped user reads a Main store bill'; end if;
  perform pg_temp.act_as('b1110000-0000-4000-8000-00000000b001');
  select count(*) into v_n from public.list_bills();
  if v_n <> 0 or public.get_bill(v_bill) is not null then raise exception 'FAIL B10.8: another workspace reads bills'; end if;
  perform pg_temp.act_as('b1110000-0000-4000-8000-00000000a001');
  perform pg_temp.expect_fail('B10.9', 'select unit_cost from public.bill_items', 'permission denied%');
  perform pg_temp.expect_fail('B10.10', 'select * from public.bill_items', 'permission denied%');
  perform pg_temp.expect_fail('B10.11', 'select * from public.invoice_series', 'permission denied%');
  perform pg_temp.expect_fail('B10.12', $q$insert into public.bills (location_id, number, request_id) values (gen_random_uuid(), 'X', gen_random_uuid())$q$, 'permission denied%');
  perform pg_temp.expect_fail('B10.13', 'update public.bills set grand_total = 0', 'permission denied%');
  perform pg_temp.expect_fail('B10.14', 'delete from public.bill_payments', 'permission denied%');
  reset role;
end $$;
-- B10b the location picker: only active locations the person may use, and billing people can read them.
do $$
begin
  set local role authenticated;
  perform pg_temp.act_as('b1110000-0000-4000-8000-00000000a002');
  if (select count(*) from public.list_my_locations()) <> 2 then raise exception 'FAIL B10b.1: billing sees % locations', (select count(*) from public.list_my_locations()); end if;
  perform pg_temp.act_as('b1110000-0000-4000-8000-00000000a007');
  if (select string_agg(name, ',') from public.list_my_locations()) <> 'Market store' then raise exception 'FAIL B10b.2: scoped user sees other locations'; end if;
  perform pg_temp.act_as('b1110000-0000-4000-8000-00000000b001');
  if exists (select 1 from public.list_my_locations() where name = 'Market store') then raise exception 'FAIL B10b.4: another workspace sees these locations'; end if;
  reset role;
  update public.locations set is_active = false where id = pg_temp.fx('market');
  set local role authenticated;
  perform pg_temp.act_as('b1110000-0000-4000-8000-00000000a002');
  if (select string_agg(name, ',') from public.list_my_locations()) <> 'Main store' then raise exception 'FAIL B10b.5: an inactive location is offered'; end if;
  reset role;
  update public.locations set is_active = true where id = pg_temp.fx('market');
  -- Billing, which has no stock permission, can list the bills with their location names.
  set local role authenticated;
  perform pg_temp.act_as('b1110000-0000-4000-8000-00000000a002');
  if (select count(*) from public.list_bills()) < 3 then raise exception 'FAIL B10b.6: billing cannot list bills'; end if;
  reset role;
end $$;
-- B11 listing: status, search, dates, paging and the totals of the range (a voided bill is not counted).
do $$
declare
  r record;
  v_n int;
  v_total numeric;
begin
  set local role authenticated;
  perform pg_temp.act_as('b1110000-0000-4000-8000-00000000a001');
  select count(*) into v_n from public.list_bills('', 'voided');
  if v_n <> 1 then raise exception 'FAIL B11.1: % voided bills listed', v_n; end if;
  select count(*) into v_n from public.list_bills('', 'final');
  if v_n <> (select count(*) from public.bills where status = 'final') then raise exception 'FAIL B11.2: final filter returned %', v_n; end if;
  select count(*) into v_n from public.list_bills('Regular');
  if v_n <> 1 then raise exception 'FAIL B11.3: search by customer returned %', v_n; end if;
  select count(*) into v_n from public.list_bills('00002');
  if v_n <> 1 then raise exception 'FAIL B11.4: search by number returned %', v_n; end if;
  select count(*) into v_n from public.list_bills('', 'all', (now() at time zone 'Asia/Kolkata')::date + 1);
  if v_n <> 0 then raise exception 'FAIL B11.5: a future start date still lists %', v_n; end if;
  select count(*) into v_n from public.list_bills('', 'all', (now() at time zone 'Asia/Kolkata')::date, (now() at time zone 'Asia/Kolkata')::date);
  if v_n <> (select count(*) from public.bills) then raise exception 'FAIL B11.6: today lists % of % bills', v_n, (select count(*) from public.bills); end if;
  select * into r from public.list_bills('', 'all', null, null, 1, 0);
  if r.total_count <> (select count(*) from public.bills) then raise exception 'FAIL B11.7: total_count is %', r.total_count; end if;
  select coalesce(sum(b.grand_total), 0) into v_total from public.bills as b where b.status = 'final';
  if r.range_total <> v_total then raise exception 'FAIL B11.8: range total % is not the sum of final bills %', r.range_total, v_total; end if;
  if r.range_balance <> (select coalesce(sum(b.balance), 0) from public.bills as b where b.status = 'final') then raise exception 'FAIL B11.9: range balance is wrong'; end if;
  if (select created_at from public.list_bills('', 'all', null, null, 1, 0)) < (select created_at from public.list_bills('', 'all', null, null, 1, 1)) then
    raise exception 'FAIL B11.10: newest bill is not first';
  end if;
  reset role;
end $$;
-- B12 the counter's item lookup.
do $$
declare
  r record;
  v_n int;
begin
  set local role authenticated;
  perform pg_temp.act_as('b1110000-0000-4000-8000-00000000a002');
  select count(*) into v_n from public.search_sellable_items(pg_temp.fx('main'), '');
  if v_n <> 3 then raise exception 'FAIL B12.1: % items listed, expected 3', v_n; end if;
  select * into r from public.search_sellable_items(pg_temp.fx('main'), 'cement');
  if r.unit_price <> 300 or r.list_price <> 350 or not r.on_sale or r.unit_symbol <> 'bag' or r.available <> 20 then
    raise exception 'FAIL B12.2: cement row is %', r;
  end if;
  select * into r from public.search_sellable_items(pg_temp.fx('main'), 'bt-1');
  if r.variant_name <> '8 mm' or r.tax_rate_pct <> 18 or r.unit_price <> 60 then raise exception 'FAIL B12.3: code search returned %', r; end if;
  -- Stock is the stock of that location, not the total.
  select * into r from public.search_sellable_items(pg_temp.fx('market'), 'bolt');
  if r.available <> 0 then raise exception 'FAIL B12.4: market bolt available is %', r.available; end if;
  select * into r from public.search_sellable_items(pg_temp.fx('main'), 'bolt');
  if r.available <> (select quantity from public.stock_levels where variant_id = pg_temp.fx('bolt') and location_id = pg_temp.fx('main')) then
    raise exception 'FAIL B12.5: main bolt available is wrong';
  end if;
  -- An exact code comes first.
  select * into r from public.search_sellable_items(pg_temp.fx('main'), 'NT-1', 1);
  if r.code <> 'NT-1' then raise exception 'FAIL B12.6: exact code is not first'; end if;
  select count(*) into v_n from public.search_sellable_items(pg_temp.fx('main'), '', 1);
  if v_n <> 1 then raise exception 'FAIL B12.7: limit not honoured'; end if;
  if to_jsonb(r)::text ilike '%cost%' or to_jsonb(r)::text ilike '%buy%' then raise exception 'FAIL B12.8: cost leaked'; end if;
  perform pg_temp.expect_fail('B12.9', format($q$select * from public.search_sellable_items(%L, '')$q$, gen_random_uuid()), 'Choose an active store or warehouse.');
  perform pg_temp.act_as('b1110000-0000-4000-8000-00000000a007');
  perform pg_temp.expect_fail('B12.10', format($q$select * from public.search_sellable_items(%L, '')$q$, pg_temp.fx('main')), 'You do not have access to that location.');
  perform pg_temp.act_as('b1110000-0000-4000-8000-00000000a004');
  perform pg_temp.expect_fail('B12.11', format($q$select * from public.search_sellable_items(%L, '')$q$, pg_temp.fx('main')), 'You are not allowed to create bills.');
  perform pg_temp.act_as('b1110000-0000-4000-8000-00000000b001');
  perform pg_temp.expect_fail('B12.12', format($q$select * from public.search_sellable_items(%L, '')$q$, pg_temp.fx('main')), 'Choose an active store or warehouse.');
  reset role;
  set local role anon;
  perform pg_temp.expect_fail('B12.13', format($q$select * from public.search_sellable_items(%L, '')$q$, pg_temp.fx('main')), 'permission denied%');
  reset role;
end $$;
-- B13 billing settings: who may read and change them, and what is checked.
do $$
declare
  r record;
  v_bolt uuid := pg_temp.fx('bolt');
begin
  set local role authenticated;
  perform pg_temp.act_as('b1110000-0000-4000-8000-00000000a001');
  select * into r from public.get_billing_settings();
  if r.gstin is not null or r.fy_start_month <> 4 or r.timezone <> 'Asia/Kolkata' then raise exception 'FAIL B13.1: defaults are % / % / %', r.gstin, r.fy_start_month, r.timezone; end if;
  perform public.save_billing_settings(' 27aapfu0939f1zv ', 1, ' Asia/Dubai ');
  select * into r from public.get_billing_settings();
  if r.gstin <> '27AAPFU0939F1ZV' or r.fy_start_month <> 1 or r.timezone <> 'Asia/Dubai' then raise exception 'FAIL B13.2: saved settings are % / % / %', r.gstin, r.fy_start_month, r.timezone; end if;
  -- The bill carries the workspace's own name and GSTIN for printing.
  if (public.get_bill((select id from public.bills order by created_at limit 1)) -> 'workspace' ->> 'gstin') <> '27AAPFU0939F1ZV'
     or coalesce(public.get_bill((select id from public.bills order by created_at limit 1)) -> 'workspace' ->> 'name', '') = '' then
    raise exception 'FAIL B13.2b: get_bill does not carry the workspace name and GSTIN';
  end if;
  -- A blank GSTIN clears it.
  perform public.save_billing_settings('  ', 4, 'Asia/Kolkata');
  if (select gstin from public.get_billing_settings()) is not null then raise exception 'FAIL B13.3: a blank GSTIN was kept'; end if;
  perform pg_temp.expect_fail('B13.4', $q$select public.save_billing_settings('12345', 4, 'Asia/Kolkata')$q$, 'A GSTIN has 15 letters%');
  perform pg_temp.expect_fail('B13.5', $q$select public.save_billing_settings(null, 13, 'Asia/Kolkata')$q$, 'Choose the month your financial year starts%');
  perform pg_temp.expect_fail('B13.6', $q$select public.save_billing_settings(null, 4, 'Mars/Olympus')$q$, 'Choose a time zone from the list%');
  perform pg_temp.expect_fail('B13.7', $q$select public.save_billing_settings(null, 4, '')$q$, 'Choose a time zone from the list%');
  -- Billing may not read or change the workspace settings. Another workspace's settings are its own.
  perform pg_temp.act_as('b1110000-0000-4000-8000-00000000a002');
  perform pg_temp.expect_fail('B13.8', 'select * from public.get_billing_settings()', 'You are not allowed to change settings.');
  perform pg_temp.expect_fail('B13.9', $q$select public.save_billing_settings(null, 4, 'Asia/Kolkata')$q$, 'You are not allowed to change settings.');
  perform pg_temp.act_as('b1110000-0000-4000-8000-00000000b001');
  perform public.save_billing_settings('27AAPFU0939F1ZV', 7, 'Europe/London');
  perform pg_temp.act_as('b1110000-0000-4000-8000-00000000a001');
  if (select timezone from public.get_billing_settings()) <> 'Asia/Kolkata' then raise exception 'FAIL B13.10: another workspace changed these settings'; end if;
  reset role;
  set local role anon;
  perform pg_temp.expect_fail('B13.11', 'select * from public.get_billing_settings()', 'permission denied%');
  perform pg_temp.expect_fail('B13.12', $q$select public.save_billing_settings(null, 4, 'Asia/Kolkata')$q$, 'permission denied%');
  reset role;
  -- The financial year follows the setting: a bill made now takes its number from the year the workspace uses.
  update public.tenants set fy_start_month = 1 where slug = 'bill-a';
  set local role authenticated;
  perform pg_temp.act_as('b1110000-0000-4000-8000-00000000a001');
  if (select number from public.bills where id = public.create_bill(gen_random_uuid(), pg_temp.fx('main'), null,
        jsonb_build_array(jsonb_build_object('variant_id', pg_temp.fx('nut'), 'quantity', 1)), jsonb_build_array(jsonb_build_object('mode', 'cash', 'amount', 5)))
     ) <> 'MS/' || extract(year from (now() at time zone 'Asia/Kolkata'))::int || '/00001' then
    raise exception 'FAIL B13.13: the bill number ignores the financial year setting';
  end if;
  reset role;
end $$;
-- B14 tax rate of a variant, and the catalog list that carries it.
do $$
declare
  v_nut uuid := pg_temp.fx('nut');
begin
  set local role authenticated;
  perform pg_temp.act_as('b1110000-0000-4000-8000-00000000a001');
  if (select tax_rate_pct from public.list_variants('NT-1')) <> 0 then raise exception 'FAIL B14.1: nut starts with a tax rate'; end if;
  perform public.set_variant_tax_rate(v_nut, 12.345);
  if (select tax_rate_pct from public.list_variants('NT-1')) <> 12.35 then raise exception 'FAIL B14.2: the tax rate was not stored rounded'; end if;
  if (select tax_rate_pct from public.search_sellable_items(pg_temp.fx('main'), 'NT-1')) <> 12.35 then raise exception 'FAIL B14.3: the counter does not see the new rate'; end if;
  perform pg_temp.expect_fail('B14.4', format($q$select public.set_variant_tax_rate(%L, 100.01)$q$, v_nut), 'A tax rate is between 0 and 100 percent.');
  perform pg_temp.expect_fail('B14.5', format($q$select public.set_variant_tax_rate(%L, -1)$q$, v_nut), 'A tax rate is between 0 and 100 percent.');
  perform pg_temp.expect_fail('B14.6', format($q$select public.set_variant_tax_rate(%L, null)$q$, v_nut), 'A tax rate is between 0 and 100 percent.');
  perform pg_temp.expect_fail('B14.7', format($q$select public.set_variant_tax_rate(%L, 5)$q$, gen_random_uuid()), 'That variant no longer exists.');
  -- Billing may sell and read the list but not change a rate. Another workspace cannot reach this variant.
  perform pg_temp.act_as('b1110000-0000-4000-8000-00000000a002');
  perform pg_temp.expect_fail('B14.8', format($q$select public.set_variant_tax_rate(%L, 5)$q$, v_nut), 'You are not allowed to change products.');
  perform pg_temp.act_as('b1110000-0000-4000-8000-00000000b001');
  perform pg_temp.expect_fail('B14.9', format($q$select public.set_variant_tax_rate(%L, 5)$q$, v_nut), 'That variant no longer exists.');
  perform pg_temp.act_as('b1110000-0000-4000-8000-00000000a001');
  -- The new rate is used by the next bill: 2 x 5 = 10, 12.35 percent tax = 1.24 (1.235 rounds up).
  if (select grand_total from public.bills where id = public.create_bill(gen_random_uuid(), pg_temp.fx('main'), null,
        jsonb_build_array(jsonb_build_object('variant_id', v_nut, 'quantity', 2)), jsonb_build_array(jsonb_build_object('mode', 'cash', 'amount', 11.24)))) <> 11.24 then
    raise exception 'FAIL B14.10: the bill does not use the stored tax rate';
  end if;
  reset role;
  set local role anon;
  perform pg_temp.expect_fail('B14.11', format($q$select public.set_variant_tax_rate(%L, 5)$q$, v_nut), 'permission denied%');
  perform pg_temp.expect_fail('B14.12', $q$select * from public.list_variants()$q$, 'permission denied%');
  reset role;
end $$;
-- B15 the bill number prefix of a location (migration 20270111000000_bill_prefix.sql).
do $$
declare
  v_tenant uuid;
  j jsonb;
  v_depot uuid;
  v_park uuid;
  v_fy text := public.financial_year_label((now() at time zone 'Asia/Kolkata')::date, 4);
begin
  select l.tenant_id into v_tenant from public.locations as l where l.id = pg_temp.fx('main');
  -- Existing series were copied onto the locations.
  if (select bill_prefix from public.locations where id = pg_temp.fx('main')) <> 'MS'
     or (select bill_prefix from public.locations where id = pg_temp.fx('market')) <> 'MS1' then
    raise exception 'FAIL B15.1: prefixes on the locations are % / %', (select bill_prefix from public.locations where id = pg_temp.fx('main')), (select bill_prefix from public.locations where id = pg_temp.fx('market'));
  end if;
  set local role authenticated;
  perform pg_temp.act_as('b1110000-0000-4000-8000-00000000a001');
  -- Numbers were issued this year, so the new prefix waits for the next financial year.
  j := public.set_location_bill_prefix(pg_temp.fx('main'), ' main ');
  if j ->> 'prefix' <> 'MAIN' or (j ->> 'startsNextYear')::boolean is not true then raise exception 'FAIL B15.2: result is %', j; end if;
  reset role;
  if (select prefix from public.invoice_series where location_id = pg_temp.fx('main') and financial_year = v_fy and doc_type = 'invoice') <> 'MS' then
    raise exception 'FAIL B15.3: this year''s series changed prefix after numbers were issued';
  end if;
  set local role authenticated;
  perform pg_temp.expect_fail('B15.4', format($q$select public.set_location_bill_prefix(%L, 'MAIN')$q$, pg_temp.fx('market')), 'Another location already uses the prefix MAIN.');
  -- The old series prefix of another location is taken too, even after it moved on.
  perform pg_temp.expect_fail('B15.5', format($q$select public.set_location_bill_prefix(%L, 'ms')$q$, pg_temp.fx('market')), 'Another location already uses the prefix MS.');
  perform pg_temp.expect_fail('B15.6', format($q$select public.set_location_bill_prefix(%L, 'TOOLONG')$q$, pg_temp.fx('market')), 'A prefix is 1 to 6 letters or digits%');
  perform pg_temp.expect_fail('B15.7', format($q$select public.set_location_bill_prefix(%L, 'A-B')$q$, pg_temp.fx('market')), 'A prefix is 1 to 6 letters or digits%');
  perform pg_temp.expect_fail('B15.8', format($q$select public.set_location_bill_prefix(%L, '  ')$q$, pg_temp.fx('market')), 'A prefix is 1 to 6 letters or digits%');
  perform pg_temp.expect_fail('B15.9', format($q$select public.set_location_bill_prefix(%L, 'XX')$q$, gen_random_uuid()), 'That location was not found.');
  -- The table cannot be written directly, but the other fields still can.
  perform pg_temp.expect_fail('B15.10', format($q$update public.locations set bill_prefix = 'ZZ' where id = %L$q$, pg_temp.fx('main')), 'The bill prefix is changed from the Locations page.');
  perform pg_temp.expect_fail('B15.11', $q$insert into public.locations (name, kind, bill_prefix) values ('Sneaky', 'store', 'SN')$q$, 'The bill prefix is changed from the Locations page.');
  update public.locations set city = 'Pune' where id = pg_temp.fx('main');
  -- Who may change it.
  perform pg_temp.act_as('b1110000-0000-4000-8000-00000000a002');
  perform pg_temp.expect_fail('B15.12', format($q$select public.set_location_bill_prefix(%L, 'ZZ')$q$, pg_temp.fx('main')), 'permission denied%');
  perform pg_temp.act_as('b1110000-0000-4000-8000-00000000b001');
  perform pg_temp.expect_fail('B15.13', format($q$select public.set_location_bill_prefix(%L, 'ZZ')$q$, pg_temp.fx('main')), 'That location was not found.');
  reset role;
  -- A series that has issued nothing switches at once. A new location with no prefix gets one from its name, avoiding taken ones.
  insert into public.locations (tenant_id, name, kind, bill_prefix, created_at) values (v_tenant, 'Depot', 'warehouse', 'DEP', now() + interval '5 minutes') returning id into v_depot;
  insert into public.invoice_series (tenant_id, location_id, financial_year, doc_type, prefix) values (v_tenant, v_depot, '2099-00', 'invoice', 'DEP');
  set local role authenticated;
  perform pg_temp.act_as('b1110000-0000-4000-8000-00000000a001');
  j := public.set_location_bill_prefix(v_depot, 'dp');
  reset role;
  if (j ->> 'startsNextYear')::boolean is not false or (select prefix from public.invoice_series where location_id = v_depot) <> 'DP' then
    raise exception 'FAIL B15.14: an unused series did not switch: %', j;
  end if;
  insert into public.locations (tenant_id, name, kind, created_at) values (v_tenant, 'Delhi Park', 'store', now() + interval '6 minutes') returning id into v_park;
  if public.take_document_number(v_tenant, v_park, '2099-00', 'invoice') <> 'DP1/2099-00/00001'
     or public.take_document_number(v_tenant, v_park, '2099-00', 'quote') <> 'QDP1/2099-00/00001'
     or (select bill_prefix from public.locations where id = v_park) <> 'DP1' then
    raise exception 'FAIL B15.15: derived prefix is %', (select bill_prefix from public.locations where id = v_park);
  end if;
  -- The explicit prefix is used for the next financial year's series.
  if public.take_document_number(v_tenant, pg_temp.fx('main'), '2098-99', 'invoice') <> 'MAIN/2098-99/00001' then
    raise exception 'FAIL B15.16: next year''s series did not use the new prefix';
  end if;
end $$;
-- B16 the Excel import carries a tax rate.
do $$
begin
  set local role authenticated;
  perform pg_temp.act_as('b1110000-0000-4000-8000-00000000a001');
  perform public.import_products('[
    {"row": 2, "product": "Washer", "code": "WS-1", "variant": "6 mm", "unit": "pc", "stock": 0, "buyPrice": 1, "wholesalePrice": 1, "sellingPrice": 2, "onSale": false, "salePrice": 0, "taxRate": 12.5},
    {"row": 3, "product": "Washer", "code": "WS-2", "variant": "8 mm", "unit": "pc", "stock": 0, "buyPrice": 1, "wholesalePrice": 1, "sellingPrice": 3, "onSale": false, "salePrice": 0}
  ]'::jsonb);
  if (select tax_rate_pct from public.product_variants where code = 'WS-1') <> 12.5 then raise exception 'FAIL B16.1: the imported tax rate was not kept'; end if;
  if (select tax_rate_pct from public.product_variants where code = 'WS-2') <> 0 then raise exception 'FAIL B16.2: a row with no tax rate is not 0'; end if;
  perform pg_temp.expect_fail('B16.3', $q$select public.import_products('[
    {"row": 2, "product": "Rivet", "code": "RV-1", "variant": "", "unit": "pc", "taxRate": 5},
    {"row": 3, "product": "Rivet", "code": "RV-2", "variant": "big", "unit": "pc", "taxRate": 101}
  ]'::jsonb)$q$, 'Row 3: A tax rate is between 0 and 100 percent.');
  if exists (select 1 from public.product_variants where code in ('RV-1', 'RV-2')) then raise exception 'FAIL B16.4: a failed import left rows behind'; end if;
  reset role;
end $$;
-- B17 the monthly sales target and the progress towards it (migration 20270113000000_sales_target.sql).
do $$
declare
  r record;
  v_sum numeric;
begin
  select coalesce(sum(b.grand_total), 0) into v_sum from public.bills as b
   where b.status = 'final' and b.tenant_id = (select tenant_id from public.locations where id = pg_temp.fx('main'));
  set local role authenticated;
  perform pg_temp.act_as('b1110000-0000-4000-8000-00000000a001');
  if (select monthly_sales_target from public.get_billing_settings()) is not null then raise exception 'FAIL B17.1: a target exists before one is set'; end if;
  if (select target from public.sales_target_progress()) is not null then raise exception 'FAIL B17.2: progress shows a target before one is set'; end if;
  perform public.save_billing_settings(null, 4, 'Asia/Kolkata', 50000);
  if (select monthly_sales_target from public.get_billing_settings()) <> 50000 then raise exception 'FAIL B17.3: the target was not saved'; end if;
  select * into r from public.sales_target_progress();
  if r.target <> 50000 or r.sales_month <> v_sum or r.day_of_month not between 1 and 31 or r.days_in_month not between 28 and 31 or r.day_of_month > r.days_in_month then
    raise exception 'FAIL B17.4: progress is % / % / % / % (sales this month should be %)', r.target, r.sales_month, r.day_of_month, r.days_in_month, v_sum;
  end if;
  if v_sum <= 0 then raise exception 'FAIL B17.5: the fixtures made no sales to measure'; end if;
  -- Others see the target only when they can see every location's bills.
  perform pg_temp.act_as('b1110000-0000-4000-8000-00000000a004');
  if (select target from public.sales_target_progress()) <> 50000 then raise exception 'FAIL B17.6: the auditor cannot see the target'; end if;
  perform pg_temp.act_as('b1110000-0000-4000-8000-00000000a005');
  if (select target from public.sales_target_progress()) is not null then raise exception 'FAIL B17.7: a person with no bill access sees the target'; end if;
  perform pg_temp.act_as('b1110000-0000-4000-8000-00000000a007');
  if (select target from public.sales_target_progress()) is not null then raise exception 'FAIL B17.8: a location-scoped person sees a workspace-wide target'; end if;
  perform pg_temp.act_as('b1110000-0000-4000-8000-00000000b001');
  if (select target from public.sales_target_progress()) is not null then raise exception 'FAIL B17.9: another workspace sees the target'; end if;
  -- Changing it: settings.manage only, no negative, 0 or blank clears.
  perform pg_temp.act_as('b1110000-0000-4000-8000-00000000a002');
  perform pg_temp.expect_fail('B17.10', $q$select public.save_billing_settings(null, 4, 'Asia/Kolkata', 1)$q$, 'You are not allowed to change settings.');
  perform pg_temp.act_as('b1110000-0000-4000-8000-00000000a001');
  perform pg_temp.expect_fail('B17.11', $q$select public.save_billing_settings(null, 4, 'Asia/Kolkata', -5)$q$, 'The monthly sales target must be 0 or more%');
  perform public.save_billing_settings(null, 4, 'Asia/Kolkata', 0);
  if (select monthly_sales_target from public.get_billing_settings()) is not null then raise exception 'FAIL B17.12: 0 did not clear the target'; end if;
  perform public.save_billing_settings(null, 4, 'Asia/Kolkata', 123456.789);
  if (select monthly_sales_target from public.get_billing_settings()) <> 123456.79 then raise exception 'FAIL B17.13: the target was not rounded to paise'; end if;
  perform public.save_billing_settings(null, 4, 'Asia/Kolkata');
  if (select monthly_sales_target from public.get_billing_settings()) is not null then raise exception 'FAIL B17.14: saving without a target kept the old one'; end if;
  reset role;
end $$;
-- B18 stock rules: selling below zero (optional), and a default reorder level for new stock rows.
do $$
declare
  v_pc uuid;
  v_washer uuid;
  v_bill uuid;
  v_t uuid;
  v_n int;
begin
  select u.tenant_id into v_t from public.users as u where u.id = 'b1110000-0000-4000-8000-00000000a002';
  select u.id into v_pc from public.product_units as u where u.symbol = 'pc';
  set local role authenticated;
  perform pg_temp.act_as('b1110000-0000-4000-8000-00000000a001');
  v_washer := public.save_variant(null, 'Washer 18', null, 'WS-18', '', v_pc, 0, 1, 2, 3, false, 0);
  perform pg_temp.act_as('b1110000-0000-4000-8000-00000000a002');
  -- B18.1 off by default: the sale is refused, as before.
  perform pg_temp.expect_fail('B18.1', format($q$select public.create_bill('18000000-0000-4000-8000-000000000001', %L, null,
    jsonb_build_array(jsonb_build_object('variant_id', %L, 'quantity', 2)), jsonb_build_array(jsonb_build_object('mode', 'cash', 'amount', 6)))$q$,
    pg_temp.fx('main'), v_washer), 'Not enough stock for: Washer 18 (0 pc here).');
  reset role;
  -- B18.2 a direct change below zero is refused while the rule is off.
  begin
    insert into public.stock_levels (tenant_id, variant_id, location_id, quantity) values (v_t, v_washer, pg_temp.fx('main'), -1);
    raise exception 'FAIL B18.2: stock went below zero while the rule was off';
  exception when check_violation then
    if sqlerrm <> 'Stock cannot go below zero.' then raise; end if;
  end;
  -- B18.3 on: the sale goes through, the row is made, stock is -2, and the movement says so.
  insert into public.configs (tenant_id, used_for, key, value) values (v_t, 'PREFERENCE', 'ALLOW_NEGATIVE_STOCK', 'yes');
  set local role authenticated;
  perform pg_temp.act_as('b1110000-0000-4000-8000-00000000a002');
  v_bill := public.create_bill('18000000-0000-4000-8000-000000000002', pg_temp.fx('main'), null,
    jsonb_build_array(jsonb_build_object('variant_id', v_washer, 'quantity', 2)), jsonb_build_array(jsonb_build_object('mode', 'cash', 'amount', 6)));
  reset role;
  if (select quantity from public.stock_levels where variant_id = v_washer and location_id = pg_temp.fx('main')) <> -2 then
    raise exception 'FAIL B18.3: stock is not -2 after selling ahead of the count';
  end if;
  if (select stock from public.product_variants where id = v_washer) <> -2 then raise exception 'FAIL B18.3: the variant total did not follow'; end if;
  if (select quantity_after from public.stock_movements where bill_id = v_bill and variant_id = v_washer) <> -2 then
    raise exception 'FAIL B18.3: the movement does not show -2';
  end if;
  -- B18.4 off again: nothing new can fall further, but the row can rise towards zero.
  delete from public.configs where tenant_id = v_t and used_for = 'PREFERENCE' and key = 'ALLOW_NEGATIVE_STOCK';
  begin
    update public.stock_levels set quantity = -3 where variant_id = v_washer and location_id = pg_temp.fx('main');
    raise exception 'FAIL B18.4: stock fell further below zero while the rule was off';
  exception when check_violation then null; end;
  update public.stock_levels set quantity = -1 where variant_id = v_washer and location_id = pg_temp.fx('main');
  update public.stock_levels set quantity = 4 where variant_id = v_washer and location_id = pg_temp.fx('main');
  -- B18.6 the default reorder level is given to new stock rows, and not to a row that was set on purpose.
  insert into public.configs (tenant_id, used_for, key, value) values (v_t, 'PREFERENCE', 'DEFAULT_REORDER_LEVEL', '5');
  set local role authenticated;
  perform pg_temp.act_as('b1110000-0000-4000-8000-00000000a001');
  perform public.set_stock(v_washer, pg_temp.fx('market'), 9, null, 'Count');
  reset role;
  if (select reorder_level from public.stock_levels where variant_id = v_washer and location_id = pg_temp.fx('market')) <> 5 then
    raise exception 'FAIL B18.6: the new stock row did not get the default reorder level';
  end if;
  set local role authenticated;
  perform pg_temp.act_as('b1110000-0000-4000-8000-00000000a001');
  perform public.set_stock(v_washer, pg_temp.fx('market'), 9, 2, 'Count');
  reset role;
  if (select reorder_level from public.stock_levels where variant_id = v_washer and location_id = pg_temp.fx('market')) <> 2 then
    raise exception 'FAIL B18.6: a level set on purpose was replaced by the default';
  end if;
  -- B18.7 applying the default fills rows with no level, leaves the others, and needs settings.manage.
  update public.stock_levels set reorder_level = 0 where variant_id = v_washer and location_id = pg_temp.fx('main');
  set local role authenticated;
  perform pg_temp.act_as('b1110000-0000-4000-8000-00000000a002');
  perform pg_temp.expect_fail('B18.7', 'select public.apply_default_reorder_level()', 'You are not allowed to change settings.');
  perform pg_temp.act_as('b1110000-0000-4000-8000-00000000a001');
  v_n := public.apply_default_reorder_level();
  reset role;
  if v_n < 1 then raise exception 'FAIL B18.7: no rows were given the default'; end if;
  if (select reorder_level from public.stock_levels where variant_id = v_washer and location_id = pg_temp.fx('main')) <> 5
     or (select reorder_level from public.stock_levels where variant_id = v_washer and location_id = pg_temp.fx('market')) <> 2 then
    raise exception 'FAIL B18.7: the default was applied to the wrong rows';
  end if;
  -- B18.8 the values of the new keys are checked.
  begin insert into public.configs (tenant_id, used_for, key, value) values (v_t, 'PREFERENCE', 'IDLE_SIGNOUT_MINUTES', '7'); raise exception 'FAIL B18.8: odd idle time stored';
  exception when check_violation then null; end;
  begin update public.configs set value = 'abc' where tenant_id = v_t and key = 'DEFAULT_REORDER_LEVEL'; raise exception 'FAIL B18.8: text stored as a level';
  exception when check_violation then null; end;
  begin insert into public.configs (tenant_id, used_for, key, value) values (v_t, 'PREFERENCE', 'ALLOW_NEGATIVE_STOCK', 'maybe'); raise exception 'FAIL B18.8: odd stock rule stored';
  exception when check_violation then null; end;
end $$;
rollback;
