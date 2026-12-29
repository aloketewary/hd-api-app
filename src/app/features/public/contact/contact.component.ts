import { ChangeDetectionStrategy, Component, inject, signal } from '@angular/core';
import { FormBuilder, ReactiveFormsModule, Validators } from '@angular/forms';
import { Title } from '@angular/platform-browser';
import { RouterLink } from '@angular/router';
import { environment } from 'src/environments/environment';
import { trimmedEmail } from '../../../core/validators';
import { PublicShellComponent } from '../public-shell/public-shell.component';
/**
 * Contact page. There is no mail service behind it, so the form builds an email in the visitor's own mail app,
 * addressed to environment.CONTACT_EMAIL.
 */
@Component({
  changeDetection: ChangeDetectionStrategy.Eager,
  selector: 'app-contact',
  templateUrl: './contact.component.html',
  imports: [PublicShellComponent, ReactiveFormsModule, RouterLink]
})
export class ContactComponent {
  private readonly fb = inject(FormBuilder);
  readonly email = environment.CONTACT_EMAIL;
  readonly sent = signal(false);
  private submitted = false;
  readonly form = this.fb.nonNullable.group({
    name: ['', [Validators.required, Validators.maxLength(120)]],
    email: ['', [Validators.required, trimmedEmail]],
    shop: ['', [Validators.maxLength(60)]],
    message: ['', [Validators.required, Validators.maxLength(2000)]]
  });
  constructor() {
    inject(Title).setTitle('Contact | HardwareDash');
  }
  fieldError(name: 'name' | 'email' | 'message'): string | null {
    const control = this.form.controls[name];
    if (!(control.touched || this.submitted) || control.valid) {
      return null;
    }
    if (control.hasError('required')) {
      return name === 'email' ? 'Enter your email address.' : name === 'name' ? 'Enter your name.' : 'Write a message.';
    }
    return name === 'email' ? 'Enter a valid email address.' : 'This is too long.';
  }
  submit(): void {
    this.submitted = true;
    if (this.form.invalid) {
      this.form.markAllAsTouched();
      document.querySelector<HTMLElement>('.pub-form [aria-invalid="true"]')?.focus();
      return;
    }
    this.openMail(this.mailtoUrl());
    this.sent.set(true);
  }
  /** The mailto: link for the filled-in form. */
  mailtoUrl(): string {
    const { name, email, shop, message } = this.form.getRawValue();
    const lines = [message.trim(), '', `From: ${name.trim()}`, `Reply to: ${email.trim()}`];
    if (shop.trim()) {
      lines.push(`Shop address: ${shop.trim()}`);
    }
    const subject = shop.trim() ? `HardwareDash enquiry from ${shop.trim()}` : 'HardwareDash enquiry';
    return `mailto:${this.email}?subject=${encodeURIComponent(subject)}&body=${encodeURIComponent(lines.join('\n'))}`;
  }
  /** Hands the link to the visitor's mail app. */
  openMail(url: string): void {
    window.location.href = url;
  }
}
