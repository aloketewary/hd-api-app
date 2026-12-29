import { Component } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { Router, provideRouter } from '@angular/router';
import { AuthService } from '../../../core/auth/auth.service';
import { Notifier } from '../../../core/notifier.service';
import { TenantService } from '../../../core/tenant/tenant.service';
import { TenantShellComponent } from './tenant-shell.component';

@Component({ template: 'page' })
class PageStub {}

describe('TenantShellComponent page width', () => {
  async function setup() {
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
        { provide: AuthService, useValue: { can: () => true, profile: () => null } },
        { provide: TenantService, useValue: { current: () => null, link: (path: string) => path } },
        { provide: Notifier, useValue: { error: () => undefined } }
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
});
