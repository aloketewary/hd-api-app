import { Injectable, inject } from '@angular/core';
import { SupabaseService } from '../supabase.service';

/** Headline numbers. A field is null when the caller's role may not see it. */
export interface DashboardKpis {
  products: number;
  productsAdded30d: number;
  variants: number | null;
  locations: number | null;
  /** Stock on hand valued at selling price. */
  stockValue: number | null;
  lowVariants: number | null;
  outVariants: number | null;
}

/** One month of stock entering and leaving, valued at selling price. `month` is the first day, as YYYY-MM-DD. */
export interface MovementPoint {
  month: string;
  stockIn: number;
  stockOut: number;
}

export type ActivityReason = 'opening' | 'count' | 'transfer_in' | 'transfer_out' | 'sale' | 'purchase';

export interface ActivityItem {
  id: string;
  createdAt: string;
  reason: ActivityReason;
  change: number;
  quantityAfter: number;
  productName: string;
  variantName: string;
  unitSymbol: string;
  locationName: string;
  note: string;
}

const nullableNumber = (value: unknown): number | null => (value === null || value === undefined ? null : Number(value));

/**
 * The numbers behind the tenant dashboard. Each method is one database function that checks permissions and location
 * access itself, so a widget only asks for what it shows.
 */
@Injectable({ providedIn: 'root' })
export class DashboardService {
  private readonly supabase = inject(SupabaseService);

  async kpis(): Promise<DashboardKpis> {
    const { data, error } = await this.supabase.rpc('dashboard_kpis');
    if (error) {
      throw error;
    }
    const row = (Array.isArray(data) ? data[0] : data) ?? {};
    return {
      products: Number(row.products ?? 0),
      productsAdded30d: Number(row.products_added_30d ?? 0),
      variants: nullableNumber(row.variants),
      locations: nullableNumber(row.locations),
      stockValue: nullableNumber(row.stock_value),
      lowVariants: nullableNumber(row.low_variants),
      outVariants: nullableNumber(row.out_variants)
    };
  }

  /** Cost of the stock on hand. Null unless the caller holds products.cost.view. */
  async stockCostValue(): Promise<number | null> {
    const { data, error } = await this.supabase.rpc('stock_cost_value');
    if (error) {
      throw error;
    }
    return nullableNumber(data);
  }

  async movementSeries(months = 12): Promise<MovementPoint[]> {
    const { data, error } = await this.supabase.rpc('stock_movement_series', { p_months: months });
    if (error) {
      throw error;
    }
    return ((data ?? []) as any[]).map(row => ({
      month: String(row.month),
      stockIn: Number(row.stock_in),
      stockOut: Number(row.stock_out)
    }));
  }

  async recentActivity(limit = 8): Promise<ActivityItem[]> {
    const { data, error } = await this.supabase.rpc('recent_stock_activity', { p_limit: limit });
    if (error) {
      throw error;
    }
    return ((data ?? []) as any[]).map(row => ({
      id: row.id,
      createdAt: row.created_at,
      reason: row.reason,
      change: Number(row.change),
      quantityAfter: Number(row.quantity_after),
      productName: row.product_name,
      variantName: row.variant_name ?? '',
      unitSymbol: row.unit_symbol,
      locationName: row.location_name,
      note: row.note ?? ''
    }));
  }
}
