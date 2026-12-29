import { Injectable, inject } from '@angular/core';
import { SupabaseService } from '../../../core/supabase.service';
import { databaseErrorMessage } from '../../../core/database-error';

export type LocationKind = 'store' | 'warehouse';
export type StockStatus = 'out' | 'low' | 'ok';

export interface LocationRow {
  id: string;
  name: string;
  kind: LocationKind;
  address: string;
  city: string;
  isActive: boolean;
  /** The prefix of bill numbers made here, for example MS. Null until the first bill, or until one is set. */
  billPrefix: string | null;
}

export interface SaveLocationRequest {
  name: string;
  kind: LocationKind;
  address: string;
  city: string;
  isActive: boolean;
}

/** One variant at one location. */
export interface StockRow {
  variantId: string;
  productName: string;
  localName: string | null;
  variantName: string;
  code: string | null;
  unitSymbol: string;
  locationId: string;
  locationName: string;
  locationKind: LocationKind;
  quantity: number;
  reorderLevel: number;
  status: StockStatus;
}

export interface StockFilter {
  search: string;
  locationId: string | null;
  /** 'attention' lists the rows that are out or low, out first. */
  status: StockStatus | 'all' | 'attention';
  limit: number;
  offset: number;
}

export interface StockPage {
  rows: StockRow[];
  total: number;
}

/** One batch of goods received. `unitCost` is the price of one unit, and null when the caller may not see cost. */
export interface ReceiptRow {
  receivedAt: string;
  locationName: string;
  quantity: number;
  unitCost: number | null;
  note: string;
}
export interface ReceiveStockRequest {
  variantId: string;
  locationId: string;
  quantity: number;
  /** Price of ONE unit (one kg, one piece). Null receives the goods without touching the buy price. */
  unitCost: number | null;
  /** A new selling price per unit, or null to keep the current one. */
  sellingPrice: number | null;
  note: string;
}
export interface ReceiveStockResult {
  quantity: number;
  /** The buy price after averaging, or null when the caller may not see cost. */
  buyPrice: number | null;
}
export interface StockSummary {
  outVariants: number;
  lowVariants: number;
  variants: number;
  locations: number;
}

/**
 * Stores, warehouses and the stock held in each, as the database sees them. Row level security decides who may read,
 * and the database functions decide who may write: stock is never written by a plain table update.
 */
@Injectable({ providedIn: 'root' })
export class InventoryService {
  private readonly supabase = inject(SupabaseService);

  async listLocations(): Promise<LocationRow[]> {
    const { data, error } = await this.supabase
      .from('locations')
      .select('id, name, kind, address, city, is_active, bill_prefix')
      .order('is_active', { ascending: false })
      .order('name', { ascending: true });
    if (error) {
      throw error;
    }
    return (data ?? []).map(row => ({
      id: row.id,
      name: row.name,
      kind: row.kind === 'warehouse' ? 'warehouse' : 'store',
      address: row.address ?? '',
      city: row.city ?? '',
      isActive: row.is_active === true,
      billPrefix: row.bill_prefix ?? null
    }));
  }

  async createLocation(request: SaveLocationRequest): Promise<void> {
    const { error } = await this.supabase.from('locations').insert(this.toRow(request));
    if (error) {
      throw error;
    }
  }

  /** Sets the prefix of bill numbers made at a location. `startsNextYear` is true when this year's series keeps the old one. */
  async setBillPrefix(locationId: string, prefix: string): Promise<{ prefix: string; startsNextYear: boolean }> {
    const { data, error } = await this.supabase.rpc('set_location_bill_prefix', { p_location_id: locationId, p_prefix: prefix });
    if (error) {
      throw error;
    }
    const result = (data ?? {}) as { prefix?: string; startsNextYear?: boolean };
    return { prefix: result.prefix ?? prefix.trim().toUpperCase(), startsNextYear: result.startsNextYear === true };
  }

  async updateLocation(id: string, request: SaveLocationRequest): Promise<void> {
    const { data, error } = await this.supabase.from('locations').update(this.toRow(request)).eq('id', id).select('id');
    if (error) {
      throw error;
    }
    if (!data || data.length === 0) {
      throw new Error('You cannot change this location.');
    }
  }

  async listStock(filter: StockFilter): Promise<StockPage> {
    const { data, error } = await this.supabase.rpc('list_stock', {
      p_search: filter.search,
      p_location_id: filter.locationId,
      p_status: filter.status,
      p_limit: filter.limit,
      p_offset: filter.offset
    });
    if (error) {
      throw error;
    }
    const rows = (data ?? []) as any[];
    return {
      rows: rows.map(row => ({
        variantId: row.variant_id,
        productName: row.product_name,
        localName: row.local_name ?? null,
        variantName: row.variant_name ?? '',
        code: row.code ?? null,
        unitSymbol: row.unit_symbol,
        locationId: row.location_id,
        locationName: row.location_name,
        locationKind: row.location_kind === 'warehouse' ? 'warehouse' : 'store',
        quantity: Number(row.quantity),
        reorderLevel: Number(row.reorder_level),
        status: row.status === 'out' || row.status === 'low' ? row.status : 'ok'
      })),
      total: rows.length > 0 ? Number(rows[0].total_count) : 0
    };
  }

  async summary(): Promise<StockSummary> {
    const { data, error } = await this.supabase.rpc('stock_summary');
    if (error) {
      throw error;
    }
    const row = (Array.isArray(data) ? data[0] : data) ?? {};
    return {
      outVariants: Number(row.out_variants ?? 0),
      lowVariants: Number(row.low_variants ?? 0),
      variants: Number(row.variants ?? 0),
      locations: Number(row.locations ?? 0)
    };
  }

  /** Sets the counted quantity and/or the reorder level of a variant at a location. A null value keeps the current one. */
  async setStock(variantId: string, locationId: string, quantity: number | null, reorderLevel: number | null, note: string): Promise<void> {
    const { error } = await this.supabase.rpc('set_stock', {
      p_variant_id: variantId,
      p_location_id: locationId,
      p_quantity: quantity,
      p_reorder_level: reorderLevel,
      p_note: note
    });
    if (error) {
      throw error;
    }
  }

  /** Receives a batch of goods. The database adds the stock, logs the batch cost and averages the buy price. */
  async receiveStock(request: ReceiveStockRequest): Promise<ReceiveStockResult> {
    const { data, error } = await this.supabase.rpc('receive_stock', {
      p_variant_id: request.variantId,
      p_location_id: request.locationId,
      p_quantity: request.quantity,
      p_unit_cost: request.unitCost,
      p_selling_price: request.sellingPrice,
      p_note: request.note
    });
    if (error) {
      throw error;
    }
    const result = (data ?? {}) as { quantity?: number | string; buyPrice?: number | string | null };
    return {
      quantity: Number(result.quantity ?? 0),
      buyPrice: result.buyPrice === null || result.buyPrice === undefined ? null : Number(result.buyPrice)
    };
  }
  /** The latest batches received for a variant, newest first. */
  async recentReceipts(variantId: string, limit = 5): Promise<ReceiptRow[]> {
    const { data, error } = await this.supabase.rpc('recent_receipts', { p_variant_id: variantId, p_limit: limit });
    if (error) {
      throw error;
    }
    return ((data ?? []) as any[]).map(row => ({
      receivedAt: row.received_at,
      locationName: row.location_name,
      quantity: Number(row.quantity),
      unitCost: row.unit_cost === null || row.unit_cost === undefined ? null : Number(row.unit_cost),
      note: row.note ?? ''
    }));
  }
  /** What is on hand across every location and, with products.cost.view, the current buy price per unit. */
  async costContext(variantId: string, withCost: boolean): Promise<{ onHand: number; buyPrice: number | null }> {
    const [stock, cost] = await Promise.all([
      this.supabase.from('product_variants').select('stock').eq('id', variantId).maybeSingle(),
      withCost ? this.supabase.rpc('get_variant_costs', { p_variant_ids: [variantId] }) : Promise.resolve({ data: null, error: null })
    ]);
    if (stock.error) {
      throw stock.error;
    }
    if (cost.error) {
      throw cost.error;
    }
    const row = ((cost.data ?? []) as any[])[0];
    return { onHand: Number(stock.data?.stock ?? 0), buyPrice: row ? Number(row.buy_price) : null };
  }
  async transferStock(variantId: string, fromLocationId: string, toLocationId: string, quantity: number, note: string): Promise<void> {
    const { error } = await this.supabase.rpc('transfer_stock', {
      p_variant_id: variantId,
      p_from_location: fromLocationId,
      p_to_location: toLocationId,
      p_quantity: quantity,
      p_note: note
    });
    if (error) {
      throw error;
    }
  }

  private toRow(request: SaveLocationRequest) {
    return {
      name: request.name,
      kind: request.kind,
      address: request.address,
      city: request.city,
      is_active: request.isActive
    };
  }
}

/**
 * User-facing text for a failed location or stock change. The database's own sentences (raised with a plain
 * message, code P0001) are shown as they are.
 */
export function inventoryErrorMessage(error: unknown, fallback = 'The change could not be saved. Try again.'): string {
  const code = (error as { code?: unknown } | null)?.code;
  const message = String((error as { message?: unknown } | null)?.message ?? '');
  if (code === 'P0001' && message) {
    return message;
  }
  if (code === '23505') {
    return 'A location with that name already exists.';
  }
  if (code === '42501' || /row-level security/i.test(message)) {
    return 'You are not allowed to do that.';
  }
  if (message.startsWith('You cannot')) {
    return message;
  }
  return databaseErrorMessage(error) ?? fallback;
}

/** "12" or "12.5": whole numbers without decimals, others with up to 3. */
export function formatQuantity(value: number): string {
  return Number.isInteger(value) ? String(value) : String(Number(value.toFixed(3)));
}
