-- Foundation part 2: plan limits on users and stores.
-- Depends on 20261228000000_subscriptions.sql (plans, tenant_subscriptions) and 20261227000000_tenants_roles_users.sql.
--
-- max_users counts every users row of the workspace, disabled ones included. It matches the user_count the platform
-- dashboard shows. max_stores counts locations of kind 'store', active or not, so a deactivated store cannot be swapped
-- for a new one. Warehouses are not counted. A null limit means unlimited. A workspace with no subscription row has no
-- limit; that only happens while the tenant seed triggers are running.

alter table public.plans add column max_stores integer;
alter table public.plans add constraint plans_max_stores_positive check (max_stores is null or max_stores > 0);

update public.plans set max_stores = 1 where code = 'trial';
update public.plans set max_stores = 5 where code = 'standard';
-- 'unlimited' keeps max_stores null.

-- The create-user path asks this before it sends an invitation. The same limit is enforced again by the trigger below.
create or replace function public.member_request_problem(p_actor uuid, p_role_id uuid)
returns text
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  v_tenant uuid;
  v_max integer;
begin
  select u.tenant_id
    into v_tenant
    from public.users as u
    join public.tenants as t on t.id = u.tenant_id and t.status = 'active'
   where u.id = p_actor and u.enabled;
  if v_tenant is null or not public.user_has_permission(p_actor, 'users.manage') then
    return 'You are not allowed to add users.';
  end if;
  if not exists (select 1 from public.roles as r where r.id = p_role_id and r.tenant_id = v_tenant) then
    return 'Choose a valid role.';
  end if;
  if not public.holds_all_permissions_of(p_actor, p_role_id) then
    return 'You can only give a role that has no more access than your own.';
  end if;
  select p.max_users
    into v_max
    from public.tenant_subscriptions as s
    join public.plans as p on p.code = s.plan_code
   where s.tenant_id = v_tenant;
  if v_max is not null and (select count(*) from public.users as u where u.tenant_id = v_tenant) >= v_max then
    return format('This workspace has reached its plan limit of %s users. Ask the platform admin to change the plan.', v_max);
  end if;
  return null;
end;
$$;
revoke execute on function public.member_request_problem(uuid, uuid) from public, anon, authenticated;

-- Authoritative user limit. Runs on every insert into users, so it also covers the race between two invitations.
-- The tenant row is locked first, so concurrent inserts for one workspace are counted one at a time.
create or replace function public.keep_user_limit()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_max integer;
begin
  perform 1 from public.tenants as t where t.id = new.tenant_id for update;
  select p.max_users
    into v_max
    from public.tenant_subscriptions as s
    join public.plans as p on p.code = s.plan_code
   where s.tenant_id = new.tenant_id;
  if v_max is not null and (select count(*) from public.users as u where u.tenant_id = new.tenant_id) >= v_max then
    raise exception 'This workspace has reached its plan limit of % users. Ask the platform admin to change the plan.', v_max;
  end if;
  return new;
end;
$$;
revoke execute on function public.keep_user_limit() from public, anon, authenticated;

create trigger users_keep_user_limit
  before insert on public.users
  for each row execute function public.keep_user_limit();

-- Authoritative store limit. Only stores count, so warehouses can always be added.
create or replace function public.keep_store_limit()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_max integer;
begin
  if new.kind = 'store' then
    perform 1 from public.tenants as t where t.id = new.tenant_id for update;
    select p.max_stores
      into v_max
      from public.tenant_subscriptions as s
      join public.plans as p on p.code = s.plan_code
     where s.tenant_id = new.tenant_id;
    if v_max is not null
       and (select count(*) from public.locations as l where l.tenant_id = new.tenant_id and l.kind = 'store') >= v_max then
      raise exception 'Your plan allows % store(s). Ask the platform admin to change the plan.', v_max;
    end if;
  end if;
  return new;
end;
$$;
revoke execute on function public.keep_store_limit() from public, anon, authenticated;

create trigger locations_keep_store_limit
  before insert on public.locations
  for each row execute function public.keep_store_limit();
