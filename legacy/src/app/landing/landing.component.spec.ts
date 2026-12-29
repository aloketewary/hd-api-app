import { TestBed } from '@angular/core/testing';
import { provideRouter, Router } from '@angular/router';
import { LandingComponent } from './landing.component';

describe('LandingComponent', () => {
  let component: LandingComponent;
  let router: Router;

  beforeEach(() => {
    TestBed.configureTestingModule({ imports: [LandingComponent], providers: [provideRouter([])] });
    router = TestBed.inject(Router);
    spyOn(router, 'navigateByUrl').and.resolveTo(true);
    component = TestBed.createComponent(LandingComponent).componentInstance;
  });

  it('opens the workspace named by a valid address, ignoring case and slashes', () => {
    component.address = ' /Nandi-Hardware/ ';
    component.open();
    expect(router.navigateByUrl).toHaveBeenCalledOnceWith('/nandi-hardware');
    expect(component.errorMessage).toBeNull();
  });

  it('shows an error and stays put for a bad or reserved address', () => {
    ['', 'ab', 'bad address', 'platform'].forEach(value => {
      component.address = value;
      component.open();
      expect(component.errorMessage).withContext(value).toContain('Enter the address');
    });
    expect(router.navigateByUrl).not.toHaveBeenCalled();
  });

  it('links the Platform button to the platform login page', () => {
    const fixture = TestBed.createComponent(LandingComponent);
    fixture.detectChanges();
    const link: HTMLAnchorElement = fixture.nativeElement.querySelector('a.landing-platform');
    expect(link.textContent.trim()).toBe('Platform');
    expect(link.getAttribute('href')).toBe('/platform/login');
  });
});
