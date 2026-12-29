import { Injectable, inject } from '@angular/core';
import { AuthService } from '../../../core/auth/auth.service';
import { SupabaseService } from '../../../core/supabase.service';
import { ImportRow, parseImportSheet, ParsedImport, TEMPLATE_EXAMPLES, TEMPLATE_HEADERS } from './product-import';
import { databaseErrorMessage } from '../../../core/database-error';

export interface VariantRow {
  id: string;
  productId: string;
  productName: string;
  localName: string;
  code: string;
  variantName: string;
  unitId: string;
  unitSymbol: string;
  stock: number;
  /** Null unless the signed-in user holds products.cost.view. */
  buyPrice: number | null;
  wholesalePrice: number;
  sellingPrice: number;
  onSale: boolean;
  salePrice: number;
  /** Tax added on top of the price, in percent. */
  taxRatePct: number;
  isActive: boolean;
}

export interface VariantPage {
  rows: VariantRow[];
  total: number;
}

export interface SaveVariantRequest {
  variantId: string | null;
  productName: string;
  localName: string;
  code: string;
  variantName: string;
  unitId: string;
  stock: number;
  buyPrice: number;
  wholesalePrice: number;
  sellingPrice: number;
  onSale: boolean;
  salePrice: number;
  isActive: boolean;
  /** The tax rate to store after saving, or null to leave it as it is. */
  taxRatePct?: number | null;
}

/**
 * The product catalog. Reads need products.view, changes need products.manage, both enforced by the database.
 * Saves and imports go through database functions, so a product and its variant are written together.
 */
@Injectable({ providedIn: 'root' })
export class ProductsService {
  private readonly supabase = inject(SupabaseService);
  private readonly auth = inject(AuthService);

  async list(search: string, limit: number, offset: number): Promise<VariantPage> {
    const { data, error } = await this.supabase.rpc('list_variants', { p_search: search, p_limit: limit, p_offset: offset });
    if (error) {
      throw error;
    }
    const rows: VariantRow[] = ((data ?? []) as any[]).map(row => ({
      id: row.id,
      productId: row.product_id,
      productName: row.product_name,
      localName: row.local_name ?? '',
      code: row.code ?? '',
      variantName: row.variant_name,
      unitId: row.unit_id,
      unitSymbol: row.unit_symbol,
      stock: Number(row.stock),
      buyPrice: null,
      wholesalePrice: Number(row.wholesale_price),
      sellingPrice: Number(row.selling_price),
      onSale: row.on_sale,
      salePrice: Number(row.sale_price),
      taxRatePct: Number(row.tax_rate_pct ?? 0),
      isActive: row.is_active
    }));
    if (rows.length > 0 && this.auth.can('products.cost.view')) {
      await this.attachCosts(rows);
    }
    const total = data && (data as any[]).length > 0 ? Number((data as any[])[0].total_count) : 0;
    return { rows, total };
  }

  /** Fills buy prices. The database answers only for people with products.cost.view, and at most 200 variants a call. */
  private async attachCosts(rows: VariantRow[]): Promise<void> {
    const { data, error } = await this.supabase.rpc('get_variant_costs', { p_variant_ids: rows.map(row => row.id) });
    if (error) {
      throw error;
    }
    const costs = new Map(((data ?? []) as any[]).map(row => [row.variant_id as string, Number(row.buy_price)]));
    for (const row of rows) {
      row.buyPrice = costs.get(row.id) ?? null;
    }
  }

  async save(request: SaveVariantRequest): Promise<void> {
    const { data, error } = await this.supabase.rpc('save_variant', {
      p_variant_id: request.variantId,
      p_product_name: request.productName,
      p_local_name: request.localName,
      p_code: request.code,
      p_variant_name: request.variantName,
      p_unit_id: request.unitId,
      p_stock: request.stock,
      p_buy_price: request.buyPrice,
      p_wholesale_price: request.wholesalePrice,
      p_selling_price: request.sellingPrice,
      p_on_sale: request.onSale,
      p_sale_price: request.salePrice,
      p_is_active: request.isActive
    });
    if (error) {
      throw error;
    }
    if (request.taxRatePct !== undefined && request.taxRatePct !== null) {
      const tax = await this.supabase.rpc('set_variant_tax_rate', { p_variant_id: String(data), p_pct: request.taxRatePct });
      if (tax.error) {
        throw tax.error;
      }
    }
  }

  async setActive(variantId: string, isActive: boolean): Promise<void> {
    const { data, error } = await this.supabase.from('product_variants').update({ is_active: isActive }).eq('id', variantId).select('id');
    if (error) {
      throw error;
    }
    if (!data || data.length === 0) {
      throw new Error('You cannot change this variant.');
    }
  }

  async remove(variantId: string): Promise<void> {
    const { data, error } = await this.supabase.rpc('delete_variant', { p_variant_id: variantId });
    if (error) {
      throw error;
    }
    if (data !== true) {
      throw new Error('You cannot delete this variant.');
    }
  }

  /**
   * Reads the first sheet of an Excel or CSV file into import rows. The xlsx library is loaded only here,
   * so it stays out of the pages that do not import.
   */
  async readFile(file: File): Promise<ParsedImport> {
    const XLSX = await import('xlsx');
    const workbook = XLSX.read(await file.arrayBuffer(), { type: 'array' });
    const sheet = workbook.Sheets[workbook.SheetNames[0]];
    if (!sheet) {
      return { rows: [], problems: ['The file has no sheet.'] };
    }
    return parseImportSheet(XLSX.utils.sheet_to_json<unknown[]>(sheet, { header: 1, defval: '', raw: true }));
  }

  /**
   * Imports the rows in one transaction: every row is saved, or none is.
   * @returns how many variants were saved
   * @throws an Error whose message names the failing row, such as 'Row 3: The unit "box" does not exist.'
   */
  async importRows(rows: ImportRow[]): Promise<number> {
    const { data, error } = await this.supabase.rpc('import_products', { p_rows: rows });
    if (error) {
      throw error;
    }
    return Number((data as { variants?: number } | null)?.variants ?? 0);
  }

  async downloadTemplate(): Promise<void> {
    const XLSX = await import('xlsx');
    const sheet = XLSX.utils.aoa_to_sheet([TEMPLATE_HEADERS, ...TEMPLATE_EXAMPLES]);
    sheet['!cols'] = TEMPLATE_HEADERS.map(title => ({ wch: Math.max(12, title.length + 2) }));
    const workbook = XLSX.utils.book_new();
    XLSX.utils.book_append_sheet(workbook, sheet, 'Products');
    XLSX.writeFile(workbook, 'products-template.xlsx');
  }
}

/**
 * User-facing text for a failed save, delete or import. The database functions raise plain sentences, shown as they are.
 */
export function productErrorMessage(error: unknown, fallback = 'The product could not be saved. Try again.'): string {
  const code = (error as { code?: unknown } | null)?.code;
  const message = String((error as { message?: unknown } | null)?.message ?? '');
  if (code === 'P0001' && message) {
    return message;
  }
  if (code === '23503') {
    return 'That unit or product no longer exists. Refresh the page and try again.';
  }
  if (message.startsWith('You cannot')) {
    return message;
  }
  return databaseErrorMessage(error) ?? fallback;
}
