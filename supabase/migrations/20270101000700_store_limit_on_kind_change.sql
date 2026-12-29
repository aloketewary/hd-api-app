-- Foundation part 8: the store limit also applies when an existing location's kind changes to store.
-- Depends on 20270101000100_plan_limits.sql, which added keep_store_limit.
--
-- 20270101000100 checks max_stores on insert only. Clients can update locations.kind (20261230000000_locations_and_stock.sql
-- grants update on locations), so a warehouse could be edited into a store past the plan limit. This migration also checks
-- an update that changes kind to store. Warehouses still do not count.

drop trigger locations_keep_store_limit on public.locations;

-- Same body as before, with the check also run when kind changes to store. Grants on the function are kept.
create or replace function public.keep_store_limit()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_max integer;
begin
  if new.kind = 'store' and (tg_op = 'INSERT' or old.kind is distinct from new.kind) then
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

create trigger locations_keep_store_limit
  before insert or update of kind on public.locations
  for each row execute function public.keep_store_limit();
