import { Component } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { Router, RouterOutlet, provideRouter } from '@angular/router';
import { TenantService } from '../../../core/tenant/tenant.service';
import { SETTINGS_SECTIONS, SettingsPageComponent } from './settings-page.component';

@Component({ template: 'section' })
class SectionStub {}
@Component({ imports: [RouterOutlet], template: '<router-outlet />' })
class RootStub {}

describe('SettingsPageComponent', () => {
  async function setup(url: string) {
    TestBed.configureTestingModule({
      providers: [
        provideRouter([{ path: 'home/settings', component: SettingsPageComponent, children: SETTINGS_SECTIONS.map(section => ({ path: section.path, component: SectionStub })) }]),
        { provide: TenantService, useValue: { link: (path: string) => path } }
      ]
    });
    await TestBed.inject(Router).navigateByUrl(url);
    const fixture = TestBed.createComponent(RootStub);
    fixture.detectChanges();
    await fixture.whenStable();
    fixture.detectChanges();
    return fixture.nativeElement as HTMLElement;
  }

  it('lists every section as a link, and marks the open one', async () => {
    const host = await setup('/home/settings/regional');
    const links = Array.from(host.querySelectorAll<HTMLAnchorElement>('nav[aria-label="Settings sections"] a'));
    expect(links.map(link => link.textContent?.trim())).toEqual(['General', 'Business', 'Regional', 'Documents', 'Bill formats', 'Stock', 'Security']);
    expect(links.map(link => link.getAttribute('href'))).toEqual(['/home/settings/general', '/home/settings/business', '/home/settings/regional', '/home/settings/documents', '/home/settings/bill-formats', '/home/settings/stock', '/home/settings/security']);
    expect(links.filter(link => link.getAttribute('aria-current') === 'page').map(link => link.textContent?.trim())).toEqual(['Regional']);
    expect(host.querySelector('h1')?.textContent).toContain('Settings');
  });
});
