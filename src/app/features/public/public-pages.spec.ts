import { TestBed } from '@angular/core/testing';
import { provideRouter } from '@angular/router';
import { AboutComponent } from './about/about.component';
import { PrivacyComponent } from './privacy/privacy.component';
import { TermsComponent } from './terms/terms.component';
describe('public pages', () => {
  const cases = [
    { name: 'About', component: AboutComponent, heading: 'Software for the hardware counter', title: 'About | HardwareDash' },
    { name: 'Privacy', component: PrivacyComponent, heading: 'Privacy', title: 'Privacy | HardwareDash' },
    { name: 'Terms', component: TermsComponent, heading: 'Terms of use', title: 'Terms of use | HardwareDash' }
  ];
  cases.forEach(({ name, component, heading, title }) => {
    it(`${name} shows its heading, sets the page title and has the shared nav and footer`, () => {
      TestBed.configureTestingModule({ imports: [component], providers: [provideRouter([])] });
      const fixture = TestBed.createComponent(component);
      fixture.detectChanges();
      const host = fixture.nativeElement as HTMLElement;
      expect(host.querySelector('h1')?.textContent?.trim()).toBe(heading);
      expect(document.title).toBe(title);
      const hrefs = Array.from(host.querySelectorAll('footer a')).map(a => a.getAttribute('href'));
      expect(hrefs).toEqual(jasmine.arrayContaining(['/about', '/contact', '/privacy', '/terms']));
      expect(host.querySelector('a[href="/platform/login"]')).not.toBeNull();
    });
  });
});
