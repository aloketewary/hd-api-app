-- A monthly sales target for the workspace, and how far this month's sales are towards it (the dashboard gauge).
-- Set from Workspace > Billing with settings.manage. Depends on 20270107000000_billing_settings.sql.
alter table public.tenants add column monthly_sales_target numeric(14, 2);
alter table public.tenants add constraint tenants_sales_target_not_negative check (monthly_sales_target is null or monthly_sales_target >= 0);

-- 1. Billing settings carry the target. Their types change, so the old functions are dropped and made again.
drop function public.get_billing_settings();
create or replace function public.get_billing_settings()
returns table (gstin text, fy_start_month int, timezone text, monthly_sales_target numeric)
language plpgsql
stable
security definer
set search_path = ''
as $$
begin
  if not public.has_permission('settings.manage') then
    raise exception 'You are not allowed to change settings.';
  end if;
  return query
    select t.gstin, t.fy_start_month::int, t.timezone, t.monthly_sales_target
      from public.tenants as t
     where t.id = public.current_tenant_id();
end;
$$;
revoke execute on function public.get_billing_settings() from public, anon;
grant execute on function public.get_billing_settings() to authenticated;

drop function public.save_billing_settings(text, int, text);
create or replace function public.save_billing_settings(
  p_gstin text, p_fy_start_month int, p_timezone text, p_monthly_sales_target numeric default null)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_gstin text := nullif(upper(btrim(coalesce(p_gstin, ''))), '');
  v_tz text := btrim(coalesce(p_timezone, ''));
begin
  if not public.has_permission('settings.manage') then
    raise exception 'You are not allowed to change settings.';
  end if;
  if v_gstin is not null and v_gstin !~ '^[0-9]{2}[A-Z]{5}[0-9]{4}[A-Z][1-9A-Z]Z[0-9A-Z]$' then
    raise exception 'A GSTIN has 15 letters and digits, for example 27AAPFU0939F1ZV.';
  end if;
  if p_fy_start_month is null or p_fy_start_month not between 1 and 12 then
    raise exception 'Choose the month your financial year starts, from 1 to 12.';
  end if;
  if v_tz = '' or not exists (select 1 from pg_catalog.pg_timezone_names as z where z.name = v_tz) then
    raise exception 'Choose a time zone from the list, for example Asia/Kolkata.';
  end if;
  -- Blank or 0 means no target.
  if p_monthly_sales_target is not null and (p_monthly_sales_target < 0 or p_monthly_sales_target > 9999999999999.99) then
    raise exception 'The monthly sales target must be 0 or more, and under 10,000,000,000,000.';
  end if;
  update public.tenants as t
     set gstin = v_gstin, fy_start_month = p_fy_start_month, timezone = v_tz,
         monthly_sales_target = case when coalesce(p_monthly_sales_target, 0) = 0 then null else round(p_monthly_sales_target, 2) end
   where t.id = public.current_tenant_id();
end;
$$;
revoke execute on function public.save_billing_settings(text, int, text, numeric) from public, anon;
grant execute on function public.save_billing_settings(text, int, text, numeric) to authenticated;

-- 2. The target, for people who can see the whole workspace's sales. A person limited to some locations sees only those
--    locations' bills, so a workspace-wide target would mislead them: they get null.
create or replace function public.workspace_sales_target()
returns numeric
language sql
stable
security definer
set search_path = ''
as $$
  select t.monthly_sales_target
    from public.tenants as t
    join public.users as u on u.tenant_id = t.id
   where u.id = auth.uid()
     and u.enabled
     and u.all_locations
     and (public.has_permission('bills.view') or public.has_permission('bills.create') or public.has_permission('bills.void'));
$$;
revoke execute on function public.workspace_sales_target() from public, anon;
grant execute on function public.workspace_sales_target() to authenticated;

-- 3. This month's sales (bills that are not void, in the workspace time zone) next to the target.
create or replace function public.sales_target_progress()
returns table (target numeric, sales_month numeric, day_of_month int, days_in_month int)
language sql
stable
set search_path = ''
as $$
  with tz as (select coalesce(public.current_tenant_timezone(), 'UTC') as name),
  today as (select (now() at time zone tz.name)::date as d, tz.name from tz)
  select public.workspace_sales_target(),
         coalesce((select sum(b.grand_total) from public.bills as b
                    where b.status = 'final'
                      and date_trunc('month', b.created_at at time zone t.name) = date_trunc('month', t.d::timestamp)), 0),
         extract(day from t.d)::int,
         extract(day from (date_trunc('month', t.d::timestamp) + interval '1 month' - interval '1 day'))::int
    from today as t;
$$;
revoke execute on function public.sales_target_progress() from public, anon;
grant execute on function public.sales_target_progress() to authenticated;
