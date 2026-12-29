import { TestBed } from '@angular/core/testing';
import { TenantService } from '../../../../core/tenant/tenant.service';
import { BILL_FORMATS, formatById } from '../bill-formats';
import { sampleBill } from '../bill-sample';
import { BillSheetComponent } from './bill-sheet.component';
const PREFS: Record<string, string> = { BUSINESS_ADDRESS: 'Shop 4, Market Road', BILL_FOOTER: 'Visit again', BILL_TERMS: 'No returns after 7 days.' };
describe('BillSheetComponent', () => {
  function render(formatId: string, patch: Record<string, unknown> = {}): HTMLElement {
    TestBed.configureTestingModule({ providers: [{ provide: TenantService, useValue: { current: () => ({ preferences: PREFS }) } }] });
    const fixture = TestBed.createComponent(BillSheetComponent);
    fixture.componentRef.setInput('bill', { ...sampleBill('Acme Hardware', 'Main store'), ...patch });
    fixture.componentRef.setInput('format', formatById(formatId));
    fixture.detectChanges();
    return fixture.nativeElement as HTMLElement;
  }
  it('draws every format with the bill number, the items, the total and the footer from Settings', () => {
    for (const format of BILL_FORMATS) {
      TestBed.resetTestingModule();
      const text = render(format.id).textContent as string;
      expect(text).withContext(format.id).toContain('MS/2026-27/00042');
      expect(text).withContext(format.id).toContain('Wire nails 2 inch');
      expect(text).withContext(format.id).toContain('Balance on credit');
      expect(text).withContext(format.id).toContain('Visit again');
      expect(text).withContext(format.id).toContain('No returns after 7 days.');
      expect(text).withContext(format.id).toContain('Acme Hardware');
    }
  });
  it('uses a table with all columns for the A4 and A5 invoice', () => {
    const host = render('a5-compact');
    expect(host.querySelector('.bill-sheet')?.classList).toContain('fmt-invoice');
    expect(Array.from(host.querySelectorAll('.bs-items th')).map(cell => cell.textContent?.trim())).toEqual(['Item', 'Qty', 'Price', 'Discount', 'Tax', 'Total']);
  });
  it('puts each receipt item on two lines, with no table, and smaller type on the 58 mm roll', () => {
    const host = render('thermal-58');
    expect(host.querySelector('table')).toBeNull();
    expect(host.querySelectorAll('.rc-items > li').length).toBe(3);
    expect(host.querySelector('.rc-items > li')?.textContent).toContain('5 kg × 85.00');
    expect(host.querySelector('.bill-sheet')?.classList).toContain('is-narrow');
    TestBed.resetTestingModule();
    expect(render('thermal-80').querySelector('.bill-sheet')?.classList).not.toContain('is-narrow');
  });
  it('draws dot matrix as plain numbered text rows', () => {
    const host = render('dot-matrix-full');
    expect(host.querySelector('.bill-sheet')?.classList).toContain('fmt-text');
    expect(Array.from(host.querySelectorAll('.tx-items tbody tr')).map(row => row.querySelector('td')?.textContent)).toEqual(['1', '2', '3']);
  });
  it('marks a voided bill', () => {
    expect(render('thermal-80', { status: 'voided' }).textContent).toContain('VOID');
    TestBed.resetTestingModule();
    expect(render('thermal-80').textContent).not.toContain('VOID');
  });
});
