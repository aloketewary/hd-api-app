import { TestBed } from '@angular/core/testing';
import { provideRouter } from '@angular/router';
import { TenantService } from '../../core/tenant/tenant.service';
import { buildCrumbs } from './breadcrumbs';
import { BreadcrumbsComponent } from './breadcrumbs.component';
const labels = (url: string, detail: string | null = null) => buildCrumbs(url, detail).map(crumb => crumb.label);
describe('breadcrumb trail', () => {
  it('has no trail on the dashboard, the workspace root or an unknown page', () => {
    expect(buildCrumbs('/nandi/home/dashboard', null)).toEqual([]);
    expect(buildCrumbs('/nandi/home', null)).toEqual([]);
    expect(buildCrumbs('/nandi/auth/login', null)).toEqual([]);
    expect(buildCrumbs('/nandi/home/nowhere', null)).toEqual([]);
  });
  it('lists the dashboard, then the page, with only the last step not a link', () => {
    expect(buildCrumbs('/nandi/home/products?q=nail#top', null)).toEqual([
      { label: 'Dashboard', path: '/home/dashboard' },
      { label: 'Products', path: null }
    ]);
    expect(labels('/nandi/home/parties')).toEqual(['Dashboard', 'Contacts']);
    expect(labels('/nandi/home/users')).toEqual(['Dashboard', 'People']);
    expect(labels('/nandi/home/notifications')).toEqual(['Dashboard', 'Notifications']);
    expect(labels('/nandi/home/profile')).toEqual(['Dashboard', 'Your profile']);
  });
  it('puts the list before a record and names the record from the page', () => {
    expect(buildCrumbs('/nandi/home/bills/b1', 'MS/2026-27/00001')).toEqual([
      { label: 'Dashboard', path: '/home/dashboard' },
      { label: 'Bills', path: '/home/bills' },
      { label: 'MS/2026-27/00001', path: null }
    ]);
    expect(labels('/nandi/home/credit/p1', 'Ramesh Traders')).toEqual(['Dashboard', 'Credit', 'Ramesh Traders']);
    expect(labels('/nandi/home/returns/n1', 'CMS/2026-27/00001')).toEqual(['Dashboard', 'Returns', 'CMS/2026-27/00001']);
    expect(labels('/nandi/home/quotes/q1')).toEqual(['Dashboard', 'Quotations', 'Details']);
  });
  it('links back to the bill from the return page', () => {
    expect(buildCrumbs('/nandi/home/bills/b1/return', 'MS/2026-27/00001')).toEqual([
      { label: 'Dashboard', path: '/home/dashboard' },
      { label: 'Bills', path: '/home/bills' },
      { label: 'MS/2026-27/00001', path: '/home/bills/b1' },
      { label: 'Return items', path: null }
    ]);
  });
  it('puts the list before a new bill or quotation', () => {
    expect(labels('/nandi/home/new-bill')).toEqual(['Dashboard', 'Bills', 'New bill']);
    expect(labels('/nandi/home/new-quote')).toEqual(['Dashboard', 'Quotations', 'New quotation']);
  });
  it('shows the Settings section by name, and the first section when none is in the address', () => {
    expect(buildCrumbs('/nandi/home/settings/bill-formats', null)).toEqual([
      { label: 'Dashboard', path: '/home/dashboard' },
      { label: 'Settings', path: '/home/settings' },
      { label: 'Bill formats', path: null }
    ]);
    expect(labels('/nandi/home/settings')).toEqual(['Dashboard', 'Settings', 'General']);
  });
});
describe('BreadcrumbsComponent', () => {
  function render(items: { label: string; path: string | null }[]): HTMLElement {
    TestBed.configureTestingModule({
      providers: [provideRouter([]), { provide: TenantService, useValue: { link: (path: string) => `/nandi${path}` } }]
    });
    const fixture = TestBed.createComponent(BreadcrumbsComponent);
    fixture.componentRef.setInput('items', items);
    fixture.detectChanges();
    return fixture.nativeElement as HTMLElement;
  }
  it('links every step but the last, and marks the last as the current page', () => {
    const host = render([{ label: 'Dashboard', path: '/home/dashboard' }, { label: 'Bills', path: '/home/bills' }, { label: 'MS/1', path: null }]);
    expect(host.querySelector('nav')?.getAttribute('aria-label')).toBe('Breadcrumb');
    expect(Array.from(host.querySelectorAll('a')).map(link => link.getAttribute('href'))).toEqual(['/nandi/home/dashboard', '/nandi/home/bills']);
    expect(host.querySelector('[aria-current="page"]')?.textContent).toBe('MS/1');
  });
  it('shows nothing for an empty trail', () => {
    expect(render([]).querySelector('nav')).toBeNull();
  });
});
