import { Component } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { Router, provideRouter } from '@angular/router';
import { AuthService } from '../../../core/auth/auth.service';
import { DashboardService } from '../../../core/dashboard/dashboard.service';
import { Notifier } from '../../../core/notifier.service';
import { TenantService } from '../../../core/tenant/tenant.service';
import { InventoryService } from '../inventory/inventory.service';
import { TenantShellComponent } from './tenant-shell.component';

@Component({ template: 'page' })
class PageStub {}

describe('TenantShellComponent', () => {
  async function setup(permissions: string[] = [], desktop = false) {
    if (desktop) {
      spyOn(window, 'matchMedia').and.returnValue({ matches: false, addEventListener: () => undefined } as unknown as MediaQueryList);
    }
    TestBed.configureTestingModule({
      providers: [
        provideRouter([
          {
            path: '',
            component: TenantShellComponent,
            children: [
              { path: 'dashboard', data: { wide: true }, component: PageStub },
              { path: 'products', component: PageStub }
            ]
          }
        ]),
        { provide: AuthService, useValue: { can: (permission: string) => permissions.includes(permission), profile: () => (permissions.length ? { fullName: 'Asha Rao', roleName: 'Admin' } : null) } },
        { provide: TenantService, useValue: { current: () => null, link: (path: string) => path } },
        { provide: Notifier, useValue: { error: () => undefined } },
        { provide: InventoryService, useValue: { summary: () => Promise.resolve({ outVariants: 2, lowVariants: 5, variants: 9, locations: 1 }) } },
        { provide: DashboardService, useValue: { recentActivity: () => Promise.resolve([]) } }
      ]
    });
    const router = TestBed.inject(Router);
    await router.navigateByUrl('/dashboard');
    const fixture = TestBed.createComponent(TenantShellComponent);
    fixture.detectChanges();
    return { router, fixture, host: fixture.nativeElement as HTMLElement };
  }

  it('lets a wide page use the full width without the outer card, and restores both on other pages', async () => {
    const { router, fixture, host } = await setup();
    expect(host.querySelector('.pf-page')?.classList).toContain('pf-page--wide');
    expect(host.querySelector('.pf-card')?.classList).toContain('pf-card--bare');
    await router.navigateByUrl('/products');
    fixture.detectChanges();
    expect(host.querySelector('.pf-page')?.classList).not.toContain('pf-page--wide');
    expect(host.querySelector('.pf-card')?.classList).not.toContain('pf-card--bare');
  });

  it('shows the greeting chip, settings gear and an alerts badge on a wide screen', async () => {
    const { fixture, host } = await setup(['stock.view', 'settings.manage'], true);
    await new Promise(resolve => setTimeout(resolve, 50));
    fixture.detectChanges();
    expect(host.querySelector('.user-hello')?.textContent).toMatch(/^Good (morning|afternoon|evening)$/);
    expect(host.querySelector('.user-name')?.textContent).toBe('Asha Rao');
    expect(host.querySelector('a[aria-label="Workspace settings"]')).not.toBeNull();
    expect(host.querySelector('.bell .badge')?.textContent?.trim()).toBe('7');
    expect(host.querySelector('.bell .badge')?.classList).toContain('is-bad');
    expect(host.querySelector('.bell')?.getAttribute('aria-label')).toBe('Alerts, 7 items need attention');
  });

  it('hides the gear and bell without the permissions, and opens the account panel from the chip', async () => {
    const { fixture, host } = await setup(['products.view'], true);
    expect(host.querySelector('a[aria-label="Workspace settings"]')).toBeNull();
    expect(host.querySelector('.bell')).toBeNull();
    host.querySelector<HTMLButtonElement>('button.user')?.click();
    fixture.detectChanges();
    expect(fixture.componentInstance.accountOpen()).toBeTrue();
  });

  it('shows only the avatar, with a dot for alerts, on a narrow screen', async () => {
    const { fixture, host } = await setup(['stock.view', 'settings.manage']);
    spyOn(console, 'error');
    await new Promise(resolve => setTimeout(resolve, 50));
    fixture.componentInstance.compact.set(true);
    fixture.detectChanges();
    expect(host.querySelector('.user-name')).toBeNull();
    expect(host.querySelector('.bell')).toBeNull();
    expect(host.querySelector('.user .dot')).not.toBeNull();
  });
});
