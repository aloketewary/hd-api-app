import assert from 'node:assert/strict';
import { test } from 'node:test';
import { MAX_EMAIL_LENGTH, MAX_NAME_LENGTH, isUuid, isValidEmail, isValidName } from '../supabase/functions/_shared/validation.ts';

test('accepts a normal email and refuses spaces, a missing @ or a missing domain dot', () => {
  assert.equal(isValidEmail('owner@example.com'), true);
  assert.equal(isValidEmail('owner@example'), false);
  assert.equal(isValidEmail('owner example@x.com'), false);
  assert.equal(isValidEmail('owner.example.com'), false);
  assert.equal(isValidEmail(''), false);
});

test('refuses an email longer than 254 characters', () => {
  const domain = '@example.com';
  assert.equal(isValidEmail('a'.repeat(MAX_EMAIL_LENGTH - domain.length) + domain), true);
  assert.equal(isValidEmail('a'.repeat(MAX_EMAIL_LENGTH - domain.length + 1) + domain), false);
});

test('a name has 1 to 200 characters', () => {
  assert.equal(isValidName(''), false);
  assert.equal(isValidName('A'), true);
  assert.equal(isValidName('A'.repeat(MAX_NAME_LENGTH)), true);
  assert.equal(isValidName('A'.repeat(MAX_NAME_LENGTH + 1)), false);
});

test('a UUID has the 8-4-4-4-12 form', () => {
  assert.equal(isUuid('9a470000-0000-4000-8000-00000000a001'), true);
  assert.equal(isUuid('9A470000-0000-4000-8000-00000000A001'), true);
  assert.equal(isUuid('not-a-uuid'), false);
  assert.equal(isUuid('9a470000-0000-4000-8000-00000000a00'), false);
});
