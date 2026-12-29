-- Billing slice 3: the numbers the dashboard shows about sales. See billing_design.md.
-- Depends on 20270104000000_bills.sql.
--
-- These run with the caller's rights (no security definer), so row level security limits them to the bills the person may
-- read at the locations they may use. Void bills are never counted. "Today" and the day of each bill follow the
-- workspace time zone. Revenue means price after discount, before tax.
create or replace function public.sales_summary()
returns table (
  bills_today bigint,
  sales_today numeric,
  collected_today numeric,
  sales_yesterday numeric,
  credit_outstanding numeric
)
language sql
stable
set search_path = ''
as $$
  with tz as (select coalesce(public.current_tenant_timezone(), 'UTC') as name),
  today as (select (now() at time zone tz.name)::date as d from tz)
  select
    count(*) filter (where b.status = 'final' and (b.created_at at time zone tz.name)::date = t.d),
    coalesce(sum(b.grand_total) filter (where b.status = 'final' and (b.created_at at time zone tz.name)::date = t.d), 0),
    coalesce(sum(b.paid_total) filter (where b.status = 'final' and (b.created_at at time zone tz.name)::date = t.d), 0),
    coalesce(sum(b.grand_total) filter (where b.status = 'final' and (b.created_at at time zone tz.name)::date = t.d - 1), 0),
    coalesce(sum(b.balance) filter (where b.status = 'final'), 0)
  from public.bills as b
  cross join tz
  cross join today as t;
$$;
revoke execute on function public.sales_summary() from public, anon;
grant execute on function public.sales_summary() to authenticated;
-- Sales per day for the last p_days days (1 to 90), today last. Days with no bills come back as zero.
create or replace function public.sales_series(p_days int default 14)
returns table (day date, sales numeric, bills bigint)
language sql
stable
set search_path = ''
as $$
  with tz as (select coalesce(public.current_tenant_timezone(), 'UTC') as name),
  bounds as (select greatest(1, least(coalesce(p_days, 14), 90)) as n),
  days as (
    select ((now() at time zone tz.name)::date - g) as day
      from tz, bounds, generate_series(0, (select n - 1 from bounds)) as g
  ),
  sold as (
    select (b.created_at at time zone tz.name)::date as day, sum(b.grand_total) as sales, count(*) as bills
      from public.bills as b
      cross join tz
     where b.status = 'final'
       and (b.created_at at time zone tz.name)::date >= (now() at time zone tz.name)::date - ((select n from bounds) - 1)
     group by 1
  )
  select d.day, coalesce(s.sales, 0), coalesce(s.bills, 0)
    from days as d
    left join sold as s on s.day = d.day
   order by d.day;
$$;
revoke execute on function public.sales_series(int) from public, anon;
grant execute on function public.sales_series(int) to authenticated;
-- The best sellers of the last p_days days (1 to 365) by revenue. The name is the one on the latest bill.
create or replace function public.top_products(p_days int default 30, p_limit int default 5)
returns table (
  variant_id uuid,
  product_name text,
  variant_name text,
  unit_symbol text,
  quantity numeric,
  revenue numeric,
  bills bigint
)
language sql
stable
set search_path = ''
as $$
  with tz as (select coalesce(public.current_tenant_timezone(), 'UTC') as name)
  select i.variant_id,
         (array_agg(i.product_name order by b.created_at desc))[1],
         (array_agg(i.variant_name order by b.created_at desc))[1],
         (array_agg(i.unit_symbol order by b.created_at desc))[1],
         sum(i.quantity),
         sum(i.line_gross - i.line_discount),
         count(distinct b.id)
    from public.bill_items as i
    join public.bills as b on b.id = i.bill_id
    cross join tz
   where b.status = 'final'
     and (b.created_at at time zone tz.name)::date >=
         (now() at time zone tz.name)::date - (greatest(1, least(coalesce(p_days, 30), 365)) - 1)
   group by i.variant_id
   order by sum(i.line_gross - i.line_discount) desc, 2, i.variant_id
   limit greatest(1, least(coalesce(p_limit, 5), 20));
$$;
revoke execute on function public.top_products(int, int) from public, anon;
grant execute on function public.top_products(int, int) to authenticated;
