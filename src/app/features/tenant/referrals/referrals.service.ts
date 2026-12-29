import { Injectable, inject } from '@angular/core';
import { SupabaseService } from '../../../core/supabase.service';
import { PaymentMode } from '../billing/bills.service';
export interface ReferralParty {
  partyId: string;
  name: string;
  phone: string;
  city: string;
  owed: number;
  paid: number;
  openBills: number;
}
export interface ReferralPartyPage {
  rows: ReferralParty[];
  total: number;
  totalOwed: number;
}
export type FeeStatus = 'owed' | 'part paid' | 'paid' | 'cancelled';
export interface ReferralFee {
  id: string;
  billId: string;
  billNumber: string;
  billedAt: string;
  location: string;
  /** What the bill earned the contractor, less what returns took back. */
  amount: number;
  paid: number;
  status: FeeStatus;
}
export interface ReferralPayout {
  id: string;
  at: string;
  mode: PaymentMode;
  amount: number;
  reference: string;
  note: string;
  paidBy: string;
}
export interface PartyReferrals {
  party: { id: string; name: string; phone: string; city: string };
  owed: number;
  paid: number;
  /** Paid out more than a return later left owing. */
  overpaid: number;
  fees: ReferralFee[];
  payouts: ReferralPayout[];
}
export interface ReferralsSummary {
  owed: number;
  parties: number;
  openBills: number;
}
export interface PayReferralRequest {
  requestId: string;
  partyId: string;
  mode: PaymentMode;
  amount: number;
  reference: string;
  note: string;
}
/**
 * Referral fees as the database sees them. Fees are made when a quotation with a hidden markup is billed, so this service
 * only reads what is owed and records payouts. The database allows all of it only to people with referral permissions.
 */
@Injectable({ providedIn: 'root' })
export class ReferralsService {
  private readonly supabase = inject(SupabaseService);

  async listParties(search: string, limit: number, offset: number): Promise<ReferralPartyPage> {
    const { data, error } = await this.supabase.rpc('list_referral_parties', { p_search: search, p_limit: limit, p_offset: offset });
    if (error) {
      throw error;
    }
    const rows = (data ?? []) as any[];
    return {
      rows: rows.map(row => ({
        partyId: row.party_id,
        name: row.name,
        phone: row.phone ?? '',
        city: row.city ?? '',
        owed: Number(row.owed),
        paid: Number(row.paid),
        openBills: Number(row.open_bills)
      })),
      total: rows.length > 0 ? Number(rows[0].total_count) : 0,
      totalOwed: rows.length > 0 ? Number(rows[0].total_owed) : 0
    };
  }

  /** What one contractor is owed, the bills behind it and the payouts so far. Null when there is none to read. */
  async getParty(partyId: string): Promise<PartyReferrals | null> {
    const { data, error } = await this.supabase.rpc('get_party_referrals', { p_party_id: partyId });
    if (error) {
      throw error;
    }
    if (!data) {
      return null;
    }
    const row = data as any;
    return {
      party: { id: row.party.id, name: row.party.name, phone: row.party.phone ?? '', city: row.party.city ?? '' },
      owed: Number(row.owed),
      paid: Number(row.paid),
      overpaid: Number(row.overpaid),
      fees: ((row.fees ?? []) as any[]).map(fee => ({
        id: fee.id,
        billId: fee.billId,
        billNumber: fee.billNumber,
        billedAt: fee.billedAt,
        location: fee.location,
        amount: Number(fee.amount),
        paid: Number(fee.paid),
        status: fee.status
      })),
      payouts: ((row.payouts ?? []) as any[]).map(payout => ({
        id: payout.id,
        at: payout.at,
        mode: payout.mode,
        amount: Number(payout.amount),
        reference: payout.reference ?? '',
        note: payout.note ?? '',
        paidBy: payout.paidBy ?? ''
      }))
    };
  }

  async summary(): Promise<ReferralsSummary> {
    const { data, error } = await this.supabase.rpc('referrals_summary');
    if (error) {
      throw error;
    }
    const row = (Array.isArray(data) ? data[0] : data) ?? {};
    return { owed: Number(row.owed ?? 0), parties: Number(row.parties ?? 0), openBills: Number(row.open_bills ?? 0) };
  }

  /** Records a payout and returns its id. Asking again with the same request id returns the one already made. */
  async pay(request: PayReferralRequest): Promise<string> {
    const { data, error } = await this.supabase.rpc('pay_referral', {
      p_request_id: request.requestId,
      p_party_id: request.partyId,
      p_mode: request.mode,
      p_amount: request.amount,
      p_reference: request.reference,
      p_note: request.note
    });
    if (error) {
      throw error;
    }
    return String(data);
  }
}
