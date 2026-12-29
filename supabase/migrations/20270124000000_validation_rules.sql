-- Validation rules that the forms already enforce, now enforced in the database too.
-- 1. Indian phone numbers for contacts. 2. A sale price cannot be above the selling price. 3. Subscription date rules.
-- The two new table constraints are NOT VALID: rows that already break them stay as they are, and the rule applies to every
-- new or edited row. Run `alter table ... validate constraint ...` after cleaning old data to check the whole table.

-- 1. The same rule as the indianPhone validator in the app: 10 digits that do not start with 0, an optional +91, 91 or leading 0,
--    and spaces, hyphens and brackets allowed. An empty value passes.
create or replace function public.is_valid_indian_phone(p_phone text)
returns boolean
language plpgsql
immutable
set search_path = ''
as $$
declare
  v_text text := btrim(coalesce(p_phone, ''));
  v_digits text;
begin
  if v_text = '' then
    return true;
  end if;
  if v_text !~ '^[+]?[0-9[:space:]()-]+$' then
    return false;
  end if;
  v_digits := regexp_replace(v_text, '[^0-9]', '', 'g');
  if left(v_text, 1) = '+' then
    if left(v_digits, 2) <> '91' then
      return false;
    end if;
    v_digits := substr(v_digits, 3);
  elsif length(v_digits) = 12 and left(v_digits, 2) = '91' then
    v_digits := substr(v_digits, 3);
  elsif length(v_digits) = 11 and left(v_digits, 1) = '0' then
    v_digits := substr(v_digits, 2);
  end if;
  return v_digits ~ '^[1-9][0-9]{9}$';
end;
$$;
alter table public.parties
  add constraint parties_phone_format check (phone is null or public.is_valid_indian_phone(phone)) not valid;

-- 2. A sale price above the selling price is a typing mistake. A variant that is not on sale is not checked.
alter table public.product_variants
  add constraint product_variants_sale_within_selling check (not on_sale or sale_price <= selling_price) not valid;

-- 3. save_party with the phone format check.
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
  if v_phone is not null and not public.is_valid_indian_phone(v_phone) then
    raise exception 'Enter a 10-digit phone number. A +91 in front is fine.';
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
-- 4. platform_set_subscription with the date rules.
create or replace function public.platform_set_subscription(
  p_slug text,
  p_plan_code text,
  p_status text,
  p_trial_ends_at timestamptz,
  p_current_period_end timestamptz,
  p_notes text
)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_tenant uuid;
  v_current_plan text;
  v_old_status text;
  v_old_trial timestamptz;
  v_old_period timestamptz;
  -- One day of slack, so a person west of UTC who picks "today" is not refused.
  v_floor timestamptz := date_trunc('day', now()) - interval '1 day';
begin
  if not public.is_platform_admin() then
    raise exception 'not allowed';
  end if;
  if p_status not in ('trialing', 'active', 'past_due', 'canceled') then
    raise exception 'unknown status';
  end if;
  select t.id into v_tenant from public.tenants as t where t.slug = lower(btrim(p_slug));
  if v_tenant is null then
    raise exception 'workspace not found';
  end if;
  if not exists (select 1 from public.plans as p where p.code = p_plan_code) then
    raise exception 'unknown plan';
  end if;
  select s.plan_code, s.status, s.trial_ends_at, s.current_period_end
    into v_current_plan, v_old_status, v_old_trial, v_old_period
    from public.tenant_subscriptions as s where s.tenant_id = v_tenant;
  -- The same date rules as the subscription dialog. A date left as it was is not held against today.
  if (p_trial_ends_at is not null and (p_trial_ends_at < timestamptz '2020-01-01' or p_trial_ends_at >= timestamptz '2101-01-01'))
     or (p_current_period_end is not null and (p_current_period_end < timestamptz '2020-01-01' or p_current_period_end >= timestamptz '2101-01-01')) then
    raise exception 'Choose a date between 2020 and 2100.';
  end if;
  if p_status = 'trialing' then
    if p_trial_ends_at is null then
      raise exception 'Set the date the trial ends.';
    end if;
    if p_trial_ends_at < v_floor
       and (v_old_status is distinct from 'trialing'
            or (v_old_trial at time zone 'UTC')::date is distinct from (p_trial_ends_at at time zone 'UTC')::date) then
      raise exception 'The trial end cannot be in the past.';
    end if;
  end if;
  if p_status = 'active' and p_current_period_end is not null and p_current_period_end < v_floor
     and (v_old_status is distinct from 'active'
          or (v_old_period at time zone 'UTC')::date is distinct from (p_current_period_end at time zone 'UTC')::date) then
    raise exception 'An active workspace cannot be paid until a date in the past.';
  end if;
  if p_status <> 'canceled' and p_trial_ends_at is not null and p_current_period_end is not null
     and p_current_period_end < p_trial_ends_at then
    raise exception 'Paid until cannot be before the trial end.';
  end if;
  if p_plan_code is distinct from v_current_plan
     and not exists (select 1 from public.plans as p where p.code = p_plan_code and p.is_active) then
    raise exception 'plan is retired';
  end if;
  insert into public.tenant_subscriptions (tenant_id, plan_code, status, trial_ends_at, current_period_end, notes, updated_at)
  values (v_tenant, p_plan_code, p_status, p_trial_ends_at, p_current_period_end, nullif(btrim(p_notes), ''), now())
  on conflict (tenant_id) do update
    set plan_code = excluded.plan_code,
        status = excluded.status,
        trial_ends_at = excluded.trial_ends_at,
        current_period_end = excluded.current_period_end,
        notes = excluded.notes,
        updated_at = excluded.updated_at;
end;
$$;
