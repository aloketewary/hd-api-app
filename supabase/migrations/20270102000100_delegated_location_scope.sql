-- Foundation part 9: a person with location scope cannot widen location access for others.
-- Depends on 20270101000200_user_locations.sql (set_user_locations) and 20261227000000_tenants_roles_users.sql
-- (create_member, member_request_problem).
--
-- Before this, set_user_locations and create_member never checked the caller's own locations. A caller limited to
-- some locations, with users.manage, could give a colleague all locations, or create a person with all locations
-- (the column default). Unscoped callers (all_locations true) keep the behavior they had.

-- 1. Set which locations a person may use. A scoped caller may grant only locations the caller can use, and never
--    all locations.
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
  -- A scoped caller cannot grant all locations, or any location the caller cannot use.
  if not (select u.all_locations from public.users as u where u.id = auth.uid()) then
    if coalesce(p_all_locations, true)
       or exists (
         select 1 from unnest(coalesce(p_location_ids, '{}'::uuid[])) as l
          where l is not null and not public.has_location_access(l)
       ) then
      raise exception 'You can only give access to locations you have.';
    end if;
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

-- 2. Add a person. The new person takes the actor's scope: all locations when the actor has all, otherwise the same
--    locations as the actor. Unscoped actors therefore get all locations, as before.
create or replace function public.create_member(
  p_actor uuid,
  p_user_id uuid,
  p_email text,
  p_full_name text,
  p_role_id uuid
)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_problem text;
begin
  v_problem := public.member_request_problem(p_actor, p_role_id);
  if v_problem is not null then
    raise exception '%', v_problem;
  end if;
  insert into public.users (id, tenant_id, email, full_name, role_id, created_by, all_locations)
  select p_user_id, u.tenant_id, lower(btrim(p_email)), btrim(p_full_name), p_role_id, p_actor, u.all_locations
    from public.users as u
   where u.id = p_actor;
  if not (select u.all_locations from public.users as u where u.id = p_actor) then
    insert into public.user_locations (tenant_id, user_id, location_id)
    select ul.tenant_id, p_user_id, ul.location_id
      from public.user_locations as ul
     where ul.user_id = p_actor;
  end if;
end;
$$;
revoke execute on function public.create_member(uuid, uuid, text, text, uuid) from public, anon, authenticated;
