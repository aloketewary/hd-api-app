import { TestBed } from '@angular/core/testing';
import { ConfirmService } from '../../../core/confirm/confirm.service';
import { AuthService } from '../../../core/auth/auth.service';
import { Notifier } from '../../../core/notifier.service';
import { UnitRow, UnitsService } from '../units/units.service';
import { ProductsComponent } from './products.component';
import { ProductsService, VariantRow, productErrorMessage } from './products.service';

describe('ProductsComponent', () => {
  let component: ProductsComponent;
  let productsSpy: jasmine.SpyObj<ProductsService>;
  let unitsSpy: jasmine.SpyObj<UnitsService>;
  let notifierSpy: jasmine.SpyObj<Notifier>;
  let permissions: string[];
  const units: UnitRow[] = [
    { id: 'u-pc', name: 'Piece', symbol: 'pc', localName: null, baseUnitId: null, factor: null },
    { id: 'u-kg', name: 'Kilogram', symbol: 'kg', localName: null, baseUnitId: null, factor: null }
  ];
  const bolt: VariantRow = {
    id: 'v1', productId: 'p1', productName: 'Hex bolt', localName: 'Bolt', code: 'HB-8', variantName: 'M8',
    unitId: 'u-pc', unitSymbol: 'pc', stock: 10, buyPrice: 2, wholesalePrice: 3, sellingPrice: 4, onSale: false, salePrice: 0, taxRatePct: 18, isActive: true
  };

  beforeEach(() => {
    permissions = ['products.view', 'products.manage', 'products.cost.view'];
    productsSpy = jasmine.createSpyObj<ProductsService>('ProductsService', ['list', 'save', 'setActive', 'remove', 'readFile', 'importRows', 'downloadTemplate']);
    productsSpy.list.and.resolveTo({ rows: [{ ...bolt }], total: 1 });
    productsSpy.save.and.resolveTo();
    productsSpy.setActive.and.resolveTo();
    productsSpy.remove.and.resolveTo();
    productsSpy.importRows.and.resolveTo(2);
    unitsSpy = jasmine.createSpyObj<UnitsService>('UnitsService', ['list']);
    unitsSpy.list.and.resolveTo(units);
    notifierSpy = jasmine.createSpyObj<Notifier>('Notifier', ['info', 'error']);
    TestBed.configureTestingModule({
      providers: [
        { provide: ProductsService, useValue: productsSpy },
        { provide: UnitsService, useValue: unitsSpy },
        { provide: Notifier, useValue: notifierSpy },
        { provide: AuthService, useValue: { can: (permission: string) => permissions.includes(permission) } },
      ]
    });
    component = TestBed.runInInjectionContext(() => new ProductsComponent());
  });

  it('loads the first page and the units, and pre-selects the first unit for a new product', async () => {
    component.ngOnInit();
    await Promise.resolve();
    await component.load();
    expect(productsSpy.list).toHaveBeenCalledWith('', 25, 0);
    expect(component.rows.length).toBe(1);
    expect(component.total).toBe(1);
    expect(component.from).toBe(1);
    expect(component.to).toBe(1);
    await new Promise(resolve => setTimeout(resolve));
    expect(component.form.value.unitId).toBe('u-pc');
  });

  it('searches after a short pause and starts from the first page', async () => {
    jasmine.clock().install();
    try {
      component.offset = 25;
      component.onSearch('bolt');
      component.onSearch('bolts');
      expect(productsSpy.list).not.toHaveBeenCalled();
      jasmine.clock().tick(300);
      expect(productsSpy.list).toHaveBeenCalledOnceWith('bolts', 25, 0);
    } finally {
      jasmine.clock().uninstall();
    }
  });

  it('pages forward and back within the total', async () => {
    productsSpy.list.and.resolveTo({ rows: [{ ...bolt }], total: 60 });
    await component.load();
    await component.page(1);
    expect(productsSpy.list).toHaveBeenCalledWith('', 25, 25);
    await component.page(-1);
    expect(component.offset).toBe(0);
    await component.page(-1);
    expect(productsSpy.list).toHaveBeenCalledTimes(3);
  });

  it('shows an error when loading fails', async () => {
    spyOn(console, 'error');
    productsSpy.list.and.rejectWith(new Error('boom'));
    await component.load();
    expect(component.loadError).toBe('Products could not be loaded. Try again.');
    expect(component.loading).toBeFalse();
  });

  it('does not save an incomplete form', async () => {
    await component.save();
    expect(productsSpy.save).not.toHaveBeenCalled();
    expect(component.fieldError('productName')).toBe('This field is required.');
  });

  it('adds a variant, then clears the form and reloads', async () => {
    component.form.patchValue({ productName: ' Nail ', unitId: 'u-kg', stock: '5', buyPrice: '1.5', wholesalePrice: 2, sellingPrice: '3' });
    await component.save();
    expect(productsSpy.save).toHaveBeenCalledOnceWith(jasmine.objectContaining({
      variantId: null, productName: 'Nail', unitId: 'u-kg', stock: 5, buyPrice: 1.5, wholesalePrice: 2, sellingPrice: 3, onSale: false, isActive: true
    }));
    expect(notifierSpy.info).toHaveBeenCalledWith('Nail was saved.');
    expect(component.form.value.productName).toBe('');
    expect(productsSpy.list).toHaveBeenCalledTimes(1);
  });

  it('edits the chosen variant', async () => {
    component.edit(bolt);
    component.form.patchValue({ sellingPrice: 4.5 });
    await component.save();
    expect(productsSpy.save).toHaveBeenCalledOnceWith(jasmine.objectContaining({ variantId: 'v1', productName: 'Hex bolt', sellingPrice: 4.5, code: 'HB-8' }));
  });

  it('stores a tax rate for a new variant only when it is above zero', async () => {
    component.form.patchValue({ productName: 'Nail', unitId: 'u-kg', sellingPrice: 3 });
    await component.save();
    expect(productsSpy.save.calls.mostRecent().args[0].taxRatePct).toBeNull();
    component.form.patchValue({ productName: 'Screw', unitId: 'u-kg', sellingPrice: 3, taxRatePct: 12 });
    await component.save();
    expect(productsSpy.save.calls.mostRecent().args[0].taxRatePct).toBe(12);
  });
  it('shows the current tax rate when editing, and stores only a changed one', async () => {
    component.edit(bolt);
    expect(component.form.value.taxRatePct).toBe(18);
    await component.save();
    expect(productsSpy.save.calls.mostRecent().args[0].taxRatePct).toBeNull();
    component.edit(bolt);
    component.form.patchValue({ taxRatePct: 5 });
    await component.save();
    expect(productsSpy.save.calls.mostRecent().args[0].taxRatePct).toBe(5);
    component.edit(bolt);
    component.form.patchValue({ taxRatePct: 0 });
    await component.save();
    expect(productsSpy.save.calls.mostRecent().args[0].taxRatePct).toBe(0);
  });
  it('refuses a sale price above the selling price only while on sale', async () => {
    component.form.patchValue({ productName: 'Nail', unitId: 'u-kg', sellingPrice: 3, onSale: true, salePrice: 4 });
    await component.save();
    expect(productsSpy.save).not.toHaveBeenCalled();
    expect(component.fieldError('salePrice')).toBe('The sale price cannot be above the selling price.');
    component.form.patchValue({ onSale: false });
    await component.save();
    expect(productsSpy.save).toHaveBeenCalled();
  });
  it('refuses a price above the column limit or with too many decimals', () => {
    component.form.patchValue({ productName: 'Nail', unitId: 'u-kg', sellingPrice: 1e11, buyPrice: 1.005, stock: 1.2345 });
    component.form.markAllAsTouched();
    expect(component.fieldError('sellingPrice')).toContain('Too large.');
    expect(component.fieldError('buyPrice')).toBe('Use at most 2 decimal places.');
    expect(component.fieldError('stock')).toBe('Use at most 3 decimal places.');
  });
  it('warns, without blocking, when the selling or sale price is below the buy price', async () => {
    component.form.patchValue({ productName: 'Nail', unitId: 'u-kg', buyPrice: 10, sellingPrice: 8, onSale: true, salePrice: 6 });
    expect(component.priceWarnings.length).toBe(2);
    await component.save();
    expect(productsSpy.save).toHaveBeenCalled();
    component.form.patchValue({ sellingPrice: 12, onSale: false });
    expect(component.priceWarnings).toEqual([]);
  });
  it('gives no price warning to a user who cannot see cost', () => {
    permissions = ['products.view', 'products.manage'];
    component.form.patchValue({ buyPrice: 10, sellingPrice: 8 });
    expect(component.priceWarnings).toEqual([]);
  });
  it('refuses a tax rate above 100', async () => {
    component.edit(bolt);
    component.form.patchValue({ taxRatePct: 101 });
    await component.save();
    expect(productsSpy.save).not.toHaveBeenCalled();
    expect(component.fieldError('taxRatePct')).toBe('Enter a percentage from 0 to 100.');
  });
  it('shows the sentence the database sent when saving is refused', async () => {
    spyOn(console, 'error');
    productsSpy.save.and.rejectWith({ code: 'P0001', message: 'The code "HB-8" is already used by another variant.' });
    component.edit(bolt);
    await component.save();
    expect(component.saveError).toBe('The code "HB-8" is already used by another variant.');
    expect(component.saving).toBeFalse();
  });

  it('switches a variant off and on after asking', async () => {
    const ask = spyOn(TestBed.inject(ConfirmService), 'ask').and.resolveTo(true);
    const row = { ...bolt };
    await component.toggleActive(row);
    expect(ask.calls.mostRecent().args[0].title).toBe('Deactivate this variant?');
    expect(productsSpy.setActive).toHaveBeenCalledWith('v1', false);
    expect(row.isActive).toBeFalse();
    await component.toggleActive(row);
    expect(ask.calls.mostRecent().args[0].title).toBe('Activate this variant?');
    expect(productsSpy.setActive).toHaveBeenCalledWith('v1', true);
    expect(row.isActive).toBeTrue();
  });
  it('leaves a variant as it is when the change is not confirmed', async () => {
    spyOn(TestBed.inject(ConfirmService), 'ask').and.resolveTo(false);
    const row = { ...bolt };
    await component.toggleActive(row);
    expect(productsSpy.setActive).not.toHaveBeenCalled();
    expect(row.isActive).toBeTrue();
  });

  it('asks before deleting', async () => {
    spyOn(TestBed.inject(ConfirmService), 'ask').and.returnValues(Promise.resolve(false), Promise.resolve(true));
    await component.remove({ ...bolt });
    expect(productsSpy.remove).not.toHaveBeenCalled();
    await component.remove({ ...bolt });
    expect(productsSpy.remove).toHaveBeenCalledWith('v1');
    expect(notifierSpy.info).toHaveBeenCalledWith('Hex bolt (M8) was deleted.');
  });

  function chosen(): HTMLInputElement {
    const file = new File(['x'], 'stock.xlsx');
    return { files: [file], value: 'C:\\stock.xlsx' } as unknown as HTMLInputElement;
  }

  it('imports a valid file and reports how many variants were saved', async () => {
    productsSpy.readFile.and.resolveTo({ rows: [{ row: 2 } as any, { row: 3 } as any], problems: [] });
    await component.onFileChosen(chosen());
    expect(productsSpy.importRows).toHaveBeenCalled();
    expect(component.importMessage).toBe('2 variants were imported from stock.xlsx.');
    expect(component.importProblems).toEqual([]);
    expect(component.importing).toBeFalse();
  });

  it('shows the problems of a bad file and imports nothing', async () => {
    productsSpy.readFile.and.resolveTo({ rows: [], problems: ['Row 2: the unit is empty.'] });
    await component.onFileChosen(chosen());
    expect(productsSpy.importRows).not.toHaveBeenCalled();
    expect(component.importProblems).toEqual(['Row 2: the unit is empty.']);
  });

  it('shows the database sentence when the import is refused', async () => {
    spyOn(console, 'error');
    productsSpy.readFile.and.resolveTo({ rows: [{ row: 2 } as any], problems: [] });
    productsSpy.importRows.and.rejectWith({ code: 'P0001', message: 'Row 2: The unit "box" does not exist. Add it on the Units page first.' });
    await component.onFileChosen(chosen());
    expect(component.importProblems).toEqual(['Row 2: The unit "box" does not exist. Add it on the Units page first.']);
  });

  it('hides cost from a user without products.cost.view, and edits with buy price 0 then', () => {
    permissions = ['products.view', 'products.manage'];
    expect(component.canSeeCost).toBeFalse();
    component.edit({ ...bolt, buyPrice: null });
    expect(component.form.value.buyPrice).toBe(0);
  });

  it('shows cost to a user with products.cost.view', () => {
    expect(component.canSeeCost).toBeTrue();
    component.edit(bolt);
    expect(component.form.value.buyPrice).toBe(2);
  });

  it('maps database errors to plain text', () => {
    expect(productErrorMessage({ code: '23503' })).toContain('no longer exists');
    expect(productErrorMessage(new Error('boom'))).toBe('The product could not be saved. Try again.');
  });
});
