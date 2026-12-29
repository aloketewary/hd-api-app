-- Fresh schema, part 6: super admins among the platform admins.
-- Depends on 20261227000000_tenants_roles_users.sql (platform_admins, is_platform_admin).
--
-- Every platform admin can read the platform dashboard. Only a super admin can add or remove platform admins and
-- change who is a super admin. Adding an admin goes through the create-platform-admin Edge Function, because
-- creating an auth account needs the service role key.
--
-- Rules the functions enforce:
--   * nobody changes or removes their own access, so a super admin cannot lock the platform out of its last super admin
--   * removing an admin takes away platform access only. Their sign-in account stays.
-- Everyone who is a platform admin today ran the bootstrap script, so they become super admins.
alter table public.platform_admins
  add column is_super boolean not null default false,
  add column created_by uuid references auth.users (id) on delete set null;
update public.platform_admins set is_super = true;
create or replace function public.is_platform_super()
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select exists (select 1 from public.platform_admins as p where p.user_id = auth.uid() and p.is_super);
$$;
revoke execute on function public.is_platform_super() from public;
grant execute on function public.is_platform_super() to anon, authenticated;
-- Every platform admin may see the list. last_sign_in_at is null until the invited person has signed in once.
create or replace function public.platform_list_admins()
returns table (
  user_id uuid,
  email text,
  is_super boolean,
  is_you boolean,
  created_at timestamptz,
  added_by_email text,
  last_sign_in_at timestamptz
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
    select p.user_id, u.email::text, p.is_super, p.user_id = auth.uid(), p.created_at, b.email::text, u.last_sign_in_at
      from public.platform_admins as p
      join auth.users as u on u.id = p.user_id
      left join auth.users as b on b.id = p.created_by
     order by p.created_at, u.email;
end;
$$;
revoke execute on function public.platform_list_admins() from public, anon;
grant execute on function public.platform_list_admins() to authenticated;
create or replace function public.platform_set_admin_super(p_user_id uuid, p_super boolean)
returns void
language plpgsql
security definer
set search_path = ''
as $$
begin
  if not public.is_platform_admin() then
    raise exception 'not allowed';
  end if;
  if not public.is_platform_super() then
    raise exception 'super admin only';
  end if;
  if p_user_id = auth.uid() then
    raise exception 'cannot change yourself';
  end if;
  update public.platform_admins as p set is_super = coalesce(p_super, false) where p.user_id = p_user_id;
  if not found then
    raise exception 'admin not found';
  end if;
end;
$$;
revoke execute on function public.platform_set_admin_super(uuid, boolean) from public, anon;
grant execute on function public.platform_set_admin_super(uuid, boolean) to authenticated;
create or replace function public.platform_remove_admin(p_user_id uuid)
returns void
language plpgsql
security definer
set search_path = ''
as $$
begin
  if not public.is_platform_admin() then
    raise exception 'not allowed';
  end if;
  if not public.is_platform_super() then
    raise exception 'super admin only';
  end if;
  if p_user_id = auth.uid() then
    raise exception 'cannot change yourself';
  end if;
  delete from public.platform_admins as p where p.user_id = p_user_id;
  if not found then
    raise exception 'admin not found';
  end if;
end;
$$;
revoke execute on function public.platform_remove_admin(uuid) from public, anon;
grant execute on function public.platform_remove_admin(uuid) to authenticated;
