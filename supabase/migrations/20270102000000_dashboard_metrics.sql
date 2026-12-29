-- Dashboard metrics: the numbers the tenant dashboard shows, read through functions so each widget is one call.
-- Depends on 20261230000000_locations_and_stock.sql, 20270101000200_user_locations.sql and
-- 20270101000400_cost_visibility.sql.
--
-- The read functions run with the caller's rights (no security definer), so row level security keeps tenants apart and
-- limits stock rows to the locations a person may use. Stock figures come back null without stock.view or stock.manage.
-- Money here is stock valued at the current selling price: quantities of different units (kg, dozen) cannot be added.
-- Cost value needs products.cost.view and reads buy_price, so it is a separate security definer function.
-- 1. Headline numbers.
create or replace function public.dashboard_kpis()
returns table (
  products bigint,
  products_added_30d bigint,
  variants bigint,
  locations bigint,
  stock_value numeric,
  low_variants bigint,
  out_variants bigint
)
language sql
stable
set search_path = ''
as $$
  with can_stock as (
    select (select public.has_permission('stock.view')) or (select public.has_permission('stock.manage')) as ok
  )
  select
    (select count(*) from public.products as p where p.is_active),
    (select count(*) from public.products as p where p.is_active and p.created_at >= now() - interval '30 days'),
    case when c.ok then s.variants end,
    case when c.ok then s.locations end,
    case when c.ok then (
      select coalesce(sum(l.quantity * v.selling_price), 0)
        from public.stock_levels as l
        join public.product_variants as v on v.id = l.variant_id
        join public.products as p on p.id = v.product_id
        join public.locations as loc on loc.id = l.location_id
       where v.is_active and p.is_active and loc.is_active
    ) end,
    case when c.ok then s.low_variants end,
    case when c.ok then s.out_variants end
  from can_stock as c
  cross join public.stock_summary() as s;
$$;
revoke execute on function public.dashboard_kpis() from public, anon;
grant execute on function public.dashboard_kpis() to authenticated;
-- 2. What the stock on hand cost. Null for a caller without products.cost.view or without stock access.
create or replace function public.stock_cost_value()
returns numeric
language plpgsql
stable
security definer
set search_path = ''
as $$
begin
  if not public.has_permission('products.cost.view')
     or not (public.has_permission('stock.view') or public.has_permission('stock.manage')) then
    return null;
  end if;
  return (
    select coalesce(sum(l.quantity * v.buy_price), 0)
      from public.stock_levels as l
      join public.product_variants as v on v.id = l.variant_id
      join public.products as p on p.id = v.product_id
      join public.locations as loc on loc.id = l.location_id
     where l.tenant_id = public.current_tenant_id()
       and public.has_location_access(l.location_id)
       and v.is_active and p.is_active and loc.is_active
  );
end;
$$;
revoke execute on function public.stock_cost_value() from public, anon;
grant execute on function public.stock_cost_value() to authenticated;
-- 3. Stock coming in and going out per month, valued at the current selling price. Transfers between locations are left
--    out because they are not stock entering or leaving the business. Months with no movement come back as zero.
create or replace function public.stock_movement_series(p_months int default 12)
returns table (month date, stock_in numeric, stock_out numeric)
language sql
stable
set search_path = ''
as $$
  with bounds as (
    select greatest(1, least(coalesce(p_months, 12), 24)) as n
  ),
  months as (
    select (date_trunc('month', now()) - make_interval(months => g))::date as month
      from bounds as b, generate_series(0, b.n - 1) as g
  ),
  moved as (
    select date_trunc('month', m.created_at)::date as month,
           sum(greatest(m.change, 0) * v.selling_price) as stock_in,
           sum(greatest(-m.change, 0) * v.selling_price) as stock_out
      from public.stock_movements as m
      join public.product_variants as v on v.id = m.variant_id
     where m.reason not in ('transfer_in', 'transfer_out')
       and m.created_at >= date_trunc('month', now()) - make_interval(months => (select n - 1 from bounds))
     group by 1
  )
  select mo.month, coalesce(d.stock_in, 0), coalesce(d.stock_out, 0)
    from months as mo
    left join moved as d on d.month = mo.month
   order by mo.month;
$$;
revoke execute on function public.stock_movement_series(int) from public, anon;
grant execute on function public.stock_movement_series(int) to authenticated;
-- 4. The latest stock changes, newest first.
create or replace function public.recent_stock_activity(p_limit int default 8)
returns table (
  id uuid,
  created_at timestamptz,
  reason text,
  change numeric,
  quantity_after numeric,
  product_name text,
  variant_name text,
  unit_symbol text,
  location_name text,
  note text
)
language sql
stable
set search_path = ''
as $$
  select m.id, m.created_at, m.reason, m.change, m.quantity_after, p.name, v.name, u.symbol, loc.name, m.note
    from public.stock_movements as m
    join public.product_variants as v on v.id = m.variant_id
    join public.products as p on p.id = v.product_id
    join public.product_units as u on u.id = v.unit_id
    join public.locations as loc on loc.id = m.location_id
   order by m.created_at desc, m.id
   limit greatest(1, least(coalesce(p_limit, 8), 50));
$$;
revoke execute on function public.recent_stock_activity(int) from public, anon;
grant execute on function public.recent_stock_activity(int) to authenticated;
