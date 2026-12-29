import { Injectable, inject } from '@angular/core';
import { SupabaseService } from '../../../core/supabase.service';

export type PaymentMode = 'cash' | 'card' | 'upi' | 'bank';
export type BillStatus = 'final' | 'voided';

export interface LocationOption {
  id: string;
  name: string;
  kind: 'store' | 'warehouse';
}

/** What the counter needs to sell an item: the price the bill will use, the tax rate, and how much is here. */
export interface SellableItem {
  variantId: string;
  productName: string;
  localName: string | null;
  variantName: string;
  code: string | null;
  unitSymbol: string;
  unitPrice: number;
  listPrice: number;
  onSale: boolean;
  taxRatePct: number;
  /** In stock at the location being sold from. */
  available: number;
  /** In stock at the person's other active locations, added up. */
  elsewhere: number;
}

/** One location that holds some of an item. */
export interface ItemAvailability {
  locationId: string;
  locationName: string;
  kind: 'store' | 'warehouse';
  quantity: number;
}

export interface BillLineInput {
  variantId: string;
  quantity: number;
  discount: number;
}

export interface PaymentInput {
  mode: PaymentMode;
  amount: number;
  reference: string;
}

export interface CreateBillRequest {
  requestId: string;
  locationId: string;
  partyId: string | null;
  lines: BillLineInput[];
  payments: PaymentInput[];
}

export interface BillFilter {
  search: string;
  status: 'all' | BillStatus;
  from: string | null;
  to: string | null;
  limit: number;
  offset: number;
}

export interface BillSummary {
  id: string;
  number: string;
  createdAt: string;
  status: BillStatus;
  locationName: string;
  partyName: string | null;
  itemCount: number;
  grandTotal: number;
  paidTotal: number;
  balance: number;
}

export interface BillPage {
  rows: BillSummary[];
  total: number;
  /** Total and unpaid amount of the matching bills that are not void. */
  rangeTotal: number;
  rangeBalance: number;
}

export interface BillItem {
  lineNo: number;
  productName: string;
  variantName: string;
  unitSymbol: string;
  quantity: number;
  unitPrice: number;
  lineGross: number;
  lineDiscount: number;
  taxRatePct: number;
  lineTax: number;
  lineTotal: number;
  /** What earlier returns already took back from this line. */
  returnedQuantity: number;
  returnedNet: number;
  returnedTax: number;
}

export interface BillDetail {
  id: string;
  number: string;
  status: BillStatus;
  createdAt: string;
  voidedAt: string | null;
  voidReason: string | null;
  workspace: { name: string; gstin: string };
  location: { id: string; name: string; address: string; city: string };
  party: { id: string; name: string; phone: string; gstin: string; address: string; city: string } | null;
  subtotal: number;
  discountTotal: number;
  taxTotal: number;
  grandTotal: number;
  paidTotal: number;
  balance: number;
  /** Value of the items taken back, and the part of it paid back as money. */
  returnedTotal: number;
  refundedTotal: number;
  returns: { id: string; number: string; createdAt: string; grandTotal: number; refund: number }[];
  items: BillItem[];
  payments: { mode: PaymentMode; amount: number; reference: string }[];
  /** Money collected against this bill after it was made. */
  collections: { collectionId: string; at: string; mode: PaymentMode; amount: number; reference: string }[];
}

/**
 * Bills as the database sees them. The database prices every line, checks stock and discount limits, numbers the bill
 * and moves stock in one step, so this service only sends what was chosen and reads back what was made.
 */
@Injectable({ providedIn: 'root' })
export class BillsService {
  private readonly supabase = inject(SupabaseService);

  async listLocations(): Promise<LocationOption[]> {
    const { data, error } = await this.supabase.rpc('list_my_locations');
    if (error) {
      throw error;
    }
    return ((data ?? []) as any[]).map(row => ({
      id: row.id,
      name: row.name,
      kind: row.kind === 'warehouse' ? 'warehouse' : 'store'
    }));
  }

  async searchItems(locationId: string, search: string, limit = 20): Promise<SellableItem[]> {
    const { data, error } = await this.supabase.rpc('search_sellable_items', {
      p_location_id: locationId,
      p_search: search,
      p_limit: limit
    });
    if (error) {
      throw error;
    }
    return ((data ?? []) as any[]).map(row => ({
      variantId: row.variant_id,
      productName: row.product_name,
      localName: row.local_name ?? null,
      variantName: row.variant_name ?? '',
      code: row.code ?? null,
      unitSymbol: row.unit_symbol,
      unitPrice: Number(row.unit_price),
      listPrice: Number(row.list_price),
      onSale: row.on_sale === true,
      taxRatePct: Number(row.tax_rate_pct),
      available: Number(row.available),
      elsewhere: Number(row.elsewhere ?? 0)
    }));
  }
  /** Where an item is in stock, among the locations the person may use. Most stock first. */
  async availability(variantId: string): Promise<ItemAvailability[]> {
    const { data, error } = await this.supabase.rpc('item_availability', { p_variant_id: variantId });
    if (error) {
      throw error;
    }
    return ((data ?? []) as any[]).map(row => ({
      locationId: row.location_id,
      locationName: row.location_name,
      kind: row.kind === 'warehouse' ? 'warehouse' : 'store',
      quantity: Number(row.quantity)
    }));
  }

  /** Makes the bill and returns its id. Asking again with the same request id returns the bill already made. */
  async create(request: CreateBillRequest): Promise<string> {
    const { data, error } = await this.supabase.rpc('create_bill', {
      p_request_id: request.requestId,
      p_location_id: request.locationId,
      p_party_id: request.partyId,
      p_lines: request.lines.map(line => ({ variant_id: line.variantId, quantity: line.quantity, discount: line.discount })),
      p_payments: request.payments.map(payment => ({ mode: payment.mode, amount: payment.amount, reference: payment.reference }))
    });
    if (error) {
      throw error;
    }
    return String(data);
  }

  async void(billId: string, reason: string): Promise<void> {
    const { error } = await this.supabase.rpc('void_bill', { p_bill_id: billId, p_reason: reason });
    if (error) {
      throw error;
    }
  }

  async list(filter: BillFilter): Promise<BillPage> {
    const { data, error } = await this.supabase.rpc('list_bills', {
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
        status: row.status === 'voided' ? 'voided' : 'final',
        locationName: row.location_name,
        partyName: row.party_name ?? null,
        itemCount: Number(row.item_count),
        grandTotal: Number(row.grand_total),
        paidTotal: Number(row.paid_total),
        balance: Number(row.balance)
      })),
      total: rows.length > 0 ? Number(rows[0].total_count) : 0,
      rangeTotal: rows.length > 0 ? Number(rows[0].range_total) : 0,
      rangeBalance: rows.length > 0 ? Number(rows[0].range_balance) : 0
    };
  }

  /** The bill with its lines and payments, or null when it does not exist or may not be read. */
  async get(billId: string): Promise<BillDetail | null> {
    const { data, error } = await this.supabase.rpc('get_bill', { p_bill_id: billId });
    if (error) {
      throw error;
    }
    if (!data) {
      return null;
    }
    const bill = data as any;
    return {
      id: bill.id,
      number: bill.number,
      status: bill.status === 'voided' ? 'voided' : 'final',
      createdAt: bill.createdAt,
      voidedAt: bill.voidedAt ?? null,
      voidReason: bill.voidReason ?? null,
      workspace: { name: bill.workspace?.name ?? '', gstin: bill.workspace?.gstin ?? '' },
      location: {
        id: bill.location.id,
        name: bill.location.name,
        address: bill.location.address ?? '',
        city: bill.location.city ?? ''
      },
      party: bill.party
        ? {
            id: bill.party.id,
            name: bill.party.name,
            phone: bill.party.phone ?? '',
            gstin: bill.party.gstin ?? '',
            address: bill.party.address ?? '',
            city: bill.party.city ?? ''
          }
        : null,
      subtotal: Number(bill.subtotal),
      discountTotal: Number(bill.discountTotal),
      taxTotal: Number(bill.taxTotal),
      grandTotal: Number(bill.grandTotal),
      paidTotal: Number(bill.paidTotal),
      balance: Number(bill.balance),
      returnedTotal: Number(bill.returnedTotal ?? 0),
      refundedTotal: Number(bill.refundedTotal ?? 0),
      returns: ((bill.returns ?? []) as any[]).map(row => ({
        id: row.id,
        number: row.number,
        createdAt: row.createdAt,
        grandTotal: Number(row.grandTotal),
        refund: Number(row.refund)
      })),
      items: ((bill.items ?? []) as any[]).map(item => ({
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
        lineTotal: Number(item.lineTotal),
        returnedQuantity: Number(item.returnedQuantity ?? 0),
        returnedNet: Number(item.returnedNet ?? 0),
        returnedTax: Number(item.returnedTax ?? 0)
      })),
      payments: ((bill.payments ?? []) as any[]).map(payment => ({
        mode: payment.mode,
        amount: Number(payment.amount),
        reference: payment.reference ?? ''
      })),
      collections: ((bill.collections ?? []) as any[]).map(row => ({
        collectionId: row.collectionId,
        at: row.at,
        mode: row.mode,
        amount: Number(row.amount),
        reference: row.reference ?? ''
      }))
    };
  }
}

/** The database's own sentences (plain exceptions, code P0001) are shown as they are. */
export function billErrorMessage(error: unknown, fallback = 'The bill could not be saved. Try again.'): string {
  const code = (error as { code?: unknown } | null)?.code;
  const message = String((error as { message?: unknown } | null)?.message ?? '');
  if (code === 'P0001' && message) {
    return message;
  }
  if (code === '42501' || /row-level security|permission denied/i.test(message)) {
    return 'You are not allowed to do that.';
  }
  return fallback;
}
