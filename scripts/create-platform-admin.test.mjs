import assert from 'node:assert/strict';
import { test } from 'node:test';
import { createPlatformAdmin } from './create-platform-admin.mjs';

function fakeClient({ existing = [], createError = null, upsertError = null } = {}) {
  const calls = { created: [], upserts: [] };
  return {
    calls,
    auth: {
      admin: {
        listUsers: async ({ page, perPage }) => ({
          data: { users: existing.slice((page - 1) * perPage, page * perPage) },
          error: null,
        }),
        createUser: async args => {
          calls.created.push(args);
          return createError ? { data: null, error: createError } : { data: { user: { id: 'new-id', email: args.email } }, error: null };
        },
      },
    },
    from: table => ({
      upsert: async (row, options) => {
        calls.upserts.push({ table, row, options });
        return { error: upsertError };
      },
    }),
  };
}

test('creates a confirmed account with a generated password and makes it a platform admin', async () => {
  const client = fakeClient();
  const result = await createPlatformAdmin({ client, email: ' Owner@Example.com ' });
  assert.equal(result.created, true);
  assert.equal(result.userId, 'new-id');
  assert.ok(result.password.length >= 8);
  assert.deepEqual(client.calls.created[0], { email: 'owner@example.com', password: result.password, email_confirm: true });
  assert.deepEqual(client.calls.upserts, [{ table: 'platform_admins', row: { user_id: 'new-id', is_super: true }, options: { onConflict: 'user_id' } }]);
});

test('uses the password it is given', async () => {
  const client = fakeClient();
  const result = await createPlatformAdmin({ client, email: 'a@example.com', password: 'chosen-pass' });
  assert.equal(result.password, 'chosen-pass');
});

test('leaves an existing account and its password alone, and only adds the platform admin row', async () => {
  const client = fakeClient({ existing: [{ id: 'old-id', email: 'A@example.com' }] });
  const result = await createPlatformAdmin({ client, email: 'a@example.com' });
  assert.deepEqual(result, { userId: 'old-id', created: false, password: undefined });
  assert.equal(client.calls.created.length, 0);
  assert.equal(client.calls.upserts[0].row.user_id, 'old-id');
});

test('finds an existing account on a later page', async () => {
  const many = Array.from({ length: 250 }, (_, i) => ({ id: `u${i}`, email: `user${i}@example.com` }));
  const client = fakeClient({ existing: many });
  const result = await createPlatformAdmin({ client, email: 'user230@example.com' });
  assert.equal(result.userId, 'u230');
});

test('rejects a bad email or a short password before calling Supabase', async () => {
  const client = fakeClient();
  await assert.rejects(createPlatformAdmin({ client, email: 'nope' }), /valid email/);
  await assert.rejects(createPlatformAdmin({ client, email: 'a@example.com', password: 'short' }), /8 characters/);
  assert.equal(client.calls.created.length, 0);
});

test('passes on errors from Supabase', async () => {
  await assert.rejects(createPlatformAdmin({ client: fakeClient({ createError: new Error('boom') }), email: 'a@example.com' }), /boom/);
  await assert.rejects(createPlatformAdmin({ client: fakeClient({ upsertError: new Error('no table') }), email: 'a@example.com' }), /no table/);
});
