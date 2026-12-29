import { TestBed } from '@angular/core/testing';
import { SupabaseService } from '../../../core/supabase.service';
import { ReferralsService } from './referrals.service';
describe('ReferralsService', () => {
  let service: ReferralsService;
  let supabase: jasmine.SpyObj<SupabaseService>;
  beforeEach(() => {
    supabase = jasmine.createSpyObj<SupabaseService>('SupabaseService', ['rpc']);
    TestBed.configureTestingModule({ providers: [{ provide: SupabaseService, useValue: supabase }] });
    service = TestBed.inject(ReferralsService);
  });
  it('reads a page of contractors with the totals as numbers', async () => {
    supabase.rpc.and.resolveTo({
      data: [{ party_id: 'p1', name: 'Raju', phone: null, city: 'Pune', owed: '45.00', paid: '5', open_bills: 2, total_count: 3, total_owed: '120.50' }],
      error: null
    } as any);
    const page = await service.listParties(' raj', 25, 0);
    expect(supabase.rpc).toHaveBeenCalledWith('list_referral_parties', { p_search: ' raj', p_limit: 25, p_offset: 0 });
    expect(page).toEqual({ rows: [{ partyId: 'p1', name: 'Raju', phone: '', city: 'Pune', owed: 45, paid: 5, openBills: 2 }], total: 3, totalOwed: 120.5 });
    supabase.rpc.and.resolveTo({ data: [], error: null } as any);
    expect(await service.listParties('', 25, 0)).toEqual({ rows: [], total: 0, totalOwed: 0 });
  });
  it('reads one contractor with fees and payouts, and null when there is none', async () => {
    supabase.rpc.and.resolveTo({ data: null, error: null } as any);
    expect(await service.getParty('x')).toBeNull();
    supabase.rpc.and.resolveTo({
      data: {
        party: { id: 'p1', name: 'Raju', phone: null, city: null }, owed: '5', paid: '45', overpaid: '0',
        fees: [{ id: 'f1', billId: 'b1', billNumber: 'MS/2026-27/00001', billedAt: '2027-01-02T09:00:00Z', location: 'Main store', amount: '50', paid: '45', status: 'part paid' }],
        payouts: [{ id: 'o1', at: '2027-01-03T09:00:00Z', mode: 'upi', amount: '45', reference: null, note: null, paidBy: null }]
      },
      error: null
    } as any);
    const party = await service.getParty('p1');
    expect(supabase.rpc).toHaveBeenCalledWith('get_party_referrals', { p_party_id: 'p1' });
    expect(party?.owed).toBe(5);
    expect(party?.fees[0]).toEqual(jasmine.objectContaining({ amount: 50, paid: 45, status: 'part paid' }));
    expect(party?.payouts[0]).toEqual(jasmine.objectContaining({ amount: 45, reference: '', paidBy: '' }));
  });
  it('reads the summary, with zeros when there is no row', async () => {
    supabase.rpc.and.resolveTo({ data: [{ owed: '55.00', parties: 2, open_bills: 3 }], error: null } as any);
    expect(await service.summary()).toEqual({ owed: 55, parties: 2, openBills: 3 });
    supabase.rpc.and.resolveTo({ data: [], error: null } as any);
    expect(await service.summary()).toEqual({ owed: 0, parties: 0, openBills: 0 });
  });
  it('pays out with the database names and returns the id', async () => {
    supabase.rpc.and.resolveTo({ data: 'o1', error: null } as any);
    expect(await service.pay({ requestId: 'r1', partyId: 'p1', mode: 'upi', amount: 45, reference: 'UTR9', note: 'Diwali' })).toBe('o1');
    expect(supabase.rpc).toHaveBeenCalledWith('pay_referral', { p_request_id: 'r1', p_party_id: 'p1', p_mode: 'upi', p_amount: 45, p_reference: 'UTR9', p_note: 'Diwali' });
  });
  it('throws what the database reports', async () => {
    supabase.rpc.and.resolveTo({ data: null, error: new Error('offline') } as any);
    await expectAsync(service.listParties('', 25, 0)).toBeRejectedWithError('offline');
    await expectAsync(service.getParty('p')).toBeRejectedWithError('offline');
    await expectAsync(service.summary()).toBeRejectedWithError('offline');
    await expectAsync(service.pay({ requestId: 'r', partyId: 'p', mode: 'cash', amount: 1, reference: '', note: '' })).toBeRejectedWithError('offline');
  });
});
