import { Injectable, inject } from '@angular/core';
import { SupabaseService } from '../../../core/supabase.service';
import { PaymentMode } from '../billing/bills.service';
export interface ReturnLineRequest {
  lineNo: number;
  quantity: number;
  /** False for goods that cannot be sold again. */
  restock: boolean;
}
export interface CreateReturnRequest {
  requestId: string;
  billId: string;
  lines: ReturnLineRequest[];
  reason: string;
  /** How the refund was paid. Needed only when part of the return is refunded. */
  refundMode: PaymentMode | null;
}
export interface CreditNoteSummary {
  id: string;
  number: string;
  createdAt: string;
  billId: string;
  billNumber: string;
  locationName: string;
  partyName: string | null;
  grandTotal: number;
  refundAmount: number;
}
export interface CreditNotePage {
  rows: CreditNoteSummary[];
  total: number;
  /** Value and refunds of every matching credit note. */
  rangeTotal: number;
  rangeRefund: number;
}
export interface CreditNoteFilter {
  search: string;
  from: string | null;
  to: string | null;
  limit: number;
  offset: number;
}
export interface CreditNoteItem {
  lineNo: number;
  productName: string;
  variantName: string;
  unitSymbol: string;
  quantity: number;
  taxRatePct: number;
  lineNet: number;
  lineTax: number;
  lineTotal: number;
  restock: boolean;
}
export interface CreditNoteDetail {
  id: string;
  number: string;
  createdAt: string;
  createdBy: string;
  reason: string;
  workspace: { name: string; gstin: string };
  bill: { id: string; number: string; createdAt: string };
  location: { id: string; name: string; address: string; city: string };
  party: { id: string; name: string; phone: string; gstin: string; address: string; city: string } | null;
  subtotal: number;
  taxTotal: number;
  grandTotal: number;
  /** The part that cancelled what the customer owed on the bill. */
  appliedAmount: number;
  refundAmount: number;
  refundMode: PaymentMode | null;
  items: CreditNoteItem[];
}
/**
 * Returns as the database sees them. The database works out what each item is worth from the bill, puts the items back in
 * stock, cancels credit first and refunds the rest, so this service only sends what was chosen.
 */
@Injectable({ providedIn: 'root' })
export class ReturnsService {
  private readonly supabase = inject(SupabaseService);

  /** Makes the credit note and returns its id. Asking again with the same request id returns the one already made. */
  async create(request: CreateReturnRequest): Promise<string> {
    const { data, error } = await this.supabase.rpc('create_credit_note', {
      p_request_id: request.requestId,
      p_bill_id: request.billId,
      p_lines: request.lines.map(line => ({ line_no: line.lineNo, quantity: line.quantity, restock: line.restock })),
      p_reason: request.reason,
      p_refund_mode: request.refundMode
    });
    if (error) {
      throw error;
    }
    return String(data);
  }

  async list(filter: CreditNoteFilter): Promise<CreditNotePage> {
    const { data, error } = await this.supabase.rpc('list_credit_notes', {
      p_search: filter.search,
      p_from: filter.from,
      p_to: filter.to,
      p_limit: filter.limit,
      p_offset: filter.offset
    });
    if (error) {
      throw error;
    }
    const rows = (data ?? []) as any[];
    return {
      rows: rows.map(row => ({
        id: row.id,
        number: row.number,
        createdAt: row.created_at,
        billId: row.bill_id,
        billNumber: row.bill_number,
        locationName: row.location_name,
        partyName: row.party_name ?? null,
        grandTotal: Number(row.grand_total),
        refundAmount: Number(row.refund_amount)
      })),
      total: rows.length > 0 ? Number(rows[0].total_count) : 0,
      rangeTotal: rows.length > 0 ? Number(rows[0].range_total) : 0,
      rangeRefund: rows.length > 0 ? Number(rows[0].range_refund) : 0
    };
  }

  /** The credit note with its lines, or null when it does not exist or may not be read. */
  async get(id: string): Promise<CreditNoteDetail | null> {
    const { data, error } = await this.supabase.rpc('get_credit_note', { p_credit_note_id: id });
    if (error) {
      throw error;
    }
    if (!data) {
      return null;
    }
    const note = data as any;
    return {
      id: note.id,
      number: note.number,
      createdAt: note.createdAt,
      createdBy: note.createdBy ?? '',
      reason: note.reason,
      workspace: { name: note.workspace?.name ?? '', gstin: note.workspace?.gstin ?? '' },
      bill: { id: note.bill.id, number: note.bill.number, createdAt: note.bill.createdAt },
      location: { id: note.location.id, name: note.location.name, address: note.location.address ?? '', city: note.location.city ?? '' },
      party: note.party
        ? {
            id: note.party.id,
            name: note.party.name,
            phone: note.party.phone ?? '',
            gstin: note.party.gstin ?? '',
            address: note.party.address ?? '',
            city: note.party.city ?? ''
          }
        : null,
      subtotal: Number(note.subtotal),
      taxTotal: Number(note.taxTotal),
      grandTotal: Number(note.grandTotal),
      appliedAmount: Number(note.appliedAmount),
      refundAmount: Number(note.refundAmount),
      refundMode: note.refundMode ?? null,
      items: ((note.items ?? []) as any[]).map(item => ({
        lineNo: Number(item.lineNo),
        productName: item.productName,
        variantName: item.variantName ?? '',
        unitSymbol: item.unitSymbol,
        quantity: Number(item.quantity),
        taxRatePct: Number(item.taxRatePct),
        lineNet: Number(item.lineNet),
        lineTax: Number(item.lineTax),
        lineTotal: Number(item.lineTotal),
        restock: item.restock !== false
      }))
    };
  }
}
