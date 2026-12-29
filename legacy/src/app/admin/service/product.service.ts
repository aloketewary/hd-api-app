import { Injectable } from '@angular/core';
import { from, Observable } from 'rxjs';
import { map, switchMap } from 'rxjs/operators';
import * as XLSX from 'xlsx';
import { FilesModel } from 'src/app/shared/model/files-model.model';
import { PageableResponse } from 'src/app/shared/model/pageable-response';
import { SupabaseService } from 'src/app/shared/service/supabase/supabase.service';
import { pageRange, throwOnError } from 'src/app/shared/service/supabase/supabase.util';
import { Product, ProductData } from '../models/product';

/** One row of the `products` table. Each row is a product variant. */
interface ProductRow {
  id: string;
  product_name: string;
  is_active: boolean;
  parent_id: string;
  variant: string;
  variant_name: string;
  variant_id: string;
  variant_is_active: boolean;
  stock_total: number;
  whole_sale_price: number;
  buy_price: number;
  unit: string;
  multi_text: string;
  on_sale: boolean;
  on_sale_price: number;
  selling_price: number;
}

const BULK_SHEET_NAME = 'Products';
const BULK_INSERT_CHUNK_SIZE = 500;

@Injectable({
  providedIn: 'root'
})
export class ProductService {

  constructor(private supabase: SupabaseService) { }

  getProductList<T>(): Observable<T[]> {
    return from(
      this.supabase.from('products').select('*').eq('is_active', true)
    ).pipe(
      map(result => (throwOnError(result) as ProductRow[]).map(toProduct) as unknown as T[])
    );
  }

  deleteProduct<T>(product: ProductData): Observable<boolean> {
    return from(
      this.supabase.from('products').delete().eq('id', product.id)
    ).pipe(
      map(result => {
        throwOnError(result);
        return true;
      })
    );
  }

  updateProduct<T>(id: string, product: Product): Observable<T> {
    return from(
      this.supabase.from('products')
        .update({ ...toRow(product), modified_date: new Date().toISOString() })
        .eq('id', id)
        .select()
        .single()
    ).pipe(
      map(result => toProduct(throwOnError(result) as ProductRow) as unknown as T)
    );
  }

  addNewProduct<T>(product: Product): Observable<T> {
    return from(
      this.supabase.from('products')
        .insert({ ...toRow(product), created_date: new Date().toISOString() })
        .select()
        .single()
    ).pipe(
      map(result => toProduct(throwOnError(result) as ProductRow) as unknown as T)
    );
  }

  deleteAllProduct<T>(id: string[]): Observable<T[]> {
    return from(
      this.supabase.from('products').delete().in('id', id).select()
    ).pipe(
      map(result => (throwOnError(result) as ProductRow[]).map(toProduct) as unknown as T[])
    );
  }

  /**
   * Pages through products whose name contains `filter`.
   * `sortDirection` is 'asc' or 'desc' and orders by id.
   */
  getPageableProductList<T>(filter: string, sortDirection: string, pageNumber: number, pageSize: number):
    Observable<PageableResponse<T>> {
    const { start, end } = pageRange(pageNumber, pageSize);
    const term = escapeLikeTerm(filter ?? '');
    return from(
      this.supabase.from('products')
        .select('*', { count: 'exact' })
        .ilike('product_name', `%${term}%`)
        .order('id', { ascending: sortDirection === 'asc' })
        .range(start, end)
    ).pipe(
      map(result => {
        const rows = (throwOnError(result) ?? []) as ProductRow[];
        const totalElements = result.count ?? 0;
        return {
          content: rows.map(toProduct) as unknown as T[],
          totalElements,
          totalPages: Math.ceil(totalElements / pageSize),
          number: pageNumber,
          size: pageSize,
        } as unknown as PageableResponse<T>;
      })
    );
  }

  /**
   * Reads an Excel file with a "Products" sheet and inserts one product row per data row.
   * Columns, in order: product name, variant, variant name, parent id, buy price, unit,
   * stock total, on sale, on sale price, whole sale price, selling price, multi text.
   * Row 1 is the header.
   */
  insertBulkProductFromExcel(file: File): Observable<FilesModel> {
    return from(this.parseExcelRows(file)).pipe(
      switchMap(rows => this.insertInChunks(rows)),
      map(() => ({ fileName: file.name, filePath: null }))
    );
  }

  private async parseExcelRows(file: File): Promise<Array<Record<string, unknown>>> {
    const workbook = XLSX.read(await file.arrayBuffer(), { type: 'array' });
    const sheet = workbook.Sheets[BULK_SHEET_NAME];
    if (!sheet) {
      throw new Error(`Sheet "${BULK_SHEET_NAME}" not found in ${file.name}`);
    }
    const grid = XLSX.utils.sheet_to_json<unknown[]>(sheet, { header: 1, defval: '' });
    return grid
      .slice(1)
      .filter(cells => cells.some(cell => cell !== ''))
      .map(cells => ({
        product_name: String(cells[0]),
        variant: String(cells[1]),
        variant_name: String(cells[2]),
        parent_id: toNumber(cells[3], 'parent id').toString(),
        buy_price: toNumber(cells[4], 'buy price'),
        unit: String(cells[5]),
        stock_total: Math.trunc(toNumber(cells[6], 'stock total')),
        on_sale: String(cells[7]).toLowerCase() === 'true',
        on_sale_price: toNumber(cells[8], 'on sale price'),
        whole_sale_price: toNumber(cells[9], 'whole sale price'),
        selling_price: toNumber(cells[10], 'selling price'),
        multi_text: String(cells[11]),
        is_active: true,
        variant_is_active: true,
        created_date: new Date().toISOString(),
      }));
  }

  private async insertInChunks(rows: Array<Record<string, unknown>>): Promise<void> {
    for (let i = 0; i < rows.length; i += BULK_INSERT_CHUNK_SIZE) {
      const chunk = rows.slice(i, i + BULK_INSERT_CHUNK_SIZE);
      throwOnError(await this.supabase.from('products').insert(chunk));
    }
  }
}

function toProduct(row: ProductRow): Product {
  return Object.assign(new Product(), {
    id: row.id,
    productName: row.product_name,
    isActive: row.is_active,
    parentId: row.parent_id,
    variant: row.variant,
    variantName: row.variant_name,
    stockTotal: row.stock_total,
    wholeSalePrice: row.whole_sale_price,
    buyPrice: row.buy_price,
    unit: row.unit,
    multiText: row.multi_text,
    onSale: row.on_sale,
    onSalePrice: row.on_sale_price,
    sellingPrice: row.selling_price,
  });
}

function toRow(product: Partial<Product>): Partial<ProductRow> {
  return {
    product_name: product.productName,
    is_active: product.isActive,
    parent_id: product.parentId,
    variant: product.variant,
    variant_name: product.variantName,
    variant_is_active: product.isActive,
    stock_total: product.stockTotal,
    whole_sale_price: product.wholeSalePrice,
    buy_price: product.buyPrice,
    unit: product.unit,
    multi_text: product.multiText,
    on_sale: product.onSale,
    on_sale_price: product.onSalePrice,
    selling_price: product.sellingPrice,
  };
}

/** Escapes LIKE wildcards so user input matches literally. */
function escapeLikeTerm(term: string): string {
  return term.replace(/[\\%_]/g, '\\$&');
}

function toNumber(value: unknown, field: string): number {
  if (value === '' || value === null || value === undefined) {
    return 0;
  }
  const parsed = Number(value);
  if (Number.isNaN(parsed)) {
    throw new Error(`Invalid ${field} "${value}"`);
  }
  return parsed;
}
