import { TestBed } from '@angular/core/testing';
import { SupabaseService } from '../../../core/supabase.service';
import { ReturnsService } from './returns.service';
describe('ReturnsService', () => {
  let service: ReturnsService;
  let supabase: jasmine.SpyObj<SupabaseService>;
  beforeEach(() => {
    supabase = jasmine.createSpyObj<SupabaseService>('SupabaseService', ['rpc']);
    TestBed.configureTestingModule({ providers: [{ provide: SupabaseService, useValue: supabase }] });
    service = TestBed.inject(ReturnsService);
  });
  it('sends the lines with the database parameter names and returns the id', async () => {
    supabase.rpc.and.resolveTo({ data: 'n1', error: null } as any);
    const id = await service.create({
      requestId: 'r1', billId: 'b1', reason: 'Wrong size', refundMode: 'cash',
      lines: [{ lineNo: 1, quantity: 2, restock: true }, { lineNo: 2, quantity: 1.5, restock: false }]
    });
    expect(id).toBe('n1');
    expect(supabase.rpc).toHaveBeenCalledWith('create_credit_note', {
      p_request_id: 'r1', p_bill_id: 'b1', p_reason: 'Wrong size', p_refund_mode: 'cash',
      p_lines: [{ line_no: 1, quantity: 2, restock: true }, { line_no: 2, quantity: 1.5, restock: false }]
    });
  });
  it('throws what the database reports', async () => {
    supabase.rpc.and.resolveTo({ data: null, error: new Error('offline') } as any);
    await expectAsync(service.create({ requestId: 'r', billId: 'b', lines: [], reason: 'x', refundMode: null })).toBeRejectedWithError('offline');
    await expectAsync(service.list({ search: '', from: null, to: null, limit: 25, offset: 0 })).toBeRejectedWithError('offline');
    await expectAsync(service.get('n1')).toBeRejectedWithError('offline');
  });
  it('reads a page with its totals as numbers', async () => {
    supabase.rpc.and.resolveTo({
      data: [{ id: 'n1', number: 'CMS/2026-27/00001', created_at: '2027-01-02T09:00:00Z', bill_id: 'b1', bill_number: 'MS/2026-27/00001',
        location_name: 'Main store', party_name: null, grand_total: '63.72', refund_amount: '63.72', total_count: 3, range_total: '200.50', range_refund: '100.00' }],
      error: null
    } as any);
    const page = await service.list({ search: 'ms', from: '2027-01-01', to: null, limit: 25, offset: 0 });
    expect(supabase.rpc).toHaveBeenCalledWith('list_credit_notes', { p_search: 'ms', p_from: '2027-01-01', p_to: null, p_limit: 25, p_offset: 0 });
    expect(page.total).toBe(3);
    expect(page.rangeTotal).toBe(200.5);
    expect(page.rangeRefund).toBe(100);
    expect(page.rows[0]).toEqual(jasmine.objectContaining({ grandTotal: 63.72, refundAmount: 63.72, partyName: null, billNumber: 'MS/2026-27/00001' }));
  });
  it('reads a credit note, and null when there is none', async () => {
    supabase.rpc.and.resolveTo({ data: null, error: null } as any);
    expect(await service.get('x')).toBeNull();
    supabase.rpc.and.resolveTo({
      data: {
        id: 'n1', number: 'CMS/2026-27/00001', createdAt: '2027-01-02T09:00:00Z', createdBy: null, reason: 'Wrong size',
        workspace: { name: 'Acme', gstin: '' }, bill: { id: 'b1', number: 'MS/2026-27/00001', createdAt: '2027-01-01T09:00:00Z' },
        location: { id: 'l1', name: 'Main store', address: null, city: 'Pune' }, party: null,
        subtotal: '54', taxTotal: '9.72', grandTotal: '63.72', appliedAmount: '0', refundAmount: '63.72', refundMode: 'cash',
        items: [{ lineNo: 1, productName: 'Bolt', variantName: null, unitSymbol: 'pc', quantity: '1.000', taxRatePct: '18.00', lineNet: '54', lineTax: '9.72', lineTotal: '63.72', restock: false }]
      },
      error: null
    } as any);
    const note = await service.get('n1');
    expect(supabase.rpc).toHaveBeenCalledWith('get_credit_note', { p_credit_note_id: 'n1' });
    expect(note?.grandTotal).toBe(63.72);
    expect(note?.createdBy).toBe('');
    expect(note?.location.address).toBe('');
    expect(note?.items[0]).toEqual(jasmine.objectContaining({ quantity: 1, variantName: '', restock: false, taxRatePct: 18 }));
  });
});
