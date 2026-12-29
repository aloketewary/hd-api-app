/**
 * Reads the rows of an import sheet. Pure functions, so they are easy to test: reading the file itself
 * (xlsx) happens in ProductsService.
 */

import { MAX_MONEY, MAX_QUANTITY, amountLimitMessage } from '../../../core/validators';

/** The same text limits as the product form. */
const TEXT_LIMITS: ReadonlyArray<readonly ['product' | 'localName' | 'code' | 'variant', number]> = [
  ['product', 200], ['localName', 200], ['code', 60], ['variant', 200]
];

export interface ImportRow {
  /** The row number in the sheet, counting the header as row 1. */
  row: number;
  product: string;
  localName: string;
  code: string;
  variant: string;
  unit: string;
  stock: number;
  buyPrice: number;
  wholesalePrice: number;
  sellingPrice: number;
  onSale: boolean;
  salePrice: number;
  /** Tax in percent, for example 18. A blank cell means 0. */
  taxRate: number;
}

export interface ParsedImport {
  rows: ImportRow[];
  problems: string[];
}

/** Column titles of the downloadable template, in order. */
export const TEMPLATE_HEADERS = [
  'Product', 'Local name', 'Code', 'Variant', 'Unit', 'Stock',
  'Buy price', 'Wholesale price', 'Selling price', 'On sale', 'Sale price', 'Tax %'
];

export const TEMPLATE_EXAMPLES: Array<Array<string | number>> = [
  ['Hex bolt', '', 'HB-8-40', 'M8 x 40 mm', 'pc', 120, 2.5, 3, 4, 'no', 0, 18],
  ['Hex bolt', '', 'HB-8-60', 'M8 x 60 mm', 'pc', 80, 3, 3.5, 5, 'yes', 4.5, 18]
];

type Field = keyof Omit<ImportRow, 'row'>;

// Header titles are compared with spaces, case and punctuation removed, so "Buy price", "buy_price" and "BuyPrice" match.
const HEADER_ALIASES: Record<Field, string[]> = {
  product: ['product', 'productname', 'name', 'item'],
  localName: ['localname', 'localproductname'],
  code: ['code', 'sku', 'variantcode', 'itemcode'],
  variant: ['variant', 'variantname', 'size'],
  unit: ['unit', 'unitsymbol', 'uom'],
  stock: ['stock', 'quantity', 'qty', 'stocktotal'],
  buyPrice: ['buyprice', 'buyingprice', 'cost', 'costprice', 'purchaseprice'],
  wholesalePrice: ['wholesaleprice', 'wholesale'],
  sellingPrice: ['sellingprice', 'retailprice', 'price', 'mrp'],
  onSale: ['onsale', 'sale', 'offer'],
  salePrice: ['saleprice', 'onsaleprice', 'offerprice'],
  taxRate: ['tax', 'taxpct', 'taxpercent', 'taxrate', 'gst', 'gstpct', 'gstrate', 'gstpercent']
};

const FIELD_TITLES: Record<Field, string> = {
  product: 'Product', localName: 'Local name', code: 'Code', variant: 'Variant', unit: 'Unit', stock: 'Stock',
  buyPrice: 'Buy price', wholesalePrice: 'Wholesale price', sellingPrice: 'Selling price', onSale: 'On sale', salePrice: 'Sale price', taxRate: 'Tax %'
};

const NUMBER_FIELDS: Field[] = ['stock', 'buyPrice', 'wholesalePrice', 'sellingPrice', 'salePrice', 'taxRate'];
const MAX_PROBLEMS = 10;
export const MAX_IMPORT_ROWS = 2000;

function normalizeHeader(value: unknown): string {
  return String(value ?? '').toLowerCase().replace(/[^a-z0-9]/g, '');
}

function text(value: unknown): string {
  return value === null || value === undefined ? '' : String(value).trim();
}

function toNumber(value: unknown): number | null {
  if (typeof value === 'number') {
    return Number.isFinite(value) ? value : null;
  }
  // "18%" is read as 18.
  const cleaned = text(value).replace(/,/g, '').replace(/%$/, '').trim();
  if (cleaned === '') {
    return 0;
  }
  const parsed = Number(cleaned);
  return Number.isFinite(parsed) ? parsed : null;
}

function toBoolean(value: unknown): boolean {
  if (typeof value === 'boolean') {
    return value;
  }
  return ['yes', 'y', 'true', '1', 'on'].includes(text(value).toLowerCase());
}

/**
 * Turns the cells of a sheet (first row = header) into import rows. Nothing is returned for import when any
 * row has a problem, so a file is imported whole or not at all.
 */
export function parseImportSheet(grid: unknown[][]): ParsedImport {
  const problems: string[] = [];
  if (!grid || grid.length === 0) {
    return { rows: [], problems: ['The file is empty.'] };
  }

  const columns = new Map<Field, number>();
  grid[0].forEach((title, index) => {
    const key = normalizeHeader(title);
    for (const field of Object.keys(HEADER_ALIASES) as Field[]) {
      if (!columns.has(field) && HEADER_ALIASES[field].includes(key)) {
        columns.set(field, index);
      }
    }
  });
  for (const required of ['product', 'unit'] as Field[]) {
    if (!columns.has(required)) {
      problems.push(`The first row needs a "${FIELD_TITLES[required]}" column.`);
    }
  }
  if (problems.length > 0) {
    return { rows: [], problems };
  }

  const cell = (cells: unknown[], field: Field): unknown => (columns.has(field) ? cells[columns.get(field)!] : '');
  const rows: ImportRow[] = [];
  const addProblem = (message: string) => {
    if (problems.length < MAX_PROBLEMS) {
      problems.push(message);
    } else if (problems.length === MAX_PROBLEMS) {
      problems.push('More problems were found. Fix these first.');
    }
  };

  grid.slice(1).forEach((cells, index) => {
    const rowNumber = index + 2;
    if (!cells || cells.every(value => text(value) === '')) {
      return;
    }
    const row: ImportRow = {
      row: rowNumber,
      product: text(cell(cells, 'product')),
      localName: text(cell(cells, 'localName')),
      code: text(cell(cells, 'code')),
      variant: text(cell(cells, 'variant')),
      unit: text(cell(cells, 'unit')),
      stock: 0,
      buyPrice: 0,
      wholesalePrice: 0,
      sellingPrice: 0,
      onSale: toBoolean(cell(cells, 'onSale')),
      salePrice: 0,
      taxRate: 0
    };
    if (!row.product) {
      addProblem(`Row ${rowNumber}: the product name is empty.`);
    }
    if (!row.unit) {
      addProblem(`Row ${rowNumber}: the unit is empty.`);
    }
    for (const field of NUMBER_FIELDS) {
      const value = toNumber(cell(cells, field));
      if (value === null) {
        addProblem(`Row ${rowNumber}: "${FIELD_TITLES[field]}" must be a number.`);
      } else if (value < 0) {
        addProblem(`Row ${rowNumber}: "${FIELD_TITLES[field]}" cannot be negative.`);
      } else {
        const limit = field === 'stock' ? amountLimitMessage(value, MAX_QUANTITY, 3)
          : field === 'taxRate' ? null : amountLimitMessage(value, MAX_MONEY, 2);
        if (limit) {
          addProblem(`Row ${rowNumber}: "${FIELD_TITLES[field]}". ${limit}`);
        }
        row[field as 'stock'] = value;
      }
    }
    for (const [field, max] of TEXT_LIMITS) {
      if (row[field].length > max) {
        addProblem(`Row ${rowNumber}: "${FIELD_TITLES[field]}" is longer than ${max} characters.`);
      }
    }
    if (row.taxRate > 100) {
      addProblem(`Row ${rowNumber}: "${FIELD_TITLES.taxRate}" is between 0 and 100.`);
    }
    if (row.onSale && row.salePrice <= 0) {
      addProblem(`Row ${rowNumber}: a row on sale needs a "Sale price" above zero.`);
    }
    if (row.onSale && row.salePrice > row.sellingPrice) {
      addProblem(`Row ${rowNumber}: the "Sale price" cannot be above the "Selling price".`);
    }
    rows.push(row);
  });

  if (problems.length > 0) {
    return { rows: [], problems };
  }
  if (rows.length === 0) {
    return { rows: [], problems: ['The file has no rows below the header.'] };
  }
  if (rows.length > MAX_IMPORT_ROWS) {
    return { rows: [], problems: [`Import at most ${MAX_IMPORT_ROWS} rows at a time. This file has ${rows.length}.`] };
  }
  return { rows, problems: [] };
}
