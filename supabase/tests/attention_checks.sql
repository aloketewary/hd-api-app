-- =============================================================================
-- Attention filter checks (migration 20270120000000_stock_attention_filter.sql): list_stock with status 'attention' lists
-- only out and low rows, out first, and still pages.
-- Run after every migration, with psql -v ON_ERROR_STOP=1. One transaction, ends with ROLLBACK.
-- Failure convention: 'FAIL <id>: <reason>'.
-- Fixtures, tenant att-a (standard plan): owner-a (Admin), one location (Main store). Items: Bolt (stock 5, reorder 10: low),
-- Nut (stock 0, reorder 10: out), Washer (stock 50, reorder 10: ok), Screw (stock 0 and never stocked, no reorder level: out).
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
  v_pc uuid;
  v_main uuid;
  v_bolt uuid;
  v_nut uuid;
  v_washer uuid;
begin
  insert into public.tenants (slug, name) values ('att-a', 'Att A') returning id into v_a;
  update public.tenant_subscriptions set plan_code = 'standard' where tenant_id = v_a;
  insert into auth.users (id, email) values ('7a700000-0000-4000-8000-00000000a001', 'owner-a@example.invalid');
  insert into public.users (id, tenant_id, email, full_name, role_id)
  select '7a700000-0000-4000-8000-00000000a001'::uuid, v_a, 'owner-a@example.invalid', 'Owner A', r.id
    from public.roles as r where r.tenant_id = v_a and r.name = 'Admin';
  set local role authenticated;
  perform pg_temp.act_as('7a700000-0000-4000-8000-00000000a001');
  select u.id into v_pc from public.product_units as u where u.symbol = 'pc';
  select l.id into v_main from public.locations as l order by l.created_at limit 1;
  v_bolt := public.save_variant(null, 'Bolt', null, 'BT-1', '', v_pc, 5, 1, 2, 3, false, 0);
  v_nut := public.save_variant(null, 'Nut', null, 'NT-1', '', v_pc, 5, 1, 2, 3, false, 0);
  v_washer := public.save_variant(null, 'Washer', null, 'WS-1', '', v_pc, 50, 1, 2, 3, false, 0);
  perform public.save_variant(null, 'Screw', null, 'SC-1', '', v_pc, 0, 1, 2, 3, false, 0);
  perform public.set_stock(v_bolt, v_main, 5, 10, '');
  perform public.set_stock(v_nut, v_main, 0, 10, '');
  perform public.set_stock(v_washer, v_main, 50, 10, '');
  reset role;
end $$;
do $$
declare
  v_names text[];
  v_total bigint;
begin
  set local role authenticated;
  perform pg_temp.act_as('7a700000-0000-4000-8000-00000000a001');
  select array_agg(s.product_name order by s.total_count desc, s.status desc, s.product_name), max(s.total_count)
    into v_names, v_total from public.list_stock('', null, 'attention', 25, 0) as s;
  if v_total <> 3 or not (v_names @> array['Bolt', 'Nut', 'Screw']) or 'Washer' = any (v_names) then
    raise exception 'FAIL A1.1: attention rows were % (total %)', v_names, v_total;
  end if;
  if (select s.status from public.list_stock('', null, 'attention', 1, 0) as s) <> 'out' then
    raise exception 'FAIL A1.2: the first attention row should be an out-of-stock one';
  end if;
  if (select count(*) from public.list_stock('', null, 'attention', 2, 2) as s) <> 1 then
    raise exception 'FAIL A1.3: the second page of two should hold the last row';
  end if;
  if (select count(*) from public.list_stock('', null, 'all', 25, 0) as s) <> 4 then
    raise exception 'FAIL A1.4: status all should still list every row';
  end if;
  reset role;
end $$;
rollback;
