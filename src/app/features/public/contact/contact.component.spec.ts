import { TestBed } from '@angular/core/testing';
import { provideRouter } from '@angular/router';
import { environment } from 'src/environments/environment';
import { ContactComponent } from './contact.component';
describe('ContactComponent', () => {
  function create() {
    TestBed.configureTestingModule({ imports: [ContactComponent], providers: [provideRouter([])] });
    const fixture = TestBed.createComponent(ContactComponent);
    const component = fixture.componentInstance;
    spyOn(component, 'openMail');
    fixture.detectChanges();
    return { fixture, component };
  }
  it('does not open the mail app while the form is incomplete, and shows what is missing', () => {
    const { fixture, component } = create();
    (fixture.nativeElement as HTMLElement).querySelector<HTMLButtonElement>('button[type=submit]')?.click();
    fixture.detectChanges();
    expect(component.openMail).not.toHaveBeenCalled();
    expect(component.sent()).toBeFalse();
    const text = (fixture.nativeElement as HTMLElement).textContent ?? '';
    expect(text).toContain('Enter your name.');
    expect(text).toContain('Enter your email address.');
    expect(text).toContain('Write a message.');
  });
  it('rejects a malformed email address', () => {
    const { component } = create();
    component.form.setValue({ name: 'Asha', email: 'not-an-email', shop: '', message: 'Hello' });
    component.submit();
    expect(component.openMail).not.toHaveBeenCalled();
    expect(component.fieldError('email')).toBe('Enter a valid email address.');
  });
  it('builds a mailto link to the contact address with the message and sender details', () => {
    const { component } = create();
    component.form.setValue({ name: 'Asha Rao', email: 'asha@nandi.test', shop: 'nandi-hardware', message: 'Can you set up a second godown?' });
    component.submit();
    expect(component.openMail).toHaveBeenCalledTimes(1);
    const url = new URL(component.mailtoUrl());
    expect(url.protocol).toBe('mailto:');
    expect(decodeURIComponent(url.pathname)).toBe(environment.CONTACT_EMAIL);
    expect(url.searchParams.get('subject')).toBe('HardwareDash enquiry from nandi-hardware');
    const body = url.searchParams.get('body') ?? '';
    expect(body).toContain('Can you set up a second godown?');
    expect(body).toContain('Reply to: asha@nandi.test');
    expect(body).toContain('Shop address: nandi-hardware');
    expect(component.sent()).toBeTrue();
  });
});
