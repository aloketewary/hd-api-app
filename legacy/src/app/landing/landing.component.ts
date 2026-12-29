import { Component } from '@angular/core';
import { FormsModule } from '@angular/forms';
import { Router, RouterLink } from '@angular/router';
import { OptimusImportModule } from '../optimus-import/optimus-import.module';
import { isValidTenantSlug, normalizeTenantSlug } from '../shared/util/tenant-slug';

/**
 * Public home page at "/". Explains the product, sends platform staff to their login,
 * and lets a shop's people open their workspace by its address.
 */
@Component({
  selector: 'app-landing',
  templateUrl: './landing.component.html',
  styleUrls: ['./landing.component.scss'],
  imports: [FormsModule, RouterLink, OptimusImportModule]
})
export class LandingComponent {
  address = '';
  errorMessage: string | null = null;
  readonly host = typeof location === 'undefined' ? '' : location.host;

  constructor(private router: Router) {}

  open(): void {
    const slug = normalizeTenantSlug(this.address).replace(/^\/+|\/+$/g, '');
    if (!isValidTenantSlug(slug)) {
      this.errorMessage = 'Enter the address you were given, for example nandi-hardware.';
      return;
    }
    this.errorMessage = null;
    void this.router.navigateByUrl(`/${slug}`);
  }
}
