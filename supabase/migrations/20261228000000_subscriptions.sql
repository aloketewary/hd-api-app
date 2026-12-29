-- Fresh schema, part 5: plans and tenant subscriptions, for the platform dashboard.
-- Depends on 20261227000000_tenants_roles_users.sql (tenants, is_platform_admin).
--
-- This records which plan each workspace is on and its state. It does not bill anyone and it does not stop a
-- workspace from going over its user limit; the platform admin reads the numbers and acts on them.
-- Tenants cannot read these tables. Only the platform_* functions below reach them, and each one checks
-- is_platform_admin().
--
-- Plans: max_users null means unlimited. Edit the seeded rows (or add rows) in SQL to change the catalog.
create table public.plans (
  code text primary key,
  name text not null,
  max_users integer,
  sort_order integer not null default 0,
  is_active boolean not null default true,
  constraint plans_code_format check (code ~ '^[a-z][a-z0-9_]{1,29}$'),
  constraint plans_name_length check (char_length(btrim(name)) between 1 and 80),
  constraint plans_max_users_positive check (max_users is null or max_users > 0)
);
alter table public.plans enable row level security;
revoke all on public.plans from anon, authenticated;
insert into public.plans (code, name, max_users, sort_order) values
  ('trial', 'Trial', 5, 0),
  ('standard', 'Standard', 25, 10),
  ('unlimited', 'Unlimited', null, 20);
-- One row per tenant. A new tenant starts on the trial plan for 14 days.
create table public.tenant_subscriptions (
  tenant_id uuid primary key references public.tenants (id) on delete cascade,
  plan_code text not null references public.plans (code),
  status text not null default 'trialing',
  trial_ends_at timestamptz,
  current_period_end timestamptz,
  notes text,
  updated_at timestamptz not null default now(),
  constraint tenant_subscriptions_status_known check (status in ('trialing', 'active', 'past_due', 'canceled')),
  constraint tenant_subscriptions_notes_length check (notes is null or char_length(notes) <= 500)
);
alter table public.tenant_subscriptions enable row level security;
revoke all on public.tenant_subscriptions from anon, authenticated;
create or replace function public.seed_tenant_subscription()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  insert into public.tenant_subscriptions (tenant_id, plan_code, status, trial_ends_at)
  values (new.id, 'trial', 'trialing', now() + interval '14 days');
  return new;
end;
$$;
revoke execute on function public.seed_tenant_subscription() from public, anon, authenticated;
create trigger tenants_seed_subscription
  after insert on public.tenants
  for each row execute function public.seed_tenant_subscription();
-- Tenants that exist before this migration get the same starting point.
insert into public.tenant_subscriptions (tenant_id, plan_code, status, trial_ends_at)
select t.id, 'trial', 'trialing', now() + interval '14 days'
  from public.tenants as t
 where not exists (select 1 from public.tenant_subscriptions as s where s.tenant_id = t.id);
-- Platform dashboard: the plan catalog with how many workspaces are on each plan.
create or replace function public.platform_list_plans()
returns table (
  code text,
  name text,
  max_users integer,
  is_active boolean,
  subscriber_count bigint
)
language plpgsql
stable
security definer
set search_path = ''
as $$
begin
  if not public.is_platform_admin() then
    raise exception 'not allowed';
  end if;
  return query
    select p.code, p.name, p.max_users, p.is_active,
           (select count(*) from public.tenant_subscriptions as s where s.plan_code = p.code)
      from public.plans as p
     order by p.sort_order, p.code;
end;
$$;
revoke execute on function public.platform_list_plans() from public, anon;
grant execute on function public.platform_list_plans() to authenticated;
-- Platform dashboard: every workspace with its plan, state and user count against the plan limit.
create or replace function public.platform_list_subscriptions()
returns table (
  slug text,
  name text,
  tenant_status text,
  plan_code text,
  plan_name text,
  max_users integer,
  user_count bigint,
  status text,
  trial_ends_at timestamptz,
  current_period_end timestamptz,
  notes text,
  updated_at timestamptz
)
language plpgsql
stable
security definer
set search_path = ''
as $$
begin
  if not public.is_platform_admin() then
    raise exception 'not allowed';
  end if;
  return query
    select t.slug, t.name, t.status, s.plan_code, p.name, p.max_users,
           (select count(*) from public.users as u where u.tenant_id = t.id),
           s.status, s.trial_ends_at, s.current_period_end, s.notes, s.updated_at
      from public.tenants as t
      join public.tenant_subscriptions as s on s.tenant_id = t.id
      join public.plans as p on p.code = s.plan_code
     order by t.created_at desc;
end;
$$;
revoke execute on function public.platform_list_subscriptions() from public, anon;
grant execute on function public.platform_list_subscriptions() to authenticated;
-- Change a workspace's plan and state. A retired (inactive) plan cannot be picked for a new assignment, but a
-- workspace already on one may keep it while other fields change.
create or replace function public.platform_set_subscription(
  p_slug text,
  p_plan_code text,
  p_status text,
  p_trial_ends_at timestamptz,
  p_current_period_end timestamptz,
  p_notes text
)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_tenant uuid;
  v_current_plan text;
begin
  if not public.is_platform_admin() then
    raise exception 'not allowed';
  end if;
  if p_status not in ('trialing', 'active', 'past_due', 'canceled') then
    raise exception 'unknown status';
  end if;
  select t.id into v_tenant from public.tenants as t where t.slug = lower(btrim(p_slug));
  if v_tenant is null then
    raise exception 'workspace not found';
  end if;
  if not exists (select 1 from public.plans as p where p.code = p_plan_code) then
    raise exception 'unknown plan';
  end if;
  select s.plan_code into v_current_plan from public.tenant_subscriptions as s where s.tenant_id = v_tenant;
  if p_plan_code is distinct from v_current_plan
     and not exists (select 1 from public.plans as p where p.code = p_plan_code and p.is_active) then
    raise exception 'plan is retired';
  end if;
  insert into public.tenant_subscriptions (tenant_id, plan_code, status, trial_ends_at, current_period_end, notes, updated_at)
  values (v_tenant, p_plan_code, p_status, p_trial_ends_at, p_current_period_end, nullif(btrim(p_notes), ''), now())
  on conflict (tenant_id) do update
    set plan_code = excluded.plan_code,
        status = excluded.status,
        trial_ends_at = excluded.trial_ends_at,
        current_period_end = excluded.current_period_end,
        notes = excluded.notes,
        updated_at = excluded.updated_at;
end;
$$;
revoke execute on function public.platform_set_subscription(text, text, text, timestamptz, timestamptz, text) from public, anon;
grant execute on function public.platform_set_subscription(text, text, text, timestamptz, timestamptz, text) to authenticated;
