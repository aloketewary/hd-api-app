import { Injectable, inject } from '@angular/core';
import { SupabaseService } from '../../../core/supabase.service';
import { PaymentMode } from '../billing/bills.service';

export interface CreditParty {
  partyId: string;
  name: string;
  phone: string;
  city: string;
  owed: number;
  openBills: number;
  /** The oldest credit still unpaid: the first unpaid bill, or the date of the opening balance. */
  oldestAt: string | null;
  hasOpening: boolean;
}

export interface CreditPage {
  rows: CreditParty[];
  total: number;
  /** What every matching customer owes together. */
  totalOwed: number;
}

export interface OpenBill {
  id: string;
  number: string;
  createdAt: string;
  location: string;
  grandTotal: number;
  paidTotal: number;
  balance: number;
}

export interface CollectionRow {
  id: string;
  receivedAt: string;
  mode: PaymentMode;
  amount: number;
  openingAmount: number;
  reference: string;
  note: string;
  status: 'final' | 'voided';
  voidReason: string;
  location: string;
  receivedBy: string | null;
}

export interface StatementLine {
  at: string;
  kind: 'opening' | 'bill' | 'collection';
  label: string;
  debit: number;
  credit: number;
  billId: string | null;
  mode: PaymentMode | null;
}

export interface PartyCredit {
  party: { id: string; name: string; phone: string; city: string; gstin: string; isActive: boolean };
  openingBalance: number;
  openingOpen: number;
  openingAsOf: string | null;
  outstanding: number;
  openBills: OpenBill[];
  collections: CollectionRow[];
  statement: StatementLine[];
}

export interface CollectRequest {
  requestId: string;
  partyId: string;
  locationId: string;
  mode: PaymentMode;
  amount: number;
  reference: string;
  note: string;
  /** Pay this bill only. Null pays the oldest credit first. */
  billId: string | null;
}

/**
 * Customer credit: who owes what, and recording the money that comes in. The database decides who may collect, applies
 * each collection to the oldest credit (or the bill chosen), and keeps every bill's balance right.
 */
@Injectable({ providedIn: 'root' })
export class KhataService {
  private readonly supabase = inject(SupabaseService);

  async listCreditParties(search: string, limit: number, offset: number): Promise<CreditPage> {
    const { data, error } = await this.supabase.rpc('list_credit_parties', { p_search: search, p_limit: limit, p_offset: offset });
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
        openBills: Number(row.open_bills),
        oldestAt: row.oldest_at ?? null,
        hasOpening: row.has_opening === true
      })),
      total: rows.length > 0 ? Number(rows[0].total_count) : 0,
      totalOwed: rows.length > 0 ? Number(rows[0].total_owed) : 0
    };
  }

  /** The customer's credit in full, or null when there is none to show or the person may not see it. */
  async getPartyCredit(partyId: string): Promise<PartyCredit | null> {
    const { data, error } = await this.supabase.rpc('get_party_credit', { p_party_id: partyId });
    if (error) {
      throw error;
    }
    if (!data) {
      return null;
    }
    const credit = data as any;
    return {
      party: {
        id: credit.party.id,
        name: credit.party.name,
        phone: credit.party.phone ?? '',
        city: credit.party.city ?? '',
        gstin: credit.party.gstin ?? '',
        isActive: credit.party.isActive === true
      },
      openingBalance: Number(credit.openingBalance),
      openingOpen: Number(credit.openingOpen),
      openingAsOf: credit.openingAsOf ?? null,
      outstanding: Number(credit.outstanding),
      openBills: ((credit.openBills ?? []) as any[]).map(bill => ({
        id: bill.id,
        number: bill.number,
        createdAt: bill.createdAt,
        location: bill.location,
        grandTotal: Number(bill.grandTotal),
        paidTotal: Number(bill.paidTotal),
        balance: Number(bill.balance)
      })),
      collections: ((credit.collections ?? []) as any[]).map(row => ({
        id: row.id,
        receivedAt: row.receivedAt,
        mode: row.mode,
        amount: Number(row.amount),
        openingAmount: Number(row.openingAmount),
        reference: row.reference ?? '',
        note: row.note ?? '',
        status: row.status === 'voided' ? 'voided' : 'final',
        voidReason: row.voidReason ?? '',
        location: row.location,
        receivedBy: row.receivedBy ?? null
      })),
      statement: ((credit.statement ?? []) as any[]).map(line => ({
        at: line.at,
        kind: line.kind === 'opening' || line.kind === 'collection' ? line.kind : 'bill',
        label: line.label,
        debit: Number(line.debit),
        credit: Number(line.credit),
        billId: line.billId ?? null,
        mode: line.mode ?? null
      }))
    };
  }

  /** Records money received and returns the collection's id. The same request id returns the one already recorded. */
  async collect(request: CollectRequest): Promise<string> {
    const { data, error } = await this.supabase.rpc('collect_payment', {
      p_request_id: request.requestId,
      p_party_id: request.partyId,
      p_location_id: request.locationId,
      p_mode: request.mode,
      p_amount: request.amount,
      p_reference: request.reference,
      p_note: request.note,
      p_bill_id: request.billId
    });
    if (error) {
      throw error;
    }
    return String(data);
  }

  async voidCollection(collectionId: string, reason: string): Promise<void> {
    const { error } = await this.supabase.rpc('void_collection', { p_collection_id: collectionId, p_reason: reason });
    if (error) {
      throw error;
    }
  }

  /** What the customer owed before the shop used the app. `asOf` is YYYY-MM-DD, or null to keep the date. */
  async setOpeningBalance(partyId: string, amount: number, asOf: string | null): Promise<void> {
    const { error } = await this.supabase.rpc('set_party_opening_balance', { p_party_id: partyId, p_amount: amount, p_as_of: asOf });
    if (error) {
      throw error;
    }
  }
}

export interface StatementRow extends StatementLine {
  /** What the customer owed after this line. */
  balance: number;
}

/** The statement in date order, with what is owed after each line. A tie keeps the order the database gave. */
export function withRunningBalance(lines: readonly StatementLine[]): StatementRow[] {
  const ordered = lines.map((line, index) => ({ line, index })).sort((a, b) => {
    const diff = new Date(a.line.at).getTime() - new Date(b.line.at).getTime();
    return diff !== 0 ? diff : a.index - b.index;
  });
  let balance = 0;
  return ordered.map(({ line }) => {
    balance = Math.round((balance + line.debit - line.credit) * 100) / 100;
    return { ...line, balance };
  });
}

/** Whole days between two timestamps, never negative. */
export function ageInDays(since: string | null, now: Date = new Date()): number | null {
  if (!since) {
    return null;
  }
  return Math.max(0, Math.floor((now.getTime() - new Date(since).getTime()) / 86_400_000));
}
