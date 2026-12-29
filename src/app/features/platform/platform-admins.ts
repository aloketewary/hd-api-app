import { PlatformAdmin } from './platform.service';

export interface AdminBadge {
  label: string;
  tone: 'good' | 'warn';
}

/** An admin who has never signed in is still on the emailed invitation. */
export function adminStatus(admin: Pick<PlatformAdmin, 'lastSignInAt'>): AdminBadge {
  return admin.lastSignInAt ? { label: 'Active', tone: 'good' } : { label: 'Invited', tone: 'warn' };
}

export function filterAdmins(admins: readonly PlatformAdmin[], query: string): PlatformAdmin[] {
  const needle = query.trim().toLowerCase();
  return needle ? admins.filter(admin => admin.email.toLowerCase().includes(needle)) : [...admins];
}

const ERROR_TEXT: Record<string, string> = {
  'super admin only': 'Only a super admin can do that.',
  'cannot change yourself': 'You cannot change or remove your own access.',
  'admin not found': 'That admin is already gone. The list was refreshed.',
  'not allowed': 'You do not have platform access.'
};

/** A message for the person at the screen, from the database function's error. */
export function adminErrorMessage(error: unknown, fallback: string): string {
  const message = (error as { message?: string })?.message ?? '';
  return ERROR_TEXT[message] ?? fallback;
}
