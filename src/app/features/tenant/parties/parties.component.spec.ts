import { TestBed } from '@angular/core/testing';
import { ConfirmService } from '../../../core/confirm/confirm.service';
import { Notifier } from '../../../core/notifier.service';
import { PartiesComponent } from './parties.component';
import { PartiesService, PartyPage, PartyRow } from './parties.service';

describe('PartiesComponent', () => {
  let component: PartiesComponent;
  let parties: jasmine.SpyObj<PartiesService>;
  let notifier: jasmine.SpyObj<Notifier>;
  const row = (over: Partial<PartyRow> = {}): PartyRow => ({
    id: 'p1', name: 'Ramesh Traders', phone: '98200 11111', email: '', gstin: '', address: '', city: 'Pune', notes: '',
    isCustomer: true, isContractor: false, isSupplier: false, isActive: true, ...over
  });
  const page = (rows: PartyRow[], total = rows.length): PartyPage => ({ rows, total });

  beforeEach(() => {
    parties = jasmine.createSpyObj<PartiesService>('PartiesService', ['list', 'save']);
    parties.list.and.resolveTo(page([row()]));
    parties.save.and.resolveTo('p1');
    notifier = jasmine.createSpyObj<Notifier>('Notifier', ['info', 'error']);
    TestBed.configureTestingModule({
      providers: [{ provide: PartiesService, useValue: parties }, { provide: Notifier, useValue: notifier }]
    });
    component = TestBed.runInInjectionContext(() => new PartiesComponent());
  });

  it('loads the first page with the default filters', async () => {
    await component.load();
    expect(parties.list).toHaveBeenCalledWith({ search: '', kind: 'all', includeInactive: false, limit: 25, offset: 0 });
    expect(component.rows.length).toBe(1);
    expect(component.from).toBe(1);
    expect(component.to).toBe(1);
  });

  it('names the kinds of a contact', () => {
    expect(component.kindsOf(row({ isContractor: true, isSupplier: true }))).toEqual(['Customer', 'Contractor', 'Supplier']);
  });

  it('goes back to the first page when a filter changes, and pages forward and back', async () => {
    parties.list.and.resolveTo(page([row()], 60));
    await component.load();
    component.page(1);
    await Promise.resolve();
    expect(parties.list.calls.mostRecent().args[0].offset).toBe(25);
    component.kind = 'supplier';
    component.includeInactive = true;
    component.applyFilters();
    await Promise.resolve();
    const args = parties.list.calls.mostRecent().args[0];
    expect(args).toEqual(jasmine.objectContaining({ kind: 'supplier', includeInactive: true, offset: 0 }));
    expect(component.filtered).toBeTrue();
  });

  it('ignores a slow answer that arrives after a newer one', async () => {
    let finishSlow!: (value: PartyPage) => void;
    parties.list.and.returnValues(new Promise<PartyPage>(resolve => (finishSlow = resolve)), Promise.resolve(page([row({ id: 'new', name: 'Newer' })])));
    const slow = component.load();
    await component.load();
    finishSlow(page([row({ id: 'old', name: 'Older' })]));
    await slow;
    expect(component.rows.map(item => item.name)).toEqual(['Newer']);
    expect(component.loading).toBeFalse();
  });

  it('shows an error and keeps going when loading fails', async () => {
    spyOn(console, 'error');
    parties.list.and.rejectWith(new Error('offline'));
    await component.load();
    expect(component.loadError).toBe('Contacts could not be loaded. Try again.');
    expect(component.loading).toBeFalse();
  });

  it('does not save a nameless contact, one with a bad GSTIN or bad email, or one of no kind', async () => {
    component.openNew();
    await component.save();
    expect(parties.save).not.toHaveBeenCalled();
    expect(component.fieldError('name')).toBe('This field is required.');
    component.form.patchValue({ name: 'Ramesh', gstin: '12345' });
    await component.save();
    expect(component.fieldError('gstin')).toContain('15 letters and digits');
    component.form.patchValue({ gstin: '', email: 'nope' });
    await component.save();
    expect(component.fieldError('email')).toBe('Enter a valid email address.');
    component.form.patchValue({ email: '', isCustomer: false });
    await component.save();
    expect(component.noKind).toBeTrue();
    expect(parties.save).not.toHaveBeenCalled();
  });

  it('refuses a phone number that is not an Indian number, and accepts +91', async () => {
    component.openNew();
    component.form.patchValue({ name: 'Ramesh', phone: '98200' });
    await component.save();
    expect(parties.save).not.toHaveBeenCalled();
    expect(component.fieldError('phone')).toBe('Enter a 10-digit phone number. A +91 in front is fine.');
    component.form.patchValue({ phone: '+91 98200 11111' });
    await component.save();
    expect(parties.save).toHaveBeenCalled();
  });
  it('trims and upper-cases what it sends, then reloads', async () => {
    component.openNew();
    component.form.patchValue({ name: '  Ramesh  ', phone: ' 98200 11111 ', gstin: ' 27aapfu0939f1zv ', isSupplier: true });
    await component.save();
    expect(parties.save).toHaveBeenCalledWith(null, jasmine.objectContaining({
      name: 'Ramesh', phone: '98200 11111', gstin: '27AAPFU0939F1ZV', isCustomer: true, isSupplier: true, isActive: true
    }));
    expect(notifier.info).toHaveBeenCalledWith('Ramesh was saved.');
    expect(component.dialogOpen).toBeFalse();
    expect(parties.list).toHaveBeenCalled();
  });

  it('edits the chosen contact', async () => {
    component.openEdit(row({ id: 'p7', name: 'Anita' }));
    expect(component.form.getRawValue().name).toBe('Anita');
    await component.save();
    expect(parties.save.calls.mostRecent().args[0]).toBe('p7');
  });

  it('shows the database sentence in the dialog and keeps it open', async () => {
    spyOn(console, 'error');
    parties.save.and.rejectWith({ code: 'P0001', message: 'Enter a valid email address.' });
    component.openNew();
    component.form.patchValue({ name: 'Ramesh' });
    await component.save();
    expect(component.saveError).toBe('Enter a valid email address.');
    expect(component.dialogOpen).toBeTrue();
    expect(component.saving).toBeFalse();
  });

  it('refuses a second save while one is running', async () => {
    let finish!: () => void;
    parties.save.and.returnValue(new Promise<string>(resolve => (finish = () => resolve('p1'))));
    component.openNew();
    component.form.patchValue({ name: 'Ramesh' });
    const first = component.save();
    await component.save();
    expect(parties.save).toHaveBeenCalledTimes(1);
    finish();
    await first;
  });

  it('deactivates and reactivates a contact', async () => {
    await component.setActive(row({ name: 'Ramesh' }), false);
    expect(parties.save).toHaveBeenCalledWith('p1', jasmine.objectContaining({ isActive: false }));
    expect(notifier.info).toHaveBeenCalledWith('Ramesh is made inactive.');
    await component.setActive(row({ name: 'Ramesh', isActive: false }), true);
    expect(notifier.info).toHaveBeenCalledWith('Ramesh is active again.');
  });

  it('tells the person when a status change fails', async () => {
    spyOn(console, 'error');
    parties.save.and.rejectWith({ code: '42501', message: 'row-level security' });
    await component.setActive(row(), false);
    expect(notifier.error).toHaveBeenCalledWith('You are not allowed to change contacts.');
    expect(component.changing.size).toBe(0);
  });
  it('asks before making a contact inactive, and does nothing when the answer is no', async () => {
    const ask = spyOn(TestBed.inject(ConfirmService), 'ask').and.returnValues(Promise.resolve(false), Promise.resolve(true));
    await component.load();
    await component.toggleActive(row());
    expect(parties.save).not.toHaveBeenCalled();
    await component.toggleActive(row());
    expect(ask.calls.mostRecent().args[0].title).toBe('Make this contact inactive?');
    expect(parties.save).toHaveBeenCalledWith('p1', jasmine.objectContaining({ isActive: false }));
  });
});
