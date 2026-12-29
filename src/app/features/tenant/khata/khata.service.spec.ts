import { TestBed } from '@angular/core/testing';
import { SupabaseService } from '../../../core/supabase.service';
import { KhataService, StatementLine, ageInDays, withRunningBalance } from './khata.service';

describe('KhataService', () => {
  let service: KhataService;
  let supabase: jasmine.SpyObj<SupabaseService>;

  beforeEach(() => {
    supabase = jasmine.createSpyObj<SupabaseService>('SupabaseService', ['rpc']);
    TestBed.configureTestingModule({ providers: [{ provide: SupabaseService, useValue: supabase }] });
    service = TestBed.inject(KhataService);
  });

  it('reads the customers who owe, with the total owed in all', async () => {
    supabase.rpc.and.resolveTo({
      data: [{ party_id: 'p1', name: 'Ramesh', phone: null, city: 'Pune', owed: '600.00', open_bills: 3, oldest_at: '2027-01-01T09:00:00Z', has_opening: true, total_count: 2, total_owed: '700.00' }],
      error: null
    } as any);
    const page = await service.listCreditParties('ram', 25, 0);
    expect(supabase.rpc).toHaveBeenCalledWith('list_credit_parties', { p_search: 'ram', p_limit: 25, p_offset: 0 });
    expect(page.total).toBe(2);
    expect(page.totalOwed).toBe(700);
    expect(page.rows[0]).toEqual({ partyId: 'p1', name: 'Ramesh', phone: '', city: 'Pune', owed: 600, openBills: 3, oldestAt: '2027-01-01T09:00:00Z', hasOpening: true });
  });

  it('reads an empty page', async () => {
    supabase.rpc.and.resolveTo({ data: [], error: null } as any);
    expect(await service.listCreditParties('', 25, 0)).toEqual({ rows: [], total: 0, totalOwed: 0 });
  });

  it('reads one customer in full, and null when there is nothing to show', async () => {
    supabase.rpc.and.resolveTo({
      data: {
        party: { id: 'p1', name: 'Ramesh', phone: null, city: 'Pune', gstin: null, isActive: true },
        openingBalance: 150, openingOpen: 50, openingAsOf: '2026-12-01', outstanding: 350,
        openBills: [{ id: 'b1', number: 'MS/1', createdAt: '2027-01-01T09:00:00Z', location: 'Main store', grandTotal: 500, paidTotal: 200, balance: 300 }],
        collections: [{ id: 'c1', receivedAt: '2027-01-02T09:00:00Z', mode: 'upi', amount: 100, openingAmount: 100, reference: null, note: null, status: 'voided', voidReason: 'Twice', location: 'Main store', receivedBy: 'Counter A' }],
        statement: [{ at: '2026-12-01', kind: 'opening', label: 'Opening balance', debit: 150, credit: 0 }, { at: '2027-01-01T09:00:00Z', kind: 'bill', label: 'MS/1', billId: 'b1', debit: 300, credit: 0 }]
      },
      error: null
    } as any);
    const credit = await service.getPartyCredit('p1');
    expect(supabase.rpc).toHaveBeenCalledWith('get_party_credit', { p_party_id: 'p1' });
    expect(credit?.party.phone).toBe('');
    expect(credit?.outstanding).toBe(350);
    expect(credit?.openBills[0].balance).toBe(300);
    expect(credit?.collections[0]).toEqual(jasmine.objectContaining({ status: 'voided', reference: '', voidReason: 'Twice', receivedBy: 'Counter A' }));
    expect(credit?.statement.map(line => line.kind)).toEqual(['opening', 'bill']);
    expect(credit?.statement[1].billId).toBe('b1');
    supabase.rpc.and.resolveTo({ data: null, error: null } as any);
    expect(await service.getPartyCredit('nope')).toBeNull();
  });

  it('records a collection with the database parameter names', async () => {
    supabase.rpc.and.resolveTo({ data: 'c1', error: null } as any);
    const id = await service.collect({ requestId: 'r1', partyId: 'p1', locationId: 'l1', mode: 'upi', amount: 100, reference: 'UTR', note: 'Part', billId: null });
    expect(id).toBe('c1');
    expect(supabase.rpc).toHaveBeenCalledWith('collect_payment', {
      p_request_id: 'r1', p_party_id: 'p1', p_location_id: 'l1', p_mode: 'upi', p_amount: 100, p_reference: 'UTR', p_note: 'Part', p_bill_id: null
    });
  });

  it('voids a collection and sets an opening balance', async () => {
    supabase.rpc.and.resolveTo({ data: null, error: null } as any);
    await service.voidCollection('c1', 'Twice');
    await service.setOpeningBalance('p1', 150, '2026-12-01');
    expect(supabase.rpc.calls.allArgs()).toEqual([
      ['void_collection', { p_collection_id: 'c1', p_reason: 'Twice' }],
      ['set_party_opening_balance', { p_party_id: 'p1', p_amount: 150, p_as_of: '2026-12-01' }]
    ]);
  });

  it('throws what the database reports', async () => {
    supabase.rpc.and.resolveTo({ data: null, error: new Error('offline') } as any);
    await expectAsync(service.listCreditParties('', 25, 0)).toBeRejectedWithError('offline');
    await expectAsync(service.getPartyCredit('p1')).toBeRejectedWithError('offline');
  });

  describe('statement helpers', () => {
    const line = (at: string, debit: number, credit: number): StatementLine => ({ at, kind: 'bill', label: 'x', debit, credit, billId: null, mode: null });

    it('shows what is owed after each line, in date order', () => {
      const rows = withRunningBalance([line('2027-01-03', 0, 100), line('2027-01-01', 300, 0), line('2027-01-02', 200, 0)]);
      expect(rows.map(row => row.balance)).toEqual([300, 500, 400]);
    });

    it('keeps the database order for lines at the same moment, and rounds cents', () => {
      const rows = withRunningBalance([line('2027-01-01', 0.1, 0), line('2027-01-01', 0.2, 0), line('2027-01-01', 0, 0.3)]);
      expect(rows.map(row => row.balance)).toEqual([0.1, 0.3, 0]);
    });

    it('counts whole days, never negative, and nothing without a date', () => {
      const now = new Date('2027-01-10T12:00:00Z');
      expect(ageInDays('2027-01-07T09:00:00Z', now)).toBe(3);
      expect(ageInDays('2027-01-10T08:00:00Z', now)).toBe(0);
      expect(ageInDays('2027-02-01T00:00:00Z', now)).toBe(0);
      expect(ageInDays(null, now)).toBeNull();
    });
  });
});
