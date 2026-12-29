-- =============================================================================
-- Smoke checks: did every migration land? READ ONLY. Safe on a real project.
--
-- Run it in the Supabase SQL editor (or psql) after applying the migrations. It changes nothing and creates no data.
-- It lists everything that is missing or wrongly exposed, or ends with the notice "smoke checks passed".
-- The other files in this folder (tenant_checks, foundation_checks, ...) are different: they build fixtures and expect an
-- empty database, so they fail on a project that already has workspaces or a platform admin. Run those with
-- scripts/sql-checks.sh on a throwaway local Postgres instead.
-- =============================================================================
do $$
declare
  v_problems text[] := '{}';
  v_name text;
  v_code text;
  v_n bigint;
begin
  -- Tables, with row level security on.
  foreach v_name in array array['parties', 'bills', 'bill_items', 'bill_payments', 'invoice_series', 'stock_levels',
                                'stock_movements', 'locations', 'product_variants', 'roles', 'quotes', 'quote_items', 'party_collections', 'collection_allocations', 'credit_notes', 'credit_note_items', 'referral_ledger', 'referral_payouts', 'referral_payout_allocations'] loop
    if to_regclass('public.' || v_name) is null then
      v_problems := v_problems || ('table ' || v_name || ' is missing');
    elsif not (select c.relrowsecurity from pg_class as c where c.oid = to_regclass('public.' || v_name)) then
      v_problems := v_problems || ('row level security is off on ' || v_name);
    end if;
  end loop;
  -- Functions the app calls. Anon must not run any of them.
  foreach v_name in array array[
    'save_party', 'list_parties', 'create_bill', 'void_bill', 'list_bills', 'get_bill', 'list_my_locations',
    'search_sellable_items', 'set_role_max_discount', 'dashboard_kpis', 'stock_cost_value', 'stock_movement_series',
    'recent_stock_activity', 'sales_summary', 'sales_series', 'top_products', 'current_tenant_timezone',
    'get_billing_settings', 'save_billing_settings', 'set_variant_tax_rate', 'create_quote', 'approve_quote', 'reject_quote',
    'cancel_quote', 'bill_from_quote', 'list_quotes', 'get_quote', 'quotes_summary', 'quote_shown_status', 'person_name',
    'set_party_opening_balance', 'collect_payment', 'void_collection', 'list_credit_parties', 'get_party_credit',
    'workspace_header', 'set_location_bill_prefix', 'set_location_bill_formats', 'workspace_sales_target', 'sales_target_progress',
    'create_credit_note', 'get_credit_note', 'list_credit_notes', 'set_quote_referral', 'quote_referral', 'pay_referral',
    'list_referral_parties', 'get_party_referrals', 'referrals_summary'] loop
    if not exists (select 1 from pg_proc as p join pg_namespace as n on n.oid = p.pronamespace
                    where n.nspname = 'public' and p.proname = v_name) then
      v_problems := v_problems || ('function ' || v_name || ' is missing');
    elsif exists (select 1 from pg_proc as p join pg_namespace as n on n.oid = p.pronamespace
                   where n.nspname = 'public' and p.proname = v_name and has_function_privilege('anon', p.oid, 'execute')) then
      v_problems := v_problems || ('function ' || v_name || ' can be run by anon');
    elsif not exists (select 1 from pg_proc as p join pg_namespace as n on n.oid = p.pronamespace
                       where n.nspname = 'public' and p.proname = v_name and has_function_privilege('authenticated', p.oid, 'execute')) then
      v_problems := v_problems || ('function ' || v_name || ' cannot be run by signed-in users');
    end if;
  end loop;
  foreach v_name in array array['take_document_number', '_make_bill'] loop
    if not exists (select 1 from pg_proc as p join pg_namespace as n on n.oid = p.pronamespace where n.nspname = 'public' and p.proname = v_name) then
      v_problems := array_append(v_problems, 'function ' || v_name || ' is missing');
    elsif exists (select 1 from pg_proc as p join pg_namespace as n on n.oid = p.pronamespace
                   where n.nspname = 'public' and p.proname = v_name and has_function_privilege('authenticated', p.oid, 'execute')) then
      v_problems := array_append(v_problems, v_name || ' can be run by signed-in users (it must stay internal)');
    end if;
  end loop;
  if not exists (select 1 from pg_proc as p join pg_namespace as n on n.oid = p.pronamespace
                  where n.nspname = 'public' and p.proname = 'list_variants' and pg_get_function_result(p.oid) like '%tax_rate_pct%') then
    v_problems := array_append(v_problems, 'list_variants does not return tax_rate_pct');
  end if;
  -- Columns.
  for v_name, v_code in
    select * from (values ('tenants', 'gstin'), ('tenants', 'fy_start_month'), ('tenants', 'timezone'), ('tenants', 'monthly_sales_target'), ('bills', 'returned_total'), ('bills', 'refunded_total'), ('stock_movements', 'credit_note_id'), ('locations', 'bill_prefix'), ('locations', 'bill_formats'), ('locations', 'default_bill_format'),
      ('product_variants', 'tax_rate_pct'), ('roles', 'max_discount_pct'), ('stock_movements', 'bill_id'), ('bills', 'quote_id'), ('parties', 'opening_balance'), ('parties', 'opening_open'), ('parties', 'opening_as_of'),
      ('bill_items', 'unit_cost'), ('bill_items', 'markup_unit'), ('quote_items', 'markup_unit'), ('quotes', 'referrer_party_id')) as x (t, c)
  loop
    if not exists (select 1 from information_schema.columns as c where c.table_schema = 'public' and c.table_name = v_name and c.column_name = v_code) then
      v_problems := v_problems || ('column ' || v_name || '.' || v_code || ' is missing');
    end if;
  end loop;
  -- Permission catalog, and every Admin role holding all of it.
  foreach v_code in array array[
    'bills.create', 'bills.view', 'bills.void', 'discounts.apply', 'discounts.override', 'khata.collect', 'khata.view',
    'locations.manage', 'parties.manage', 'products.cost.view', 'products.manage', 'products.view', 'quotes.approve',
    'quotes.create', 'referrals.manage', 'referrals.view', 'reports.margin.view', 'roles.manage', 'settings.manage',
    'stock.manage', 'stock.view', 'users.manage'] loop
    if not exists (select 1 from public.permissions as p where p.code = v_code) then
      v_problems := v_problems || ('permission ' || v_code || ' is missing');
    end if;
  end loop;
  select count(*) into v_n from public.roles as r
   where r.is_system and (select count(*) from public.role_permissions as rp where rp.role_id = r.id) <> (select count(*) from public.permissions);
  if v_n > 0 then
    v_problems := v_problems || (v_n || ' Admin role(s) do not hold every permission');
  end if;
  -- Constraints, policies, triggers and the role seed.
  if not exists (select 1 from pg_constraint as c where c.conname = 'stock_movements_reason_known' and pg_get_constraintdef(c.oid) like '%sale_void%') then
    v_problems := array_append(v_problems, 'stock movements do not accept the reason sale_void');
  end if;
  if not exists (select 1 from pg_policies as p where p.schemaname = 'public' and p.tablename = 'locations' and p.policyname = 'locations_read' and p.qual like '%bills.create%') then
    v_problems := array_append(v_problems, 'the locations read policy does not include bill permissions');
  end if;
  if not exists (select 1 from pg_trigger as t where t.tgname = 'roles_default_discount') then
    v_problems := array_append(v_problems, 'trigger roles_default_discount is missing');
  end if;
  if not exists (select 1 from pg_proc as p where p.proname = 'seed_tenant_roles' and pg_get_functiondef(p.oid) like '%bills.view%') then
    v_problems := array_append(v_problems, 'new workspaces would not get bills.view (seed_tenant_roles is out of date)');
  end if;
  -- What clients must not reach.
  if has_column_privilege('authenticated', 'public.bill_items', 'unit_cost', 'select') then
    v_problems := array_append(v_problems, 'signed-in users can read bill_items.unit_cost');
  end if;
  if has_column_privilege('authenticated', 'public.bill_items', 'markup_unit', 'select')
     or has_column_privilege('authenticated', 'public.quote_items', 'markup_unit', 'select')
     or has_column_privilege('authenticated', 'public.quotes', 'referrer_party_id', 'select') then
    v_problems := array_append(v_problems, 'signed-in users can read a hidden referral column');
  end if;
  if has_column_privilege('authenticated', 'public.product_variants', 'buy_price', 'select') then
    v_problems := array_append(v_problems, 'signed-in users can read product_variants.buy_price');
  end if;
  foreach v_name in array array['bills', 'bill_items', 'bill_payments', 'invoice_series', 'quotes', 'quote_items', 'party_collections', 'collection_allocations', 'credit_notes', 'credit_note_items', 'referral_ledger', 'referral_payouts', 'referral_payout_allocations'] loop
    if has_table_privilege('authenticated', 'public.' || v_name, 'insert') or has_table_privilege('authenticated', 'public.' || v_name, 'update')
       or has_table_privilege('authenticated', 'public.' || v_name, 'delete') then
      v_problems := v_problems || ('signed-in users can write ' || v_name || ' directly');
    end if;
    if has_table_privilege('anon', 'public.' || v_name, 'select') then
      v_problems := v_problems || ('anon can read ' || v_name);
    end if;
  end loop;
  if has_table_privilege('authenticated', 'public.invoice_series', 'select') then
    v_problems := array_append(v_problems, 'signed-in users can read invoice_series');
  end if;
  if has_table_privilege('authenticated', 'public.parties', 'delete') then
    v_problems := array_append(v_problems, 'signed-in users can delete parties');
  end if;
  if cardinality(v_problems) > 0 then
    raise exception E'smoke checks found % problem(s):\n - %', cardinality(v_problems), array_to_string(v_problems, E'\n - ');
  end if;
  raise notice 'smoke checks passed';
end $$;
