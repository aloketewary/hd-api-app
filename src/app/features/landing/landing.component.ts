import { ChangeDetectionStrategy, Component, inject } from '@angular/core';
import { FormsModule } from '@angular/forms';
import { Router, RouterLink } from '@angular/router';
import { UI } from '../../core/ui';
import { SalesTarget, TopProduct } from '../../core/dashboard/dashboard.service';
import { ThemeService } from '../../core/theme/theme.service';
import { isValidTenantSlug, normalizeTenantSlug } from '../../core/tenant/tenant-slug';
import { KpiCard, KpiCardComponent } from '../tenant/dashboard/widgets/kpi-card.component';
import { TargetGaugeComponent } from '../tenant/dashboard/widgets/target-gauge.component';
import { TopProductsComponent } from '../tenant/dashboard/widgets/top-products.component';
/**
 * Public home page at "/". Explains the product, sends platform staff to their login,
 * and lets a shop's people open their workspace by its address.
 * The preview in the hero is made of the real dashboard widgets, filled with sample numbers.
 */
@Component({
  changeDetection: ChangeDetectionStrategy.Eager,
  selector: 'app-landing',
  templateUrl: './landing.component.html',
  styleUrls: ['./landing.component.scss'],
  imports: [FormsModule, RouterLink, KpiCardComponent, TargetGaugeComponent, TopProductsComponent, ...UI]
})
export class LandingComponent {
  readonly theme = inject(ThemeService);
  address = '';
  errorMessage: string | null = null;
  readonly host = typeof location === 'undefined' ? '' : location.host;
  /** Sample numbers for the hero preview. They are not real shop data. */
  readonly sampleKpis: readonly KpiCard[] = [
    { label: 'Sales today', value: '48,250.00', hint: '23 bills', icon: 'receipt', state: 'ready' },
    { label: 'On credit', value: '126.4k', hint: 'Owed by customers', icon: 'wallet', state: 'ready' },
    { label: 'Low stock items', value: '7', hint: 'At or under the reorder level', icon: 'exclamation-triangle', state: 'ready', tone: 'warn' }
  ];
  readonly sampleProducts: readonly TopProduct[] = [
    { variantId: 'a', productName: 'Cement', variantName: '50 kg bag', unitSymbol: 'bag', quantity: 300, revenue: 84000, bills: 60 },
    { variantId: 'b', productName: 'Hex bolt', variantName: 'M8 x 40', unitSymbol: 'pc', quantity: 255, revenue: 71500, bills: 52 },
    { variantId: 'c', productName: 'Wood screw', variantName: '4 x 30', unitSymbol: 'pc', quantity: 210, revenue: 59000, bills: 44 }
  ];
  readonly sampleTarget: SalesTarget = { target: 1200000, salesMonth: 640000, dayOfMonth: 19, daysInMonth: 31 };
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
