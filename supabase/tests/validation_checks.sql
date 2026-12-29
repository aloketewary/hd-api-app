-- =============================================================================
-- Validation checks (migration 20270124000000_validation_rules.sql): the phone format, a sale price within the selling
-- price, and the subscription date rules.
-- Run after every migration, with psql -v ON_ERROR_STOP=1. One transaction, ends with ROLLBACK.
-- Failure convention: 'FAIL <id>: <reason>'.
-- Fixtures: tenant val-a with owner-a (Admin); platform admin plat-1.
-- =============================================================================
begin;
create function pg_temp.act_as(p_user text) returns void language plpgsql as $$
begin
  perform set_config('request.jwt.claims',
    case when p_user is null then '{}' else json_build_object('sub', p_user)::text end, true);
end $$;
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
  raise exception 'FAIL %: the statement was accepted', p_id;
end $$;
do $$
declare
  v_a uuid;
begin
  insert into public.tenants (slug, name) values ('val-a', 'Val A') returning id into v_a;
  insert into auth.users (id, email) values
    ('7a1d0000-0000-4000-8000-00000000a001', 'owner-a@example.invalid'),
    ('7a1d0000-0000-4000-8000-0000000000f1', 'plat-1@example.invalid');
  insert into public.users (id, tenant_id, email, full_name, role_id)
  select '7a1d0000-0000-4000-8000-00000000a001'::uuid, v_a, 'owner-a@example.invalid', 'Owner A', r.id
    from public.roles as r where r.tenant_id = v_a and r.name = 'Admin';
  insert into public.platform_admins (user_id) values ('7a1d0000-0000-4000-8000-0000000000f1');
end $$;
-- V1 the phone rule matches the app's indianPhone validator.
do $$
begin
  if not (public.is_valid_indian_phone('9876543210') and public.is_valid_indian_phone('+91 98765 43210')
          and public.is_valid_indian_phone('919876543210') and public.is_valid_indian_phone('09876543210')
          and public.is_valid_indian_phone('(011) 2345-6789') and public.is_valid_indian_phone('  98765-43210 ')
          and public.is_valid_indian_phone('') and public.is_valid_indian_phone(null)) then
    raise exception 'FAIL V1.1: a valid number was refused';
  end if;
  if public.is_valid_indian_phone('98765abcde') or public.is_valid_indian_phone('98765')
     or public.is_valid_indian_phone('987654321012') or public.is_valid_indian_phone('0123456789')
     or public.is_valid_indian_phone('+44 7911 123456') or public.is_valid_indian_phone('98765+43210') then
    raise exception 'FAIL V1.2: an invalid number was accepted';
  end if;
end $$;
-- V2 save_party says what is wrong with a phone, and the table refuses a bad one on its own.
do $$
begin
  set local role authenticated;
  perform pg_temp.act_as('7a1d0000-0000-4000-8000-00000000a001');
  perform public.save_party(null, 'Ramesh', '+91 98200 11111', null, null, null, null, null, true, false, false);
  perform pg_temp.expect_fail('V2.1', $q$select public.save_party(null, 'Anita', '98200', null, null, null, null, null, true, false, false)$q$,
    'Enter a 10-digit phone number%');
  reset role;
  perform pg_temp.expect_fail('V2.2', $q$insert into public.parties (tenant_id, name, phone, is_customer)
    select id, 'Direct', 'call me', true from public.tenants where slug = 'val-a'$q$, '%parties_phone_format%');
end $$;
-- V3 a sale price above the selling price is refused by the table; a variant not on sale is not checked.
do $$
declare
  v_pc uuid;
  v_id uuid;
begin
  set local role authenticated;
  perform pg_temp.act_as('7a1d0000-0000-4000-8000-00000000a001');
  select u.id into v_pc from public.product_units as u where u.symbol = 'pc';
  v_id := public.save_variant(null, 'Bolt', null, 'BT-1', '8 mm', v_pc, 10, 40, 50, 60, true, 55);
  perform pg_temp.expect_fail('V3.1', format($q$select public.save_variant(null, 'Nut', null, 'NT-1', 'M8', %L, 10, 2, 3, 5, true, 6)$q$, v_pc),
    '%product_variants_sale_within_selling%');
  perform public.save_variant(null, 'Washer', null, 'WS-1', '6 mm', v_pc, 10, 1, 2, 3, false, 0);
  perform pg_temp.expect_fail('V3.2', format($q$select public.save_variant(%L, 'Bolt', null, 'BT-1', '8 mm', %L, 10, 40, 50, 60, true, 61)$q$, v_id, v_pc),
    '%product_variants_sale_within_selling%');
  reset role;
end $$;
-- V4 subscription dates.
do $$
declare
  v_row record;
begin
  set local role authenticated;
  perform pg_temp.act_as('7a1d0000-0000-4000-8000-0000000000f1');
  -- 4.1 a trial needs an end date, and a new one cannot be in the past.
  perform pg_temp.expect_fail('V4.1', $q$select public.platform_set_subscription('val-a', 'trial', 'trialing', null, null, null)$q$,
    'Set the date the trial ends.');
  perform pg_temp.expect_fail('V4.2', $q$select public.platform_set_subscription('val-a', 'trial', 'trialing', now() - interval '10 days', null, null)$q$,
    'The trial end cannot be in the past.');
  perform public.platform_set_subscription('val-a', 'trial', 'trialing', now() + interval '10 days', null, null);
  -- 4.3 an active workspace cannot be paid until a past date; past due may be.
  perform pg_temp.expect_fail('V4.3', $q$select public.platform_set_subscription('val-a', 'standard', 'active', null, now() - interval '10 days', null)$q$,
    'An active workspace cannot be paid until a date in the past.');
  perform public.platform_set_subscription('val-a', 'standard', 'past_due', null, now() - interval '10 days', null);
  -- 4.4 paid-until before the trial end is refused, except when canceled.
  perform pg_temp.expect_fail('V4.4', $q$select public.platform_set_subscription('val-a', 'standard', 'active', now() + interval '60 days', now() + interval '30 days', null)$q$,
    'Paid until cannot be before the trial end.');
  perform public.platform_set_subscription('val-a', 'standard', 'canceled', now() + interval '60 days', now() + interval '30 days', null);
  -- 4.5 dates outside 2020 to 2100 are refused.
  perform pg_temp.expect_fail('V4.5', $q$select public.platform_set_subscription('val-a', 'standard', 'canceled', timestamptz '1999-01-01', null, null)$q$,
    'Choose a date between 2020 and 2100.');
  perform pg_temp.expect_fail('V4.6', $q$select public.platform_set_subscription('val-a', 'standard', 'canceled', null, timestamptz '2101-01-01', null)$q$,
    'Choose a date between 2020 and 2100.');
  reset role;
  -- 4.7 an old expired trial can be saved again when its date is left alone (a note edit).
  update public.tenant_subscriptions set status = 'trialing', trial_ends_at = now() - interval '30 days'
   where tenant_id = (select id from public.tenants where slug = 'val-a');
  set local role authenticated;
  perform pg_temp.act_as('7a1d0000-0000-4000-8000-0000000000f1');
  perform public.platform_set_subscription('val-a', 'trial', 'trialing',
    ((((now() - interval '30 days') at time zone 'UTC')::date + time '23:59:59') at time zone 'UTC'), null, 'asked for more time');
  select * into v_row from public.platform_list_subscriptions() where slug = 'val-a';
  if v_row.notes <> 'asked for more time' then
    raise exception 'FAIL V4.7: the note was not saved';
  end if;
  reset role;
end $$;
rollback;
