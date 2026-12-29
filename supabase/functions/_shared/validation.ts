// Input rules shared by the Edge Functions. They match the forms in the app (src/app/core/validators.ts) and the
// database: an email of at most 254 characters, a name of 1 to 200 characters, a UUID in the usual 8-4-4-4-12 form.
// Keep this file free of Deno-only code, so scripts/edge-validation.test.mjs can run it under Node.

export const MAX_EMAIL_LENGTH = 254;
export const MAX_NAME_LENGTH = 200;

const EMAIL_PATTERN = /^[^@\s]+@[^@\s]+\.[^@\s]+$/;
const UUID_PATTERN = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

/** An address with one @, a dot in the domain, no spaces, and at most 254 characters. Trim and lowercase before calling. */
export function isValidEmail(email: string): boolean {
  return email.length <= MAX_EMAIL_LENGTH && EMAIL_PATTERN.test(email);
}

/** A trimmed name of 1 to 200 characters. */
export function isValidName(name: string): boolean {
  return name.length > 0 && name.length <= MAX_NAME_LENGTH;
}

export function isUuid(value: string): boolean {
  return UUID_PATTERN.test(value);
}
