-- Fresh schema, part 8: a person edits their own name.
-- The users update policy refuses your own row (nobody changes their own role or disables themselves), so the name
-- goes through this function. It touches full_name only. Password changes use Supabase Auth, not this database.
create or replace function public.update_my_profile(p_full_name text)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_name text := btrim(coalesce(p_full_name, ''));
begin
  if auth.uid() is null or (select public.current_tenant_id()) is null then
    raise exception 'Your account is not active.';
  end if;
  if char_length(v_name) not between 1 and 200 then
    raise exception 'Enter a name of 1 to 200 characters.';
  end if;
  update public.users set full_name = v_name where id = auth.uid();
end;
$$;
revoke execute on function public.update_my_profile(text) from public, anon;
grant execute on function public.update_my_profile(text) to authenticated;
