import { ChangeDetectionStrategy, Component, DestroyRef, OnDestroy, OnInit, inject } from '@angular/core';
import { takeUntilDestroyed } from '@angular/core/rxjs-interop';
import { ActivatedRoute } from '@angular/router';
import { skip } from 'rxjs';
import { FormsModule, ReactiveFormsModule, UntypedFormBuilder, UntypedFormGroup, Validators } from '@angular/forms';
import { DialogModule } from '@openng/optimus-ui/dialog';
import { FabActionsComponent } from '../../../shared/fab-actions/fab-actions.component';
import { PlatformPageHeaderComponent } from '../../platform/platform-page-header/platform-page-header.component';
import { ConfirmService } from '../../../core/confirm/confirm.service';
import { Notifier } from '../../../core/notifier.service';
import { UI } from '../../../core/ui';
import { indianPhone, validationMessage } from '../../../core/validators';
import { PartiesService, PartyKindFilter, PartyRow, partyErrorMessage } from './parties.service';
import { EmptyStateComponent } from '../../../shared/empty-state/empty-state.component';
import { SkeletonComponent } from '../../../shared/skeleton/skeleton.component';

const PAGE_SIZE = 25;
const GSTIN = /^[0-9]{2}[A-Z]{5}[0-9]{4}[A-Z][1-9A-Z]Z[0-9A-Z]$/;

/**
 * Customers, contractors and suppliers. Contacts are made inactive, never deleted, because bills will refer to them.
 */
@Component({
  changeDetection: ChangeDetectionStrategy.Eager,
  selector: 'app-parties',
  templateUrl: './parties.component.html',
  styleUrls: ['./parties.component.scss'],
  imports: [EmptyStateComponent, SkeletonComponent, FormsModule, ReactiveFormsModule, DialogModule, FabActionsComponent, PlatformPageHeaderComponent, ...UI]
})
export class PartiesComponent implements OnInit, OnDestroy {
  private readonly parties = inject(PartiesService);
  private readonly notifier = inject(Notifier);
  private readonly confirmDialog = inject(ConfirmService);
  readonly kinds: { label: string; value: PartyKindFilter }[] = [
    { label: 'All contacts', value: 'all' },
    { label: 'Customers', value: 'customer' },
    { label: 'Contractors', value: 'contractor' },
    { label: 'Suppliers', value: 'supplier' }
  ];
  rows: PartyRow[] = [];
  total = 0;
  offset = 0;
  /** The search box starts with ?q= from the address, which is how the search palette opens a filtered list. */
  private readonly route = inject(ActivatedRoute, { optional: true });
  private readonly destroyRef = inject(DestroyRef);
  search = this.route?.snapshot.queryParamMap.get('q') ?? '';
  kind: PartyKindFilter = 'all';
  includeInactive = false;
  loading = true;
  loadError: string | null = null;
  dialogOpen = false;
  editing: PartyRow | null = null;
  saving = false;
  submitted = false;
  saveError: string | null = null;
  readonly changing = new Set<string>();
  readonly form: UntypedFormGroup = inject(UntypedFormBuilder).group({
    name: ['', [Validators.required, Validators.maxLength(200)]],
    phone: ['', [Validators.maxLength(30), indianPhone]],
    email: ['', [Validators.maxLength(200), Validators.email]],
    gstin: ['', [Validators.pattern(GSTIN)]],
    address: ['', [Validators.maxLength(300)]],
    city: ['', [Validators.maxLength(100)]],
    notes: ['', [Validators.maxLength(500)]],
    isCustomer: [true],
    isContractor: [false],
    isSupplier: [false],
    isActive: [true]
  });
  private searchTimer: ReturnType<typeof setTimeout> | undefined;
  private loadToken = 0;

  get from(): number {
    return this.total === 0 ? 0 : this.offset + 1;
  }

  get to(): number {
    return Math.min(this.offset + PAGE_SIZE, this.total);
  }

  get filtered(): boolean {
    return this.search.trim() !== '' || this.kind !== 'all';
  }

  get noKind(): boolean {
    const value = this.form.getRawValue();
    return !value.isCustomer && !value.isContractor && !value.isSupplier;
  }

  ngOnInit(): void {
    // The search palette can open this page again with another ?q=, and the page is reused.
    this.route?.queryParamMap.pipe(skip(1), takeUntilDestroyed(this.destroyRef)).subscribe(params => {
      this.search = params.get('q') ?? '';
      this.applyFilters();
    });
    void this.load();
  }

  ngOnDestroy(): void {
    clearTimeout(this.searchTimer);
  }

  kindsOf(row: PartyRow): string[] {
    return [row.isCustomer ? 'Customer' : '', row.isContractor ? 'Contractor' : '', row.isSupplier ? 'Supplier' : ''].filter(Boolean);
  }

  onSearch(value: string): void {
    this.search = value;
    clearTimeout(this.searchTimer);
    this.searchTimer = setTimeout(() => this.applyFilters(), 300);
  }

  applyFilters(): void {
    clearTimeout(this.searchTimer);
    this.offset = 0;
    void this.load();
  }

  clearFilters(): void {
    this.search = '';
    this.kind = 'all';
    this.applyFilters();
  }

  page(direction: -1 | 1): void {
    this.offset = Math.max(0, this.offset + direction * PAGE_SIZE);
    void this.load();
  }

  async load(): Promise<void> {
    const token = ++this.loadToken;
    this.loading = true;
    this.loadError = null;
    try {
      const page = await this.parties.list({
        search: this.search.trim(),
        kind: this.kind,
        includeInactive: this.includeInactive,
        limit: PAGE_SIZE,
        offset: this.offset
      });
      if (token === this.loadToken) {
        this.rows = page.rows;
        this.total = page.total;
      }
    } catch (error) {
      if (token === this.loadToken) {
        console.error('Could not load contacts.', error);
        this.loadError = 'Contacts could not be loaded. Try again.';
      }
    } finally {
      if (token === this.loadToken) {
        this.loading = false;
      }
    }
  }

  fieldError(name: 'name' | 'phone' | 'email' | 'gstin' | 'address' | 'city' | 'notes'): string | null {
    const control = this.form.controls[name];
    if (!control.touched && !this.submitted) {
      return null;
    }
    if (control.hasError('required')) {
      return 'This field is required.';
    }
    if (control.hasError('maxlength')) {
      return `Use ${control.getError('maxlength').requiredLength} characters at most.`;
    }
    if (control.hasError('email')) {
      return 'Enter a valid email address.';
    }
    if (control.hasError('pattern')) {
      return 'A GSTIN has 15 letters and digits, for example 27AAPFU0939F1ZV.';
    }
    return validationMessage(control);
  }

  openNew(): void {
    this.editing = null;
    this.form.reset({
      name: '', phone: '', email: '', gstin: '', address: '', city: '', notes: '',
      isCustomer: true, isContractor: false, isSupplier: false, isActive: true
    });
    this.openDialog();
  }

  openEdit(row: PartyRow): void {
    this.editing = row;
    this.form.reset({
      name: row.name, phone: row.phone, email: row.email, gstin: row.gstin, address: row.address, city: row.city,
      notes: row.notes, isCustomer: row.isCustomer, isContractor: row.isContractor, isSupplier: row.isSupplier,
      isActive: row.isActive
    });
    this.openDialog();
  }

  async save(): Promise<void> {
    if (this.saving) {
      return;
    }
    this.submitted = true;
    this.saveError = null;
    this.form.controls['gstin'].setValue(String(this.form.controls['gstin'].value ?? '').trim().toUpperCase());
    if (this.form.invalid || this.noKind) {
      this.form.markAllAsTouched();
      return;
    }
    this.saving = true;
    try {
      const value = this.form.getRawValue();
      const text = (field: string) => String(value[field] ?? '').trim();
      const name = text('name');
      await this.parties.save(this.editing?.id ?? null, {
        name,
        phone: text('phone'),
        email: text('email'),
        gstin: text('gstin'),
        address: text('address'),
        city: text('city'),
        notes: text('notes'),
        isCustomer: !!value.isCustomer,
        isContractor: !!value.isContractor,
        isSupplier: !!value.isSupplier,
        isActive: !!value.isActive
      });
      this.notifier.info(`${name} was saved.`);
      this.dialogOpen = false;
      await this.load();
    } catch (error) {
      console.error('Saving the contact failed.', error);
      this.saveError = partyErrorMessage(error);
    } finally {
      this.saving = false;
    }
  }

  /** Asks first, then switches the contact on or off. */
  async toggleActive(row: PartyRow): Promise<void> {
    if (this.changing.has(row.id)) {
      return;
    }
    const confirmed = await this.confirmDialog.ask(
      row.isActive
        ? { title: 'Make this contact inactive?', message: `${row.name} will be hidden from the list and cannot be picked on a bill. You can activate it again at any time.`, confirmLabel: 'Deactivate' }
        : { title: 'Activate this contact?', message: `${row.name} will show in the list and can be picked on a bill again.`, confirmLabel: 'Activate' }
    );
    if (confirmed) {
      await this.setActive(row, !row.isActive);
    }
  }

  async setActive(row: PartyRow, isActive: boolean): Promise<void> {
    if (this.changing.has(row.id)) {
      return;
    }
    this.changing.add(row.id);
    try {
      await this.parties.save(row.id, { ...row, isActive });
      this.notifier.info(isActive ? `${row.name} is active again.` : `${row.name} is made inactive.`);
      await this.load();
    } catch (error) {
      console.error('Status change failed.', error);
      this.notifier.error(partyErrorMessage(error, 'The contact could not be changed. Try again.'));
    } finally {
      this.changing.delete(row.id);
    }
  }

  private openDialog(): void {
    this.submitted = false;
    this.saveError = null;
    this.dialogOpen = true;
  }
}
