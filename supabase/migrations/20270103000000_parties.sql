-- Billing slice 1: parties (customers, contractors, suppliers). See billing_design.md.
-- Depends on 20261227010000_configs_and_public_api.sql (stamp_audit) and 20270101000000_permissions_and_role_seeds.sql
-- (the parties.manage permission).
--
-- One person can be several kinds: a contractor is often also a customer. Parties are never deleted, only made
-- inactive, because bills will point at them. A walk-in customer needs no party.
-- Read: parties.manage, bills.create or quotes.create. Write: parties.manage, through save_party.
create table public.parties (
  id uuid primary key default gen_random_uuid(),
  tenant_id uuid not null default public.current_tenant_id() references public.tenants (id) on delete cascade,
  name text not null,
  phone text,
  email text,
  gstin text,
  address text,
  city text,
  notes text,
  is_customer boolean not null default true,
  is_contractor boolean not null default false,
  is_supplier boolean not null default false,
  is_active boolean not null default true,
  created_at timestamptz not null default now(),
  created_by uuid,
  updated_at timestamptz,
  updated_by uuid,
  unique (tenant_id, id),
  constraint parties_name_length check (char_length(btrim(name)) between 1 and 200),
  constraint parties_phone_length check (phone is null or char_length(phone) between 1 and 30),
  constraint parties_email_length check (email is null or char_length(email) between 3 and 200),
  constraint parties_gstin_format check (
    gstin is null or gstin ~ '^[0-9]{2}[A-Z]{5}[0-9]{4}[A-Z][1-9A-Z]Z[0-9A-Z]$'
  ),
  constraint parties_address_length check (address is null or char_length(address) <= 300),
  constraint parties_city_length check (city is null or char_length(city) <= 100),
  constraint parties_notes_length check (notes is null or char_length(notes) <= 500),
  constraint parties_has_a_kind check (is_customer or is_contractor or is_supplier)
);
create index parties_tenant_id_idx on public.parties (tenant_id);
create index parties_tenant_name_idx on public.parties (tenant_id, lower(name));
create trigger parties_stamp_audit before insert or update on public.parties
  for each row execute function public.stamp_audit();
alter table public.parties enable row level security;
revoke all on public.parties from anon, authenticated;
grant select, insert, update on public.parties to authenticated;
create policy parties_tenant_guard on public.parties as restrictive for all to anon, authenticated
  using (tenant_id = (select public.current_tenant_id()))
  with check (tenant_id = (select public.current_tenant_id()));
create policy parties_read on public.parties for select to authenticated
  using ((select public.has_permission('parties.manage')) or (select public.has_permission('bills.create'))
         or (select public.has_permission('quotes.create')));
create policy parties_insert on public.parties for insert to authenticated
  with check ((select public.has_permission('parties.manage')));
create policy parties_update on public.parties for update to authenticated
  using ((select public.has_permission('parties.manage')))
  with check ((select public.has_permission('parties.manage')));
-- Adds or changes a party. Trims and normalises the text, and says what is wrong in plain words.
create or replace function public.save_party(
  p_party_id uuid,
  p_name text,
  p_phone text,
  p_email text,
  p_gstin text,
  p_address text,
  p_city text,
  p_notes text,
  p_is_customer boolean,
  p_is_contractor boolean,
  p_is_supplier boolean,
  p_is_active boolean default true
)
returns uuid
language plpgsql
set search_path = ''
as $$
declare
  v_name text := btrim(coalesce(p_name, ''));
  v_phone text := nullif(btrim(coalesce(p_phone, '')), '');
  v_email text := nullif(btrim(coalesce(p_email, '')), '');
  v_gstin text := nullif(upper(btrim(coalesce(p_gstin, ''))), '');
  v_address text := nullif(btrim(coalesce(p_address, '')), '');
  v_city text := nullif(btrim(coalesce(p_city, '')), '');
  v_notes text := nullif(btrim(coalesce(p_notes, '')), '');
  v_customer boolean := coalesce(p_is_customer, false);
  v_contractor boolean := coalesce(p_is_contractor, false);
  v_supplier boolean := coalesce(p_is_supplier, false);
  v_id uuid;
begin
  if not public.has_permission('parties.manage') then
    raise exception 'You are not allowed to change contacts.';
  end if;
  if char_length(v_name) not between 1 and 200 then
    raise exception 'Enter a name of 1 to 200 characters.';
  end if;
  if v_phone is not null and char_length(v_phone) > 30 then
    raise exception 'A phone number can have 30 characters at most.';
  end if;
  if v_email is not null and (char_length(v_email) > 200 or v_email !~ '^[^@\s]+@[^@\s]+\.[^@\s]+$') then
    raise exception 'Enter a valid email address.';
  end if;
  if v_gstin is not null and v_gstin !~ '^[0-9]{2}[A-Z]{5}[0-9]{4}[A-Z][1-9A-Z]Z[0-9A-Z]$' then
    raise exception 'A GSTIN has 15 letters and digits, for example 27AAPFU0939F1ZV.';
  end if;
  if char_length(coalesce(v_address, '')) > 300 or char_length(coalesce(v_city, '')) > 100
     or char_length(coalesce(v_notes, '')) > 500 then
    raise exception 'Address, city or notes is too long.';
  end if;
  if not (v_customer or v_contractor or v_supplier) then
    raise exception 'Choose at least one: customer, contractor or supplier.';
  end if;
  if p_party_id is null then
    insert into public.parties (name, phone, email, gstin, address, city, notes, is_customer, is_contractor, is_supplier, is_active)
    values (v_name, v_phone, v_email, v_gstin, v_address, v_city, v_notes, v_customer, v_contractor, v_supplier,
            coalesce(p_is_active, true))
    returning id into v_id;
  else
    update public.parties as p
       set name = v_name, phone = v_phone, email = v_email, gstin = v_gstin, address = v_address, city = v_city,
           notes = v_notes, is_customer = v_customer, is_contractor = v_contractor, is_supplier = v_supplier,
           is_active = coalesce(p_is_active, true)
     where p.id = p_party_id
    returning p.id into v_id;
    if v_id is null then
      raise exception 'That contact no longer exists.';
    end if;
  end if;
  return v_id;
end;
$$;
revoke execute on function public.save_party(uuid, text, text, text, text, text, text, text, boolean, boolean, boolean, boolean) from public, anon;
grant execute on function public.save_party(uuid, text, text, text, text, text, text, text, boolean, boolean, boolean, boolean) to authenticated;
-- One page of parties. p_kind is all, customer, contractor or supplier. Inactive ones are left out unless asked for.
create or replace function public.list_parties(
  p_search text default '',
  p_kind text default 'all',
  p_include_inactive boolean default false,
  p_limit int default 25,
  p_offset int default 0
)
returns table (
  id uuid,
  name text,
  phone text,
  email text,
  gstin text,
  address text,
  city text,
  notes text,
  is_customer boolean,
  is_contractor boolean,
  is_supplier boolean,
  is_active boolean,
  total_count bigint
)
language sql
stable
set search_path = ''
as $$
  select p.id, p.name, p.phone, p.email, p.gstin, p.address, p.city, p.notes, p.is_customer, p.is_contractor,
         p.is_supplier, p.is_active, count(*) over ()
    from public.parties as p
   where (coalesce(p_include_inactive, false) or p.is_active)
     and (coalesce(p_kind, 'all') = 'all'
          or (p_kind = 'customer' and p.is_customer)
          or (p_kind = 'contractor' and p.is_contractor)
          or (p_kind = 'supplier' and p.is_supplier))
     and (btrim(coalesce(p_search, '')) = ''
          or p.name ilike '%' || btrim(p_search) || '%'
          or p.phone ilike '%' || btrim(p_search) || '%'
          or p.city ilike '%' || btrim(p_search) || '%'
          or p.gstin ilike '%' || upper(btrim(p_search)) || '%')
   order by p.is_active desc, lower(p.name), p.id
   limit greatest(1, least(coalesce(p_limit, 25), 200))
  offset greatest(0, coalesce(p_offset, 0));
$$;
revoke execute on function public.list_parties(text, text, boolean, int, int) from public, anon;
grant execute on function public.list_parties(text, text, boolean, int, int) to authenticated;
