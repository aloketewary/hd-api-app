-- Bill formats per location. A store can print on a thermal roll, a dot matrix or a laser printer, and some stores have more
-- than one, so each location lists the formats its people may choose from and which one is the default.
-- The formats themselves (paper size, layout) live in the app. The database keeps their ids, so a new format needs no migration.
-- The app ignores an id it does not know and falls back to 'a4-classic'.
-- Depends on 20261230000000_locations_and_stock.sql and 20270111000000_bill_prefix.sql.
-- 1. The columns. Existing locations keep what the app offered before: an A4 invoice and an 80 mm receipt, A4 first.
alter table public.locations add column bill_formats text[] not null default array['a4-classic', 'thermal-80'];
alter table public.locations add column default_bill_format text not null default 'a4-classic';
alter table public.locations add constraint locations_bill_formats_shape check (
  cardinality(bill_formats) between 1 and 8
  and array_to_string(bill_formats, ',') ~ '^[a-z0-9-]{1,40}(,[a-z0-9-]{1,40})*$'
);
alter table public.locations add constraint locations_default_bill_format_listed check (default_bill_format = any (bill_formats));
-- 2. Clients do not write the columns straight to the table. They go through set_location_bill_formats, which checks them.
-- The trigger runs as the caller, so inside the definer function below current_user is the table owner and passes.
create or replace function public.guard_location_bill_formats()
returns trigger
language plpgsql
set search_path = ''
as $$
begin
  if current_user in ('authenticated', 'anon')
     and (new.bill_formats is distinct from old.bill_formats or new.default_bill_format is distinct from old.default_bill_format) then
    raise exception 'Bill formats are changed in Settings.' using errcode = 'P0001';
  end if;
  return new;
end;
$$;
revoke execute on function public.guard_location_bill_formats() from public, anon, authenticated;
create trigger locations_guard_bill_formats
  before update on public.locations
  for each row execute function public.guard_location_bill_formats();
-- 3. Set a location's formats. Needs settings.manage, like the rest of the Settings page.
create or replace function public.set_location_bill_formats(p_location_id uuid, p_formats text[], p_default text)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_tenant uuid := public.current_tenant_id();
  v_formats text[];
  v_default text := btrim(coalesce(p_default, ''));
begin
  if v_tenant is null or not public.has_permission('settings.manage') then
    raise exception 'permission denied' using errcode = '42501';
  end if;
  if not exists (select 1 from public.locations as l where l.id = p_location_id and l.tenant_id = v_tenant) then
    raise exception 'That location was not found.' using errcode = 'P0001';
  end if;
  -- Trim and drop repeats, keeping the order the person chose.
  select coalesce(array_agg(f order by n), '{}') into v_formats
    from (select btrim(x) as f, min(o) as n from unnest(coalesce(p_formats, '{}')) with ordinality as t (x, o) group by btrim(x)) as s
   where f <> '';
  if cardinality(v_formats) = 0 then
    raise exception 'Choose at least one bill format.' using errcode = 'P0001';
  end if;
  if cardinality(v_formats) > 8 or array_to_string(v_formats, ',') !~ '^[a-z0-9-]{1,40}(,[a-z0-9-]{1,40})*$' then
    raise exception 'Those bill formats are not allowed.' using errcode = 'P0001';
  end if;
  if not (v_default = any (v_formats)) then
    raise exception 'The default format must be one of the chosen formats.' using errcode = 'P0001';
  end if;
  update public.locations as l set bill_formats = v_formats, default_bill_format = v_default
   where l.id = p_location_id and l.tenant_id = v_tenant;
end;
$$;
revoke execute on function public.set_location_bill_formats(uuid, text[], text) from public, anon;
grant execute on function public.set_location_bill_formats(uuid, text[], text) to authenticated;
