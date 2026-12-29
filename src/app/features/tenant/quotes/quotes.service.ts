import { Injectable, inject } from '@angular/core';
import { SupabaseService } from '../../../core/supabase.service';
import { BillItem, BillLineInput, PaymentInput } from '../billing/bills.service';

/** `expired` is a pending or approved quotation past its valid-until date. */
export type QuoteStatus = 'pending' | 'approved' | 'rejected' | 'cancelled' | 'billed' | 'expired';

export interface QuoteSummary {
  id: string;
  number: string;
  createdAt: string;
  status: QuoteStatus;
  /** YYYY-MM-DD */
  validUntil: string;
  locationName: string;
  partyName: string | null;
  itemCount: number;
  grandTotal: number;
}

export interface QuotePage {
  rows: QuoteSummary[];
  total: number;
}

export interface QuoteFilter {
  search: string;
  status: 'all' | QuoteStatus;
  from: string | null;
  to: string | null;
  limit: number;
  offset: number;
}

export interface CreateQuoteRequest {
  requestId: string;
  locationId: string;
  partyId: string;
  lines: BillLineInput[];
  validDays: number;
  note: string;
}

/** A quotation line is a bill line before anything was sold, so nothing has been returned. */
export type QuoteItem = Omit<BillItem, 'returnedQuantity' | 'returnedNet' | 'returnedTax'>;
export interface QuoteDetail {
  id: string;
  number: string;
  status: QuoteStatus;
  createdAt: string;
  createdBy: string | null;
  madeByYou: boolean;
  validUntil: string;
  note: string | null;
  approvedAt: string | null;
  approvedBy: string | null;
  closedAt: string | null;
  closedBy: string | null;
  closingReason: string | null;
  bill: { id: string; number: string } | null;
  workspace: { name: string; gstin: string };
  location: { id: string; name: string; address: string; city: string };
  party: { id: string; name: string; phone: string; gstin: string; address: string; city: string } | null;
  subtotal: number;
  discountTotal: number;
  taxTotal: number;
  grandTotal: number;
  items: QuoteItem[];
  /** The private referral side. Null for everyone but people who hold a referral permission. */
  referral: QuoteReferral | null;
}
export interface QuoteReferral {
  referrer: { id: string; name: string; phone: string } | null;
  /** The markup added to the item prices, in all. */
  markupTotal: number;
  lines: { lineNo: number; quantity: number; baseUnitPrice: number; markupUnit: number }[];
}

/** Quotations waiting for approval, and approved ones not yet billed. Expired ones are left out. */
export interface QuotesSummary {
  pendingCount: number;
  pendingValue: number;
  approvedCount: number;
  approvedValue: number;
}

const KNOWN: QuoteStatus[] = ['pending', 'approved', 'rejected', 'cancelled', 'billed', 'expired'];
const asStatus = (value: unknown): QuoteStatus => (KNOWN.includes(value as QuoteStatus) ? (value as QuoteStatus) : 'pending');

/**
 * Quotations. The database prices every line, checks discount limits, numbers the quotation and decides who may approve,
 * reject, cancel or bill it, so this service only sends what was chosen and reads back what was made.
 */
@Injectable({ providedIn: 'root' })
export class QuotesService {
  private readonly supabase = inject(SupabaseService);

  /** Makes the quotation and returns its id. Asking again with the same request id returns the one already made. */
  async create(request: CreateQuoteRequest): Promise<string> {
    const { data, error } = await this.supabase.rpc('create_quote', {
      p_request_id: request.requestId,
      p_location_id: request.locationId,
      p_party_id: request.partyId,
      p_lines: request.lines.map(line => ({ variant_id: line.variantId, quantity: line.quantity, discount: line.discount })),
      p_valid_days: request.validDays,
      p_note: request.note
    });
    if (error) {
      throw error;
    }
    return String(data);
  }

  async approve(quoteId: string): Promise<void> {
    const { error } = await this.supabase.rpc('approve_quote', { p_quote_id: quoteId });
    if (error) {
      throw error;
    }
  }

  async reject(quoteId: string, reason: string): Promise<void> {
    const { error } = await this.supabase.rpc('reject_quote', { p_quote_id: quoteId, p_reason: reason });
    if (error) {
      throw error;
    }
  }

  async cancel(quoteId: string, reason: string): Promise<void> {
    const { error } = await this.supabase.rpc('cancel_quote', { p_quote_id: quoteId, p_reason: reason });
    if (error) {
      throw error;
    }
  }

  /** Makes the bill for an approved quotation, at the quoted prices, and returns the bill's id. */
  async billFromQuote(requestId: string, quoteId: string, payments: PaymentInput[]): Promise<string> {
    const { data, error } = await this.supabase.rpc('bill_from_quote', {
      p_request_id: requestId,
      p_quote_id: quoteId,
      p_payments: payments.map(payment => ({ mode: payment.mode, amount: payment.amount, reference: payment.reference }))
    });
    if (error) {
      throw error;
    }
    return String(data);
  }

  async list(filter: QuoteFilter): Promise<QuotePage> {
    const { data, error } = await this.supabase.rpc('list_quotes', {
      p_search: filter.search,
      p_status: filter.status,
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
        status: asStatus(row.status),
        validUntil: String(row.valid_until),
        locationName: row.location_name,
        partyName: row.party_name ?? null,
        itemCount: Number(row.item_count),
        grandTotal: Number(row.grand_total)
      })),
      total: rows.length > 0 ? Number(rows[0].total_count) : 0
    };
  }

  /** The quotation with its lines, or null when it does not exist or may not be read. */
  /** Sets the referrer and the hidden markup per unit of each line. Lines left out get none; an empty list clears it. */
  async setReferral(quoteId: string, referrerId: string | null, markups: { lineNo: number; markupPerUnit: number }[]): Promise<void> {
    const { error } = await this.supabase.rpc('set_quote_referral', {
      p_quote_id: quoteId,
      p_referrer_party_id: referrerId,
      p_markups: markups.map(markup => ({ line_no: markup.lineNo, markup_per_unit: markup.markupPerUnit }))
    });
    if (error) {
      throw error;
    }
  }

  async get(quoteId: string): Promise<QuoteDetail | null> {
    const { data, error } = await this.supabase.rpc('get_quote', { p_quote_id: quoteId });
    if (error) {
      throw error;
    }
    if (!data) {
      return null;
    }
    const quote = data as any;
    return {
      id: quote.id,
      number: quote.number,
      status: asStatus(quote.status),
      createdAt: quote.createdAt,
      createdBy: quote.createdBy ?? null,
      madeByYou: quote.madeByYou === true,
      validUntil: String(quote.validUntil),
      note: quote.note ?? null,
      approvedAt: quote.approvedAt ?? null,
      approvedBy: quote.approvedBy ?? null,
      closedAt: quote.closedAt ?? null,
      closedBy: quote.closedBy ?? null,
      closingReason: quote.closingReason ?? null,
      bill: quote.bill ? { id: quote.bill.id, number: quote.bill.number } : null,
      workspace: { name: quote.workspace?.name ?? '', gstin: quote.workspace?.gstin ?? '' },
      location: {
        id: quote.location.id,
        name: quote.location.name,
        address: quote.location.address ?? '',
        city: quote.location.city ?? ''
      },
      party: quote.party
        ? {
            id: quote.party.id,
            name: quote.party.name,
            phone: quote.party.phone ?? '',
            gstin: quote.party.gstin ?? '',
            address: quote.party.address ?? '',
            city: quote.party.city ?? ''
          }
        : null,
      subtotal: Number(quote.subtotal),
      discountTotal: Number(quote.discountTotal),
      taxTotal: Number(quote.taxTotal),
      grandTotal: Number(quote.grandTotal),
      items: ((quote.items ?? []) as any[]).map(item => ({
        lineNo: Number(item.lineNo),
        productName: item.productName,
        variantName: item.variantName ?? '',
        unitSymbol: item.unitSymbol,
        quantity: Number(item.quantity),
        unitPrice: Number(item.unitPrice),
        lineGross: Number(item.lineGross),
        lineDiscount: Number(item.lineDiscount),
        taxRatePct: Number(item.taxRatePct),
        lineTax: Number(item.lineTax),
        lineTotal: Number(item.lineTotal)
      })),
      referral: quote.referral
        ? {
            referrer: quote.referral.referrer
              ? { id: quote.referral.referrer.id, name: quote.referral.referrer.name, phone: quote.referral.referrer.phone ?? '' }
              : null,
            markupTotal: Number(quote.referral.markupTotal),
            lines: ((quote.referral.lines ?? []) as any[]).map(line => ({
              lineNo: Number(line.lineNo),
              quantity: Number(line.quantity),
              baseUnitPrice: Number(line.baseUnitPrice),
              markupUnit: Number(line.markupUnit)
            }))
          }
        : null
    };
  }

  async summary(): Promise<QuotesSummary> {
    const { data, error } = await this.supabase.rpc('quotes_summary');
    if (error) {
      throw error;
    }
    const row = (Array.isArray(data) ? data[0] : data) ?? {};
    return {
      pendingCount: Number(row.pending_count ?? 0),
      pendingValue: Number(row.pending_value ?? 0),
      approvedCount: Number(row.approved_count ?? 0),
      approvedValue: Number(row.approved_value ?? 0)
    };
  }
}

export const QUOTE_STATUS_LABEL: Record<QuoteStatus, string> = {
  pending: 'Waiting for approval',
  approved: 'Approved',
  rejected: 'Rejected',
  cancelled: 'Cancelled',
  billed: 'Billed',
  expired: 'Expired'
};
