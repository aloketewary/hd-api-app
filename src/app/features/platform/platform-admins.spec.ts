import { adminErrorMessage, adminStatus, filterAdmins } from './platform-admins';
import { PlatformAdmin } from './platform.service';

function admin(email: string, lastSignInAt: string | null = null): PlatformAdmin {
  return { userId: email, email, isSuper: false, isYou: false, createdAt: 'c', addedByEmail: null, lastSignInAt };
}

describe('platform admins helpers', () => {
  it('shows an admin who never signed in as invited', () => {
    expect(adminStatus(admin('a@example.com'))).toEqual({ label: 'Invited', tone: 'warn' });
    expect(adminStatus(admin('a@example.com', '2026-01-01T00:00:00Z'))).toEqual({ label: 'Active', tone: 'good' });
  });

  it('filters by email, ignoring case and padding', () => {
    const list = [admin('Ann@Example.com'), admin('bob@example.com')];
    expect(filterAdmins(list, ' ANN ').map(a => a.email)).toEqual(['Ann@Example.com']);
    expect(filterAdmins(list, '').length).toBe(2);
    expect(filterAdmins(list, 'zed')).toEqual([]);
  });

  it('turns database errors into plain messages and falls back for unknown ones', () => {
    expect(adminErrorMessage(new Error('super admin only'), 'x')).toBe('Only a super admin can do that.');
    expect(adminErrorMessage(new Error('cannot change yourself'), 'x')).toContain('your own');
    expect(adminErrorMessage(new Error('boom'), 'fallback')).toBe('fallback');
    expect(adminErrorMessage(null, 'fallback')).toBe('fallback');
  });
});
