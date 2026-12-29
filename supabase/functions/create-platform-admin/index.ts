// Edge Function: create-platform-admin
//
// A super admin adds a platform admin. This runs server-side because creating an auth user needs the service role
// key, which must never reach the browser.
//
// Request  (POST, Authorization: Bearer <super admin session token>):
//   { "email": "colleague@example.com", "isSuper": false }
// Response 201 { "email": "colleague@example.com", "isSuper": false }
// Errors   400 invalid input | 401 no session | 403 not a super admin | 409 email already has an account | 502 invite failed
//
// Steps, undone in reverse on failure:
//   1. check the caller is a super admin in public.platform_admins
//   2. invite the new admin by email (Supabase Auth sends the link, they set their own password at /platform/set-password)
//   3. insert the public.platform_admins row
//
// An email that already has an account (a workspace user, or a platform admin who was removed) is refused, so one
// account never holds both a workspace seat and platform access. To promote an existing account, use
// scripts/create-platform-admin.mjs.
//
// Setup (once): supabase functions deploy create-platform-admin --no-verify-jwt
//   APP_BASE_URL must be set as for create-tenant, and <APP_BASE_URL>/** must be in Auth > URL Configuration > Redirect URLs.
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
  const { data: callerRow, error: callerError } = await admin
    .from('platform_admins')
    .select('is_super')
    .eq('user_id', userData.user.id)
    .maybeSingle();
  if (callerError) {
    console.error('platform_admins lookup failed', callerError);
    return reply(500, { error: 'Could not check your access.' });
  }
  if (!callerRow?.is_super) {
    return reply(403, { error: 'Only a super admin can add platform admins.' });
  }
  // Input.
  let input: Record<string, unknown>;
  try {
    input = await req.json();
  } catch {
    return reply(400, { error: 'Send a JSON body.' });
  }
  const email = String(input.email ?? '').trim().toLowerCase();
  const isSuper = input.isSuper === true;
  if (!EMAIL_PATTERN.test(email) || email.length > 254) {
    return reply(400, { error: 'Email is not valid.' });
  }
  // 2. Invite. They set their own password from the emailed link.
  const { data: invited, error: inviteError } = await admin.auth.admin.inviteUserByEmail(email, {
    redirectTo: `${appBaseUrl}/platform/set-password`,
  });
  if (inviteError || !invited.user) {
    if (/already|registered|exists/i.test(inviteError?.message ?? '')) {
      return reply(409, { error: 'That email already belongs to an account. Use another email.' });
    }
    console.error('invite failed', inviteError);
    return reply(502, { error: 'Could not send the invitation email.' });
  }
  // 3. The platform admin row.
  const { error: insertError } = await admin.from('platform_admins').insert({
    user_id: invited.user.id,
    is_super: isSuper,
    created_by: userData.user.id,
  });
  if (insertError) {
    const { error: deleteError } = await admin.auth.admin.deleteUser(invited.user.id);
    if (deleteError) console.error('undo: deleteUser failed', deleteError);
    console.error('platform_admins insert failed', insertError);
    return reply(500, { error: 'Could not add the platform admin.' });
  }
  return reply(201, { email, isSuper });
});
