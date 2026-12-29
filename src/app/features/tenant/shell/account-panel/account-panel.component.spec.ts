import { Component } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { provideRouter } from '@angular/router';
import { AuthService } from '../../../../core/auth/auth.service';
import { DashboardService } from '../../../../core/dashboard/dashboard.service';
import { ThemeService } from '../../../../core/theme/theme.service';
import { TenantService } from '../../../../core/tenant/tenant.service';
import { InventoryService } from '../../inventory/inventory.service';
import { AccountPanelComponent } from './account-panel.component';

@Component({ template: '' })
class PageStub {}

describe('AccountPanelComponent', () => {
  let data: jasmine.SpyObj<DashboardService>;
  let inventory: jasmine.SpyObj<InventoryService>;
  const flush = () => new Promise(resolve => setTimeout(resolve, 50));

  function create(permissions: string[]) {
    TestBed.configureTestingModule({
      providers: [
        provideRouter([{ path: '**', component: PageStub }]),
        { provide: DashboardService, useValue: data },
        { provide: InventoryService, useValue: inventory },
        { provide: ThemeService, useValue: { dark: () => false, toggle: jasmine.createSpy('toggle') } },
        {
          provide: AuthService,
          useValue: {
            can: (permission: string) => permissions.includes(permission),
            profile: () => ({ fullName: 'Asha Rao', roleName: 'Warehouse' })
          }
        },
        { provide: TenantService, useValue: { current: () => null, link: (path: string) => `/acme${path}` } }
      ]
    });
    const fixture = TestBed.createComponent(AccountPanelComponent);
    fixture.detectChanges();
    return fixture;
  }
  async function openIt(fixture: ReturnType<typeof create>) {
    fixture.componentRef.setInput('open', true);
    fixture.detectChanges();
    await flush();
    fixture.detectChanges();
    return document.body;
  }

  beforeEach(() => {
    data = jasmine.createSpyObj<DashboardService>('DashboardService', ['recentActivity']);
    inventory = jasmine.createSpyObj<InventoryService>('InventoryService', ['summary', 'listStock']);
    inventory.listStock.and.resolveTo({ rows: [], total: 0 });
    data.recentActivity.and.resolveTo([]);
    inventory.summary.and.resolveTo({ outVariants: 2, lowVariants: 5, variants: 9, locations: 1 });
  });

  it('loads nothing until it is opened', async () => {
    create(['stock.view']);
    await flush();
    expect(inventory.summary).not.toHaveBeenCalled();
    expect(data.recentActivity).not.toHaveBeenCalled();
  });

  it('shows the profile, alerts, activity and actions to someone with stock and settings access', async () => {
    const body = await openIt(create(['stock.view', 'settings.manage']));
    const text = body.textContent ?? '';
    expect(text).toContain('Asha Rao');
    expect(text).toContain('Warehouse');
    expect(text).toContain('2 items have nothing left');
    expect(text).toContain('5 items are at or under');
    expect(text).toContain('No stock changes yet.');
    expect(text).toContain('Workspace settings');
    expect(text).toContain('Dark mode');
    expect(text).toContain('Sign out');
    expect(data.recentActivity).toHaveBeenCalledWith(5);
    expect(body.querySelector<HTMLAnchorElement>('a[href="/acme/home/settings"]')).not.toBeNull();
    expect(body.querySelector<HTMLAnchorElement>('a[href="/acme/home/profile"]')).not.toBeNull();
  });

  it('leaves out alerts, activity and settings without the permissions, and never asks for the data', async () => {
    const body = await openIt(create([]));
    const text = body.textContent ?? '';
    expect(text).not.toContain('Alerts');
    expect(text).not.toContain('Recent activity');
    expect(text).not.toContain('Workspace settings');
    expect(text).toContain('Sign out');
    expect(inventory.summary).not.toHaveBeenCalled();
    expect(data.recentActivity).not.toHaveBeenCalled();
  });

  it('says when activity cannot be loaded', async () => {
    spyOn(console, 'error');
    data.recentActivity.and.rejectWith(new Error('offline'));
    const body = await openIt(create(['stock.view']));
    expect(body.textContent).toContain('Recent activity could not be loaded.');
  });

  it('closes when a link is followed and tells the shell to sign out', async () => {
    const fixture = create(['stock.view']);
    const body = await openIt(fixture);
    const signedOut = jasmine.createSpy('signOut');
    fixture.componentInstance.signOut.subscribe(signedOut);
    Array.from(body.querySelectorAll<HTMLButtonElement>('button.row')).find(button => button.textContent?.includes('Sign out'))?.click();
    expect(signedOut).toHaveBeenCalled();
    const link = body.querySelector<HTMLAnchorElement>('a[href="/acme/home/profile"]');
    link?.addEventListener('click', event => event.preventDefault());
    link?.click();
    expect(fixture.componentInstance.open()).toBeFalse();
  });
});
