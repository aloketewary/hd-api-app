// Creates the first platform admin: the sign-in account and its row in public.platform_admins, as a super admin.
// Later admins are added from the Platform admins page (a super admin does that).
// Run it once, from your own machine, after the migrations have been applied.
//
//   SUPABASE_URL=https://<ref>.supabase.co \
//   SUPABASE_SERVICE_ROLE_KEY=<service role key> \
//   node scripts/create-platform-admin.mjs you@example.com
//
// Optional: PLATFORM_ADMIN_PASSWORD=<password> to choose the password (8 characters or more).
// Without it a random password is generated and printed once.
//
// The service role key is a secret. Take it from Project Settings > API, pass it only on the command line or the
// environment as above, and never put it in the repository or in src/environments.
// Running it again for the same email only makes sure the platform admin row exists and is a super admin. It never changes a password.

import { randomBytes } from 'node:crypto';
import { pathToFileURL } from 'node:url';
import { createClient } from '@supabase/supabase-js';

const EMAIL_PATTERN = /^[^@\s]+@[^@\s]+\.[^@\s]+$/;

/**
 * Finds an existing auth account by email. The admin API has no lookup by email, so this pages through the list.
 */
async function findUserByEmail(client, email) {
  const perPage = 200;
  for (let page = 1; page <= 50; page++) {
    const { data, error } = await client.auth.admin.listUsers({ page, perPage });
    if (error) {
      throw error;
    }
    const found = data.users.find(user => (user.email ?? '').toLowerCase() === email);
    if (found) {
      return found;
    }
    if (data.users.length < perPage) {
      return null;
    }
  }
  return null;
}

/**
 * Makes sure the account exists and is a platform admin.
 * @returns { userId, created, password } where password is set only when the account was just created
 */
export async function createPlatformAdmin({ client, email, password }) {
  const address = String(email ?? '').trim().toLowerCase();
  if (!EMAIL_PATTERN.test(address)) {
    throw new Error('Give a valid email address.');
  }
  if (password !== undefined && String(password).length < 8) {
    throw new Error('The password must be 8 characters or more.');
  }

  let user = await findUserByEmail(client, address);
  let created = false;
  let usedPassword;
  if (!user) {
    usedPassword = password ?? randomBytes(15).toString('base64url');
    const { data, error } = await client.auth.admin.createUser({
      email: address,
      password: usedPassword,
      email_confirm: true,
    });
    if (error) {
      throw error;
    }
    user = data.user;
    created = true;
  }

  const { error } = await client.from('platform_admins').upsert({ user_id: user.id, is_super: true }, { onConflict: 'user_id' });
  if (error) {
    throw error;
  }
  return { userId: user.id, created, password: created ? usedPassword : undefined };
}

async function main() {
  const url = process.env.SUPABASE_URL;
  const serviceKey = process.env.SUPABASE_SERVICE_ROLE_KEY;
  const email = process.argv[2];
  if (!url || !serviceKey || !email) {
    console.error('Usage: SUPABASE_URL=... SUPABASE_SERVICE_ROLE_KEY=... node scripts/create-platform-admin.mjs <email>');
    process.exit(1);
  }
  const client = createClient(url, serviceKey, { auth: { persistSession: false, autoRefreshToken: false } });
  try {
    const result = await createPlatformAdmin({ client, email, password: process.env.PLATFORM_ADMIN_PASSWORD });
    if (result.created) {
      console.log(`Created the account ${email} and made it a platform admin.`);
      console.log(`Password: ${result.password}`);
      console.log('Save it now. It is not stored anywhere else. Sign in at /platform/login.');
    } else {
      console.log(`${email} already had an account. It is now a platform admin. Its password was not changed.`);
    }
  } catch (error) {
    console.error(`Failed: ${error?.message ?? error}`);
    process.exit(1);
  }
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  await main();
}
