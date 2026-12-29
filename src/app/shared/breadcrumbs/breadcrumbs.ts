import { TENANT_NAV } from '../../core/nav/tenant-nav';
import { SETTINGS_SECTIONS } from '../../features/tenant/settings/settings-sections';
/** One step of the trail. A null path is the page the person is on. */
export interface Crumb {
  label: string;
  /** An in-app path below the workspace, such as /home/bills. Build the link with TenantService.link(). */
  path: string | null;
}
const HOME: Crumb = { label: 'Dashboard', path: '/home/dashboard' };
/** Pages that are not in the sidebar. */
const EXTRA_LABELS: Record<string, string> = { notifications: 'Notifications', profile: 'Your profile' };
/** Pages that open from a list page, so the list is the step before them. */
const PARENT: Record<string, string> = { 'new-bill': 'bills', 'new-quote': 'quotes' };
/** List pages whose rows open at /home/<list>/<id>. */
const HAS_DETAIL = new Set(['bills', 'quotes', 'returns', 'credit', 'referrals']);
function labelOf(segment: string): string | null {
  return TENANT_NAV.find(item => item.path === `/home/${segment}`)?.label ?? EXTRA_LABELS[segment] ?? null;
}
/**
 * The trail for an address, from the dashboard down to the page. `detail` is the name of the record being shown (a bill
 * number or a customer), which only the page knows. The dashboard and unknown pages have no trail.
 */
export function buildCrumbs(url: string, detail: string | null): Crumb[] {
  const segments = url.split(/[?#]/)[0].split('/').filter(Boolean);
  const home = segments.indexOf('home');
  const rest = home === -1 ? [] : segments.slice(home + 1);
  const first = rest[0];
  if (!first || first === 'dashboard') {
    return [];
  }
  const label = labelOf(first);
  if (!label) {
    return [];
  }
  const trail: Crumb[] = [HOME];
  if (first === 'settings') {
    const section = SETTINGS_SECTIONS.find(candidate => candidate.path === (rest[1] ?? SETTINGS_SECTIONS[0].path));
    trail.push({ label, path: '/home/settings' });
    trail.push({ label: section?.label ?? SETTINGS_SECTIONS[0].label, path: null });
    return trail;
  }
  const parent = PARENT[first];
  if (parent) {
    trail.push({ label: labelOf(parent) ?? '', path: `/home/${parent}` });
    trail.push({ label, path: null });
    return trail;
  }
  if (HAS_DETAIL.has(first) && rest[1]) {
    trail.push({ label, path: `/home/${first}` });
    const record = detail ?? 'Details';
    if (rest[2] === 'return') {
      trail.push({ label: record, path: `/home/${first}/${rest[1]}` });
      trail.push({ label: 'Return items', path: null });
    } else {
      trail.push({ label: record, path: null });
    }
    return trail;
  }
  trail.push({ label, path: null });
  return trail;
}
