-- Invite a person with the locations they may use, in one step.
-- Depends on 20270102000100_delegated_location_scope.sql (create_member, which this replaces).
--
-- Before this, create_member always copied the inviter's scope: all locations for an unscoped inviter. Giving a new
-- biller one store therefore took a second call (set_user_locations) after the person already existed, and a failure
-- between the two left them with every location. Now the invitation can name the locations, and the database checks
-- and writes them in the same transaction as the user row.
--
-- p_all_locations null keeps the old behavior (copy the inviter's scope), so existing callers do not change.
-- When it is given:
--   * true  means every location. A scoped inviter cannot grant it.
--   * false means exactly p_location_ids, at least one. A scoped inviter may name only locations they can use.
drop function if exists public.create_member(uuid, uuid, text, text, uuid);
create or replace function public.create_member(
  p_actor uuid,
  p_user_id uuid,
  p_email text,
  p_full_name text,
  p_role_id uuid,
  p_all_locations boolean default null,
  p_location_ids uuid[] default null
)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_problem text;
  v_tenant uuid;
  v_actor_all boolean;
  v_ids uuid[];
begin
  v_problem := public.member_request_problem(p_actor, p_role_id);
  if v_problem is not null then
    raise exception '%', v_problem;
  end if;
  select u.tenant_id, u.all_locations into v_tenant, v_actor_all from public.users as u where u.id = p_actor;
  if p_all_locations is null then
    insert into public.users (id, tenant_id, email, full_name, role_id, created_by, all_locations)
    values (p_user_id, v_tenant, lower(btrim(p_email)), btrim(p_full_name), p_role_id, p_actor, v_actor_all);
    if not v_actor_all then
      insert into public.user_locations (tenant_id, user_id, location_id)
      select ul.tenant_id, p_user_id, ul.location_id
        from public.user_locations as ul
       where ul.user_id = p_actor;
    end if;
    return;
  end if;
  select coalesce(array_agg(distinct l), '{}'::uuid[])
    into v_ids
    from unnest(coalesce(p_location_ids, '{}'::uuid[])) as l
   where l is not null;
  if p_all_locations then
    if not v_actor_all then
      raise exception 'You can only give access to locations you have.';
    end if;
  else
    if coalesce(array_length(v_ids, 1), 0) = 0 then
      raise exception 'Choose at least one location, or give access to all locations.';
    end if;
    if exists (
      select 1 from unnest(v_ids) as l
       where not exists (select 1 from public.locations as lo where lo.id = l and lo.tenant_id = v_tenant)
    ) then
      raise exception 'That location is not in this workspace.';
    end if;
    if not v_actor_all and exists (
      select 1 from unnest(v_ids) as l where not public.user_has_location_access(p_actor, l)
    ) then
      raise exception 'You can only give access to locations you have.';
    end if;
  end if;
  insert into public.users (id, tenant_id, email, full_name, role_id, created_by, all_locations)
  values (p_user_id, v_tenant, lower(btrim(p_email)), btrim(p_full_name), p_role_id, p_actor, p_all_locations);
  if not p_all_locations then
    insert into public.user_locations (tenant_id, user_id, location_id)
    select v_tenant, p_user_id, l from unnest(v_ids) as l;
  end if;
end;
$$;
revoke execute on function public.create_member(uuid, uuid, text, text, uuid, boolean, uuid[]) from public, anon, authenticated;
