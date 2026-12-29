// Edge Function: create-tenant
//
// A platform admin creates a workspace and invites its first admin. This runs server-side because creating
// an auth user needs the service role key, which must never reach the browser.
//
// Request  (POST, Authorization: Bearer <platform admin session token>):
//   { "name": "Nandi Hardware", "slug": "nandi-hardware", "adminEmail": "owner@example.com", "adminFullName": "Asha Nandi",
//     "planCode": "standard" }
// planCode is optional. Empty or missing means "trial". It must be a plan in public.plans that is open for new workspaces.
// Response 201 { "slug": "nandi-hardware", "adminEmail": "owner@example.com" }
// Errors   400 invalid input or unknown plan | 401 no session | 403 not a platform admin | 409 slug or email already used
//          | 500 could not set the plan | 502 invite failed
//
// Steps, undone in reverse on failure:
//   1. check the caller is in public.platform_admins
//   2. insert the tenant (the table's checks enforce slug format and reserved words)
//   2b. check the plan exists and is open, then set it on the tenant's subscription (a trigger starts every tenant on trial)
//   3. invite the admin by email (Supabase Auth sends the link, the admin sets their own password)
//   4. insert the public.users row with the tenant's locked Admin role (created with the tenant by a database trigger)
//
// Setup (once):
//   supabase functions deploy create-tenant --no-verify-jwt   (the function checks the caller itself; the gateway check blocks the CORS preflight)
//   supabase secrets set APP_BASE_URL=https://app.example.com
//   Add <APP_BASE_URL>/** to Auth > URL Configuration > Redirect URLs, or the invite link is rejected.
//   Make yourself a platform admin: run `yarn platform-admin you@example.com` (see README.md and scripts/create-platform-admin.mjs),
//   or create the user in Auth > Users, then run
//     insert into public.platform_admins (user_id, is_super) select id, true from auth.users where email = 'you@example.com';
//
// SUPABASE_URL, SUPABASE_ANON_KEY and SUPABASE_SERVICE_ROLE_KEY are provided by the platform.

import { createClient } from 'npm:@supabase/supabase-js@2';

const corsHeaders = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Headers': 'authorization, x-client-info, apikey, content-type',
  'Access-Control-Allow-Methods': 'POST, OPTIONS',
};

function reply(status: number, body: Record<string, unknown>): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: { ...corsHeaders, 'Content-Type': 'application/json' },
  });
}

const EMAIL_PATTERN = /^[^@\s]+@[^@\s]+\.[^@\s]+$/;

Deno.serve(async (req: Request): Promise<Response> => {
  if (req.method === 'OPTIONS') {
    return new Response('ok', { headers: corsHeaders });
  }
  if (req.method !== 'POST') {
    return reply(405, { error: 'Use POST.' });
  }

  const url = Deno.env.get('SUPABASE_URL')!;
  const anonKey = Deno.env.get('SUPABASE_ANON_KEY')!;
  const serviceKey = Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')!;
  const appBaseUrl = (Deno.env.get('APP_BASE_URL') ?? '').replace(/\/+$/, '');
  if (!appBaseUrl) {
    console.error('APP_BASE_URL secret is not set');
    return reply(500, { error: 'The service is not configured.' });
  }

  // 1. Who is calling? The token is verified by Supabase Auth, not decoded here.
  const authHeader = req.headers.get('Authorization') ?? '';
  const caller = createClient(url, anonKey, { global: { headers: { Authorization: authHeader } } });
  const { data: userData, error: userError } = await caller.auth.getUser();
  if (userError || !userData.user) {
    return reply(401, { error: 'Sign in first.' });
  }

  const admin = createClient(url, serviceKey, { auth: { persistSession: false, autoRefreshToken: false } });
  const { data: platformAdmin, error: platformError } = await admin
    .from('platform_admins')
    .select('user_id')
    .eq('user_id', userData.user.id)
    .maybeSingle();
  if (platformError) {
    console.error('platform_admins lookup failed', platformError);
    return reply(500, { error: 'Could not check your access.' });
  }
  if (!platformAdmin) {
    return reply(403, { error: 'Only platform admins can create workspaces.' });
  }

  // Input.
  let input: Record<string, unknown>;
  try {
    input = await req.json();
  } catch {
    return reply(400, { error: 'Send a JSON body.' });
  }
  const name = String(input.name ?? '').trim();
  const slug = String(input.slug ?? '').trim().toLowerCase();
  const adminEmail = String(input.adminEmail ?? '').trim().toLowerCase();
  const adminFullName = String(input.adminFullName ?? '').trim();
  const planCode = String(input.planCode ?? '').trim().toLowerCase() || 'trial';
  if (!name || name.length > 200) {
    return reply(400, { error: 'Company name is required (200 characters at most).' });
  }
  if (!adminFullName || adminFullName.length > 200) {
    return reply(400, { error: 'Admin full name is required (200 characters at most).' });
  }
  if (!EMAIL_PATTERN.test(adminEmail) || adminEmail.length > 254) {
    return reply(400, { error: 'Admin email is not valid.' });
  }
  // Same shape as the plans.code check constraint. The plan itself is looked up after the tenant exists.
  if (!/^[a-z][a-z0-9_]{1,29}$/.test(planCode)) {
    return reply(400, { error: 'Choose a plan that exists.' });
  }

  // 2. The tenant. The table's check constraints reject bad and reserved slugs (23514), the unique key rejects reuse (23505).
  const { data: tenant, error: tenantError } = await admin
    .from('tenants')
    .insert({ name, slug })
    .select('id, slug')
    .single();
  if (tenantError) {
    if (tenantError.code === '23505') {
      return reply(409, { error: 'That workspace address is already used.' });
    }
    if (tenantError.code === '23514') {
      return reply(400, { error: 'That workspace address is not allowed. Use 3 to 40 lowercase letters, numbers and single hyphens.' });
    }
    console.error('tenant insert failed', tenantError);
    return reply(500, { error: 'Could not create the workspace.' });
  }

  // Undo: deleting the tenant cascades to every row that carries its tenant_id, then the auth account goes.
  const undo = async (authUserId?: string) => {
    const { error } = await admin.from('tenants').delete().eq('id', tenant.id);
    if (error) console.error('undo: tenant delete failed', error);
    if (authUserId) {
      const { error: deleteError } = await admin.auth.admin.deleteUser(authUserId);
      if (deleteError) console.error('undo: deleteUser failed', deleteError);
    }
  };

  // 2b. The plan. The database starts every tenant on trial, so this moves it to the plan asked for.
  const { data: plan, error: planError } = await admin
    .from('plans')
    .select('code, is_active')
    .eq('code', planCode)
    .maybeSingle();
  if (planError) {
    await undo();
    console.error('plan lookup failed', planError);
    return reply(500, { error: 'Could not set the plan.' });
  }
  if (!plan || !plan.is_active) {
    await undo();
    return reply(400, { error: 'Choose a plan that exists and is open for new workspaces.' });
  }
  const { error: subscriptionError } = await admin
    .from('tenant_subscriptions')
    .update({ plan_code: plan.code })
    .eq('tenant_id', tenant.id);
  if (subscriptionError) {
    await undo();
    console.error('plan update failed', subscriptionError);
    return reply(500, { error: 'Could not set the plan.' });
  }

  // 3. Invite the admin. They set their own password from the emailed link.
  const { data: invited, error: inviteError } = await admin.auth.admin.inviteUserByEmail(adminEmail, {
    redirectTo: `${appBaseUrl}/${tenant.slug}/setup/set-password`,
    data: { full_name: adminFullName },
  });
  if (inviteError || !invited.user) {
    await undo();
    if (/already|registered|exists/i.test(inviteError?.message ?? '')) {
      return reply(409, { error: 'That email already belongs to an account. Use another email.' });
    }
    console.error('invite failed', inviteError);
    return reply(502, { error: 'Could not send the invitation email.' });
  }

  // 4. The users row, with the tenant's locked Admin role. A database trigger created that role with the tenant.
  const { data: adminRole, error: adminRoleError } = await admin
    .from('roles')
    .select('id')
    .eq('tenant_id', tenant.id)
    .eq('is_system', true)
    .single();
  if (adminRoleError || !adminRole) {
    await undo(invited.user.id);
    console.error('admin role lookup failed', adminRoleError);
    return reply(500, { error: 'Could not find the Admin role of the new workspace.' });
  }
  const { error: userRowError } = await admin.from('users').insert({
    id: invited.user.id,
    tenant_id: tenant.id,
    email: adminEmail,
    full_name: adminFullName,
    role_id: adminRole.id,
    enabled: true,
    created_by: userData.user.id,
  });
  if (userRowError) {
    await undo(invited.user.id);
    if (userRowError.code === '23505') {
      return reply(409, { error: 'That email already belongs to a user.' });
    }
    console.error('users insert failed', userRowError);
    return reply(500, { error: 'Could not create the admin user.' });
  }

  return reply(201, { slug: tenant.slug, adminEmail });
});
