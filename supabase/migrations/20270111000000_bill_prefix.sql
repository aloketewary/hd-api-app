-- A location's bill number prefix can be set by the shop. The prefix is stored on the location. Until now it was worked out
-- from the location's name the first time a bill was made, and could not be changed.
-- Numbers already issued never change. A change applies to a financial year's series only while that series has issued nothing;
-- otherwise it starts with the next financial year, so one series never mixes two prefixes.

-- 1. The column. One to six capital letters or digits, unique within a workspace.
alter table public.locations add column bill_prefix text;
alter table public.locations add constraint locations_bill_prefix_format check (bill_prefix is null or bill_prefix ~ '^[A-Z0-9]{1,6}$');
create unique index locations_bill_prefix_idx on public.locations (tenant_id, bill_prefix) where bill_prefix is not null;

-- Locations that already issued numbers keep the prefix they use now (the latest financial year's invoice series).
update public.locations as l
   set bill_prefix = (
     select s.prefix from public.invoice_series as s
      where s.location_id = l.id and s.doc_type = 'invoice'
      order by s.financial_year desc limit 1)
 where l.bill_prefix is null;

-- 2. Clients may not write the prefix straight to the table. They go through set_location_bill_prefix, which also checks it.
-- The trigger runs as the caller, so inside the definer functions below current_user is the table owner and passes.
create or replace function public.guard_location_bill_prefix()
returns trigger
language plpgsql
set search_path = ''
as $$
begin
  if current_user in ('authenticated', 'anon')
     and ((tg_op = 'INSERT' and new.bill_prefix is not null) or (tg_op = 'UPDATE' and new.bill_prefix is distinct from old.bill_prefix)) then
    raise exception 'The bill prefix is changed from the Locations page.' using errcode = 'P0001';
  end if;
  return new;
end;
$$;
revoke execute on function public.guard_location_bill_prefix() from public, anon, authenticated;
create trigger locations_guard_bill_prefix
  before insert or update on public.locations
  for each row execute function public.guard_location_bill_prefix();

-- 3. A new series takes the location's prefix. A location with none gets one worked out from its name, and keeps it.
create or replace function public.take_document_number(p_tenant uuid, p_location uuid, p_fy text, p_doc_type text)
returns text
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_base text;
  v_prefix text;
  v_try int := 0;
  v_n bigint;
begin
  if not exists (
    select 1 from public.invoice_series as s
     where s.tenant_id = p_tenant and s.location_id = p_location and s.financial_year = p_fy and s.doc_type = p_doc_type
  ) then
    select l.bill_prefix into v_prefix from public.locations as l where l.id = p_location and l.tenant_id = p_tenant;
    if v_prefix is null then
      select coalesce(nullif(upper(string_agg(left(w, 1), '')), ''), 'INV')
        into v_base
        from regexp_split_to_table((select l.name from public.locations as l where l.id = p_location), '[^A-Za-z0-9]+') as w
       where w <> '';
      v_base := left(v_base, 4);
      v_prefix := v_base;
      while exists (
        select 1 from public.invoice_series as s
         where s.tenant_id = p_tenant and s.financial_year = p_fy and s.doc_type = p_doc_type and s.prefix = v_prefix
      ) or exists (
        select 1 from public.locations as l where l.tenant_id = p_tenant and l.bill_prefix = v_prefix and l.id <> p_location
      ) loop
        v_try := v_try + 1;
        v_prefix := v_base || v_try::text;
      end loop;
      update public.locations as l set bill_prefix = v_prefix where l.id = p_location and l.tenant_id = p_tenant;
    end if;
    insert into public.invoice_series (tenant_id, location_id, financial_year, doc_type, prefix)
    values (p_tenant, p_location, p_fy, p_doc_type, v_prefix)
    on conflict do nothing;
  end if;
  update public.invoice_series as s
     set next_number = s.next_number + 1
   where s.tenant_id = p_tenant and s.location_id = p_location and s.financial_year = p_fy and s.doc_type = p_doc_type
  returning s.prefix, s.next_number - 1 into v_prefix, v_n;
  return (case when p_doc_type = 'quote' then 'Q' else '' end) || v_prefix || '/' || p_fy || '/' || lpad(v_n::text, 5, '0');
end;
$$;
revoke execute on function public.take_document_number(uuid, uuid, text, text) from public, anon, authenticated;

-- 4. Change a location's prefix. Returns the prefix and whether numbers made from now on already use it.
create or replace function public.set_location_bill_prefix(p_location_id uuid, p_prefix text)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_tenant uuid := public.current_tenant_id();
  v_prefix text := upper(btrim(coalesce(p_prefix, '')));
  v_fy text;
  v_pending boolean;
begin
  if v_tenant is null or not public.has_permission('locations.manage') then
    raise exception 'permission denied' using errcode = '42501';
  end if;
  if not exists (select 1 from public.locations as l where l.id = p_location_id and l.tenant_id = v_tenant) then
    raise exception 'That location was not found.' using errcode = 'P0001';
  end if;
  if v_prefix !~ '^[A-Z0-9]{1,6}$' then
    raise exception 'A prefix is 1 to 6 letters or digits, for example MS.' using errcode = 'P0001';
  end if;
  if exists (select 1 from public.locations as l where l.tenant_id = v_tenant and l.id <> p_location_id and l.bill_prefix = v_prefix)
     or exists (select 1 from public.invoice_series as s where s.tenant_id = v_tenant and s.location_id <> p_location_id and s.prefix = v_prefix) then
    raise exception 'Another location already uses the prefix %.', v_prefix using errcode = 'P0001';
  end if;
  update public.locations as l set bill_prefix = v_prefix where l.id = p_location_id;
  -- A series that has issued nothing yet can switch now.
  update public.invoice_series as s set prefix = v_prefix
   where s.tenant_id = v_tenant and s.location_id = p_location_id and s.next_number = 1 and s.prefix <> v_prefix;
  select max(s.financial_year) into v_fy from public.invoice_series as s where s.tenant_id = v_tenant and s.location_id = p_location_id;
  select exists (
    select 1 from public.invoice_series as s
     where s.tenant_id = v_tenant and s.location_id = p_location_id and s.financial_year = v_fy and s.prefix <> v_prefix
  ) into v_pending;
  return jsonb_build_object('prefix', v_prefix, 'startsNextYear', coalesce(v_pending, false));
end;
$$;
revoke execute on function public.set_location_bill_prefix(uuid, text) from public, anon;
grant execute on function public.set_location_bill_prefix(uuid, text) to authenticated;
