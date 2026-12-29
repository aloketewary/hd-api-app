// Edge Function: create-user
//
// Someone with the users.manage permission creates a user in their own workspace with any role they are allowed
// to give. This runs server-side because creating an auth user needs the service role key, which must never
// reach the browser.
//
// Request  (POST, Authorization: Bearer <session token of the person adding the user>):
//   { "email": "kiran@example.com", "fullName": "Kiran Rao", "roleId": "<uuid of a role in the same workspace>",
//     "allLocations": false, "locationIds": ["<uuid of a location>"] }
//   allLocations and locationIds are optional. Leave both out and the person gets the inviter's own locations.
// Response 201 { "email": "kiran@example.com", "roleId": "<uuid>" }
// Errors   400 invalid input, a role the caller may not give, or the plan's user limit is reached | 401 no session
//          403 caller may not add users | 409 email already used | 502 invite failed
//
// All the rules live in the database (member_request_problem and create_member in 20261227000000, the plan user limit
// in 20270101000100): the caller must hold users.manage, the role must belong to the caller's workspace, the caller
// must hold every permission the role carries, and the workspace must be under its plan's user limit.
// The workspace is taken from the caller's own users row, never from the request.
// The new user gets an email invitation and sets their own password.
//
// Setup (once): supabase functions deploy create-user --no-verify-jwt, with the same APP_BASE_URL secret and redirect URL
// allow-list entry as create-tenant.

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
const UUID_PATTERN = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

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

  // Who is calling? The token is verified by Supabase Auth, not decoded here.
  const authHeader = req.headers.get('Authorization') ?? '';
  const caller = createClient(url, anonKey, { global: { headers: { Authorization: authHeader } } });
  const { data: userData, error: userError } = await caller.auth.getUser();
  if (userError || !userData.user) {
    return reply(401, { error: 'Sign in first.' });
  }
  const actorId = userData.user.id;

  // Input.
  let input: Record<string, unknown>;
  try {
    input = await req.json();
  } catch {
    return reply(400, { error: 'Send a JSON body.' });
  }
  const email = String(input.email ?? '').trim().toLowerCase();
  const fullName = String(input.fullName ?? '').trim();
  const roleId = String(input.roleId ?? '').trim();
  if (!EMAIL_PATTERN.test(email) || email.length > 254) {
    return reply(400, { error: 'Email is not valid.' });
  }
  if (!fullName || fullName.length > 200) {
    return reply(400, { error: 'Full name is required (200 characters at most).' });
  }
  if (!UUID_PATTERN.test(roleId)) {
    return reply(400, { error: 'Choose a valid role.' });
  }
  // Locations are optional. The database checks that they belong to the workspace and that the caller may grant them.
  let allLocations: boolean | null = null;
  let locationIds: string[] | null = null;
  if (input.allLocations !== undefined && input.allLocations !== null) {
    if (typeof input.allLocations !== 'boolean') {
      return reply(400, { error: 'Choose which locations the person may use.' });
    }
    allLocations = input.allLocations;
    const ids = Array.isArray(input.locationIds) ? input.locationIds.map(String) : [];
    if (ids.length > 200 || ids.some((id) => !UUID_PATTERN.test(id))) {
      return reply(400, { error: 'Choose valid locations.' });
    }
    locationIds = allLocations ? null : ids;
  }

  // The database decides whether this caller may add this user, before any email is sent.
  const admin = createClient(url, serviceKey, { auth: { persistSession: false, autoRefreshToken: false } });
  const { data: problem, error: problemError } = await admin.rpc('member_request_problem', {
    p_actor: actorId,
    p_role_id: roleId,
  });
  if (problemError) {
    console.error('member_request_problem failed', problemError);
    return reply(500, { error: 'Could not check your access.' });
  }
  if (problem) {
    return reply(problem === 'You are not allowed to add users.' ? 403 : 400, { error: problem });
  }

  // The workspace address goes into the invitation link.
  const { data: me, error: meError } = await admin
    .from('users')
    .select('tenants!inner(slug)')
    .eq('id', actorId)
    .single();
  // deno-lint-ignore no-explicit-any
  const slug = (me as any)?.tenants?.slug as string | undefined;
  if (meError || !slug) {
    console.error('workspace lookup failed', meError);
    return reply(500, { error: 'Could not find your workspace.' });
  }

  // Invite, then add the users row. A failed insert removes the auth account again.
  const { data: invited, error: inviteError } = await admin.auth.admin.inviteUserByEmail(email, {
    redirectTo: `${appBaseUrl}/${slug}/setup/set-password`,
    data: { full_name: fullName },
  });
  if (inviteError || !invited.user) {
    if (/already|registered|exists/i.test(inviteError?.message ?? '')) {
      return reply(409, { error: 'That email already belongs to an account. Use another email.' });
    }
    console.error('invite failed', inviteError);
    return reply(502, { error: 'Could not send the invitation email.' });
  }

  const { error: createError } = await admin.rpc('create_member', {
    p_actor: actorId,
    p_user_id: invited.user.id,
    p_email: email,
    p_full_name: fullName,
    p_role_id: roleId,
    p_all_locations: allLocations,
    p_location_ids: locationIds,
  });
  if (createError) {
    const { error: deleteError } = await admin.auth.admin.deleteUser(invited.user.id);
    if (deleteError) console.error('undo: deleteUser failed', deleteError);
    // Raised by the database with a plain sentence, such as the plan user limit reached by another invitation at the same time.
    if (createError.code === 'P0001') {
      return reply(400, { error: createError.message });
    }
    if (createError.code === '23505') {
      return reply(409, { error: 'That email already belongs to a user.' });
    }
    console.error('create_member failed', createError);
    return reply(500, { error: 'Could not create the user.' });
  }

  return reply(201, { email, roleId });
});
