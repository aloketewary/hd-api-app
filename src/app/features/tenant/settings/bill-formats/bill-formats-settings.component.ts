import { ChangeDetectionStrategy, Component, OnInit, inject } from '@angular/core';
import { FormsModule } from '@angular/forms';
import { DialogModule } from '@openng/optimus-ui/dialog';
import { Notifier } from '../../../../core/notifier.service';
import { TenantService } from '../../../../core/tenant/tenant.service';
import { UI } from '../../../../core/ui';
import { EmptyStateComponent } from '../../../../shared/empty-state/empty-state.component';
import { SkeletonComponent } from '../../../../shared/skeleton/skeleton.component';
import { BILL_FORMATS, BillFormat, PRINTER_LABEL, formatById, resolveFormats } from '../../billing/bill-formats';
import { BillFormatsService } from '../../billing/bill-formats.service';
import { PrintPreviewComponent } from '../../billing/print-preview/print-preview.component';
import { sampleBill } from '../../billing/bill-sample';
import { BillDetail } from '../../billing/bills.service';
import { inventoryErrorMessage } from '../../inventory/inventory.service';
/** One location's choices while they are being edited. */
interface LocationChoice {
  id: string;
  name: string;
  /** Ids offered, in catalog order. */
  enabled: string[];
  defaultId: string;
  /** What is saved, to tell whether anything changed. */
  savedKey: string;
  saving: boolean;
  error: string | null;
}
const keyOf = (enabled: readonly string[], defaultId: string): string => `${enabled.join(',')}|${defaultId}`;
/**
 * Bill formats tab of Settings. Each location lists the formats its people may use to view and print a bill, and which one
 * comes first. A shop with one thermal printer offers one format. A shop with a laser printer and a thermal one offers both.
 */
@Component({
  changeDetection: ChangeDetectionStrategy.Eager,
  selector: 'app-bill-formats-settings',
  templateUrl: './bill-formats-settings.component.html',
  styleUrls: ['../settings-section.scss', './bill-formats-settings.component.scss'],
  imports: [FormsModule, DialogModule, PrintPreviewComponent, EmptyStateComponent, SkeletonComponent, ...UI]
})
export class BillFormatsSettingsComponent implements OnInit {
  private readonly service = inject(BillFormatsService);
  private readonly notifier = inject(Notifier);
  private readonly tenants = inject(TenantService);
  readonly formats = BILL_FORMATS;
  readonly printerLabel = PRINTER_LABEL;
  locations: LocationChoice[] = [];
  loading = true;
  loadError: string | null = null;
  previewOpen = false;
  previewFormat: BillFormat | null = null;
  previewBill: BillDetail | null = null;
  ngOnInit(): void {
    void this.load();
  }
  async load(): Promise<void> {
    this.loading = true;
    this.loadError = null;
    try {
      const rows = await this.service.list();
      this.locations = rows
        .filter(row => row.isActive)
        .map(row => {
          const resolved = resolveFormats(row.formatIds, row.defaultId);
          const enabled = BILL_FORMATS.filter(format => resolved.formats.includes(format)).map(format => format.id);
          return { id: row.id, name: row.name, enabled, defaultId: resolved.defaultFormat.id, savedKey: keyOf(enabled, resolved.defaultFormat.id), saving: false, error: null };
        });
    } catch (error) {
      console.error('Could not load the bill formats.', error);
      this.loadError = 'The bill formats could not be loaded. Try again.';
    } finally {
      this.loading = false;
    }
  }
  isOn(choice: LocationChoice, format: BillFormat): boolean {
    return choice.enabled.includes(format.id);
  }
  /** The only format left on cannot be switched off, so a location always has something to print with. */
  isLast(choice: LocationChoice, format: BillFormat): boolean {
    return choice.enabled.length === 1 && this.isOn(choice, format);
  }
  toggle(choice: LocationChoice, format: BillFormat, on: boolean): void {
    const next = BILL_FORMATS.filter(candidate => candidate.id === format.id ? on : this.isOn(choice, candidate)).map(candidate => candidate.id);
    if (next.length === 0) {
      return;
    }
    choice.enabled = next;
    if (!next.includes(choice.defaultId)) {
      choice.defaultId = next[0];
    }
    choice.error = null;
  }
  makeDefault(choice: LocationChoice, format: BillFormat): void {
    if (this.isOn(choice, format)) {
      choice.defaultId = format.id;
      choice.error = null;
    }
  }
  isDirty(choice: LocationChoice): boolean {
    return keyOf(choice.enabled, choice.defaultId) !== choice.savedKey;
  }
  async save(choice: LocationChoice): Promise<void> {
    if (choice.saving || !this.isDirty(choice)) {
      return;
    }
    choice.saving = true;
    choice.error = null;
    try {
      await this.service.save(choice.id, choice.enabled, choice.defaultId);
      choice.savedKey = keyOf(choice.enabled, choice.defaultId);
      this.notifier.info(`Bill formats for ${choice.name} were saved.`);
    } catch (error) {
      console.error('Saving the bill formats failed.', error);
      choice.error = inventoryErrorMessage(error, 'The bill formats could not be saved. Try again.');
    } finally {
      choice.saving = false;
    }
  }
  preview(choice: LocationChoice, format: BillFormat): void {
    const tenant = this.tenants.current();
    this.previewBill = sampleBill(tenant?.theme.appName || tenant?.name || 'Your business', choice.name);
    this.previewFormat = formatById(format.id);
    this.previewOpen = true;
  }
}
