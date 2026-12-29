import { Component, OnInit } from '@angular/core';
import { UntypedFormBuilder, UntypedFormGroup, ValidationErrors, AbstractControl, Validators } from '@angular/forms';
import { Router } from '@angular/router';
import { environment } from 'src/environments/environment';
import { SnackBarService } from 'src/app/shared/service/common/snack-bar/snack-bar.service';
import { isValidTenantSlug, normalizeTenantSlug, suggestTenantSlug } from 'src/app/shared/util/tenant-slug';
import { PlatformService, PlatformTenant } from '../../service/platform.service';

export function validWorkspaceAddress(control: AbstractControl): ValidationErrors | null {
  const value = normalizeTenantSlug(control.value);
  // An empty address is reported by the required validator instead.
  if (!value) {
    return null;
  }
  return isValidTenantSlug(value) ? null : { slugInvalid: true };
}

@Component({
  selector: 'app-platform-dashboard',
  templateUrl: './platform-dashboard.component.html',
  styleUrls: ['./platform-dashboard.component.scss'],
  standalone: false
})
export class PlatformDashboardComponent implements OnInit {
  readonly baseUrl = environment.APP_BASE_URL;
  tenants: PlatformTenant[] = [];
  loading = true;
  loadError: string | null = null;
  createForm: UntypedFormGroup;
  creating = false;
  submitted = false;
  createError: string | null = null;
  /** Slugs whose status change is in flight, so a double click cannot send two requests. */
  readonly changing = new Set<string>();
  private slugEdited = false;

  constructor(
    private formBuilder: UntypedFormBuilder,
    private platform: PlatformService,
    private router: Router,
    private snackBar: SnackBarService
  ) {
    this.createForm = this.formBuilder.group({
      name: ['', [Validators.required, Validators.maxLength(200)]],
      slug: ['', [Validators.required, validWorkspaceAddress]],
      adminFullName: ['', [Validators.required, Validators.maxLength(200)]],
      adminEmail: ['', [Validators.required, Validators.email]]
    });
    this.createForm.controls.name.valueChanges.subscribe((name: string) => {
      if (!this.slugEdited) {
        this.createForm.controls.slug.setValue(suggestTenantSlug(name), { emitEvent: false });
      }
    });
  }

  ngOnInit(): void {
    void this.load();
  }

  get slug(): string {
    return normalizeTenantSlug(this.createForm.controls.slug.value);
  }

  onSlugInput(): void {
    this.slugEdited = true;
  }

  fieldError(name: 'name' | 'slug' | 'adminFullName' | 'adminEmail'): string | null {
    const control = this.createForm.controls[name];
    if (!control.touched && !this.submitted) {
      return null;
    }
    if (control.hasError('required')) {
      return 'This field is required.';
    }
    if (control.hasError('email')) {
      return 'Enter a valid email address.';
    }
    if (control.hasError('slugInvalid')) {
      return 'Use 3 to 40 lowercase letters, numbers and single hyphens. Some words are reserved.';
    }
    if (control.hasError('slugTaken')) {
      return 'This address is already used. Choose another.';
    }
    if (control.hasError('maxlength')) {
      return 'Use 200 characters at most.';
    }
    return null;
  }

  async load(): Promise<void> {
    this.loading = true;
    this.loadError = null;
    try {
      this.tenants = await this.platform.listTenants();
    } catch (error) {
      console.error('Could not load workspaces.', error);
      this.loadError = 'Workspaces could not be loaded. Try again.';
    } finally {
      this.loading = false;
    }
  }

  async createTenant(): Promise<void> {
    if (this.creating) {
      return;
    }
    this.submitted = true;
    this.createError = null;
    if (this.createForm.invalid) {
      this.createForm.markAllAsTouched();
      return;
    }
    this.creating = true;
    try {
      const { name, adminFullName, adminEmail } = this.createForm.value;
      await this.platform.createTenant({
        name: name.trim(),
        slug: this.slug,
        adminFullName: adminFullName.trim(),
        adminEmail: adminEmail.trim()
      });
      this.snackBar.open(`Workspace created. An invitation was sent to ${adminEmail.trim()}.`);
      this.createForm.reset({ name: '', slug: '', adminFullName: '', adminEmail: '' });
      this.slugEdited = false;
      this.submitted = false;
      await this.load();
    } catch (error) {
      const message = (error as { message?: string })?.message || 'The workspace could not be created. Try again.';
      if (/address is already used/i.test(message)) {
        this.createForm.controls.slug.setErrors({ slugTaken: true });
        this.createForm.controls.slug.markAsTouched();
      } else {
        this.createError = message;
      }
    } finally {
      this.creating = false;
    }
  }

  async toggleStatus(tenant: PlatformTenant): Promise<void> {
    if (this.changing.has(tenant.slug)) {
      return;
    }
    const next = tenant.status === 'active' ? 'suspended' : 'active';
    this.changing.add(tenant.slug);
    try {
      await this.platform.setStatus(tenant.slug, next);
      tenant.status = next;
      this.snackBar.open(next === 'suspended' ? `${tenant.name} is suspended.` : `${tenant.name} is active again.`);
    } catch (error) {
      console.error('Status change failed.', error);
      this.snackBar.open(`Could not change the status of ${tenant.name}. Try again.`);
    } finally {
      this.changing.delete(tenant.slug);
    }
  }

  async signOut(): Promise<void> {
    try {
      await this.platform.signOut();
    } catch (error) {
      console.error('Sign-out failed.', error);
    }
    await this.router.navigate(['/platform/login']);
  }
}
