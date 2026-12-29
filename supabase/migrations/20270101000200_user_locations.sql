-- Foundation part 3: which stores and warehouses a person may see and change.
-- Depends on 20261230000000_locations_and_stock.sql (locations) and 20261227000000_tenants_roles_users.sql (users).
--
-- A user has one tenant and one role (users). all_locations true means every location of the tenant, which is what
-- every existing user keeps. When it is false, the user_locations rows say which locations apply.
-- Clients cannot write user_locations. set_user_locations is the only writer and it checks the caller.

alter table public.users add column all_locations boolean not null default true;
-- Lets a composite foreign key point at (tenant_id, id), so a membership row can only name its own tenant's user.
alter table public.users add constraint users_tenant_id_id_key unique (tenant_id, id);

create table public.user_locations (
  tenant_id uuid not null references public.tenants (id) on delete cascade,
  user_id uuid not null,
  location_id uuid not null,
  created_at timestamptz not null default now(),
  primary key (user_id, location_id),
  foreign key (tenant_id, user_id) references public.users (tenant_id, id) on delete cascade,
  foreign key (tenant_id, location_id) references public.locations (tenant_id, id) on delete cascade
);
create index user_locations_tenant_id_idx on public.user_locations (tenant_id);
create index user_locations_location_id_idx on public.user_locations (location_id);

alter table public.user_locations enable row level security;
revoke all on public.user_locations from anon, authenticated;
grant select on public.user_locations to authenticated;

create policy user_locations_tenant_guard on public.user_locations
  as restrictive for all to anon, authenticated
  using (tenant_id = (select public.current_tenant_id()))
  with check (tenant_id = (select public.current_tenant_id()));
create policy user_locations_read on public.user_locations for select to authenticated
  using (user_id = auth.uid() or (select public.has_permission('users.manage')));

-- Does this user hold access to this location right now? False for unknown or disabled users, suspended tenants,
-- and locations of another tenant. Internal: clients call has_location_access(), which asks about themselves.
create or replace function public.user_has_location_access(p_user uuid, p_location uuid)
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select exists (
    select 1
      from public.users as u
      join public.tenants as t on t.id = u.tenant_id and t.status = 'active'
      join public.locations as l on l.id = p_location and l.tenant_id = u.tenant_id
     where u.id = p_user
       and u.enabled
       and (u.all_locations or exists (
             select 1 from public.user_locations as ul
              where ul.user_id = u.id and ul.location_id = l.id))
  );
$$;
revoke execute on function public.user_has_location_access(uuid, uuid) from public, anon, authenticated;

create or replace function public.has_location_access(p_location uuid)
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select public.user_has_location_access(auth.uid(), p_location);
$$;
revoke execute on function public.has_location_access(uuid) from public;
grant execute on function public.has_location_access(uuid) to anon, authenticated;

-- Sets which locations a person may use. p_all_locations null or true means every location, and p_location_ids is then
-- ignored. Only someone with users.manage may call it, and only for a person whose role they fully hold.
create or replace function public.set_user_locations(
  p_user_id uuid,
  p_all_locations boolean,
  p_location_ids uuid[]
)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_tenant uuid := public.current_tenant_id();
  v_role uuid;
begin
  if not public.has_permission('users.manage') then
    raise exception 'You are not allowed to change people.';
  end if;
  if p_user_id = auth.uid() then
    raise exception 'You cannot change your own locations.';
  end if;
  select u.role_id
    into v_role
    from public.users as u
   where u.id = p_user_id and u.tenant_id = v_tenant;
  if v_role is null then
    raise exception 'That user no longer exists.';
  end if;
  if not public.holds_all_permissions_of(auth.uid(), v_role) then
    raise exception 'You can only change people whose role has no more access than yours.';
  end if;
  update public.users as u
     set all_locations = coalesce(p_all_locations, true)
   where u.id = p_user_id;
  delete from public.user_locations as ul where ul.user_id = p_user_id;
  if not coalesce(p_all_locations, true) then
    -- A location of another tenant fails the composite foreign key with 23503.
    insert into public.user_locations (tenant_id, user_id, location_id)
    select distinct v_tenant, p_user_id, l
      from unnest(coalesce(p_location_ids, '{}'::uuid[])) as l
     where l is not null;
  end if;
end;
$$;
revoke execute on function public.set_user_locations(uuid, boolean, uuid[]) from public, anon;
grant execute on function public.set_user_locations(uuid, boolean, uuid[]) to authenticated;
