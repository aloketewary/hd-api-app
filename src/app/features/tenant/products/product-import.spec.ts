import { MAX_IMPORT_ROWS, parseImportSheet, TEMPLATE_EXAMPLES, TEMPLATE_HEADERS } from './product-import';

describe('parseImportSheet', () => {
  const header = ['Product', 'Local name', 'Code', 'Variant', 'Unit', 'Stock', 'Buy price', 'Wholesale price', 'Selling price', 'On sale', 'Sale price', 'Tax %'];

  it('reads the downloadable template without problems', () => {
    const result = parseImportSheet([TEMPLATE_HEADERS, ...TEMPLATE_EXAMPLES]);
    expect(result.problems).toEqual([]);
    expect(result.rows.length).toBe(2);
    expect(result.rows[1]).toEqual({
      row: 3, product: 'Hex bolt', localName: '', code: 'HB-8-60', variant: 'M8 x 60 mm', unit: 'pc', stock: 80,
      buyPrice: 3, wholesalePrice: 3.5, sellingPrice: 5, onSale: true, salePrice: 4.5, taxRate: 18
    });
  });

  it('matches column titles ignoring case, spaces and punctuation, in any order', () => {
    const result = parseImportSheet([
      ['unit', 'SELLING_PRICE', 'product name', 'Qty'],
      ['kg', '12.5', 'Cement', '40']
    ]);
    expect(result.problems).toEqual([]);
    expect(result.rows[0]).toEqual(jasmine.objectContaining({ product: 'Cement', unit: 'kg', sellingPrice: 12.5, stock: 40, code: '', onSale: false }));
  });

  it('accepts numbers typed with thousands separators and treats blank numbers as zero', () => {
    const result = parseImportSheet([header, ['Pipe', '', '', '', 'm', '1,200', '', '', '85.50', '', '']]);
    expect(result.problems).toEqual([]);
    expect(result.rows[0].stock).toBe(1200);
    expect(result.rows[0].buyPrice).toBe(0);
    expect(result.rows[0].sellingPrice).toBe(85.5);
  });

  it('needs a Product and a Unit column', () => {
    const result = parseImportSheet([['Name'], ['x']]);
    expect(result.rows).toEqual([]);
    expect(result.problems).toEqual(['The first row needs a "Unit" column.']);
    expect(parseImportSheet([['Stock'], [1]]).problems.length).toBe(2);
  });

  it('skips blank rows and numbers rows as the sheet does', () => {
    const result = parseImportSheet([header, ['', '', '', '', '', '', '', '', '', '', ''], ['Nail', '', '', '', 'kg', 1, 1, 1, 1, '', '']]);
    expect(result.rows.map(row => row.row)).toEqual([3]);
  });

  it('reports every problem with its row, and returns no rows when there is one', () => {
    const result = parseImportSheet([
      header,
      ['', '', '', '', 'pc', 'many', '', '', '', '', ''],
      ['Nail', '', '', '', '', -1, '', '', '', 'yes', 0]
    ]);
    expect(result.rows).toEqual([]);
    expect(result.problems).toEqual([
      'Row 2: the product name is empty.',
      'Row 2: "Stock" must be a number.',
      'Row 3: the unit is empty.',
      'Row 3: "Stock" cannot be negative.',
      'Row 3: a row on sale needs a "Sale price" above zero.'
    ]);
  });

  it('stops listing problems after ten', () => {
    const many = Array.from({ length: 15 }, () => ['', '', '', '', 'pc', '', '', '', '', '', '']);
    const result = parseImportSheet([header, ...many]);
    expect(result.problems.length).toBe(11);
    expect(result.problems[10]).toBe('More problems were found. Fix these first.');
  });

  it('refuses an empty file, a header-only file, and too many rows', () => {
    expect(parseImportSheet([]).problems).toEqual(['The file is empty.']);
    expect(parseImportSheet([header]).problems).toEqual(['The file has no rows below the header.']);
    const big = Array.from({ length: MAX_IMPORT_ROWS + 1 }, (_, i) => [`P${i}`, '', '', '', 'pc', 1, 1, 1, 1, '', '']);
    expect(parseImportSheet([header, ...big]).problems[0]).toContain('Import at most 2000 rows');
  });
  it('reads the tax column in percent, with or without a % sign, and a blank as zero', () => {
    const result = parseImportSheet([
      ['Product', 'Unit', 'GST %'],
      ['Bolt', 'pc', 18],
      ['Nut', 'pc', '12.5%'],
      ['Washer', 'pc', '']
    ]);
    expect(result.problems).toEqual([]);
    expect(result.rows.map(row => row.taxRate)).toEqual([18, 12.5, 0]);
  });
  it('refuses a number that is too large or has too many decimals', () => {
    const result = parseImportSheet([['Product', 'Unit', 'Stock', 'Buy price'], ['Bolt', 'pc', 1e12, 1.005]]);
    expect(result.rows).toEqual([]);
    expect(result.problems[0]).toContain('Row 2: "Stock". Too large.');
    expect(result.problems[1]).toBe('Row 2: "Buy price". Use at most 2 decimal places.');
  });
  it('refuses a sale price above the selling price, but allows it while not on sale', () => {
    const bad = parseImportSheet([['Product', 'Unit', 'Selling price', 'On sale', 'Sale price'], ['Bolt', 'pc', 4, 'yes', 5]]);
    expect(bad.problems).toEqual(['Row 2: the "Sale price" cannot be above the "Selling price".']);
    const ok = parseImportSheet([['Product', 'Unit', 'Selling price', 'On sale', 'Sale price'], ['Bolt', 'pc', 4, 'no', 5]]);
    expect(ok.problems).toEqual([]);
  });
  it('refuses a name or code longer than the form allows', () => {
    const result = parseImportSheet([['Product', 'Unit', 'Code'], ['x'.repeat(201), 'pc', 'c'.repeat(61)]]);
    expect(result.problems).toEqual([
      'Row 2: "Product" is longer than 200 characters.',
      'Row 2: "Code" is longer than 60 characters.'
    ]);
  });
  it('refuses a tax above 100 or below 0', () => {
    const result = parseImportSheet([['Product', 'Unit', 'Tax'], ['Bolt', 'pc', 101], ['Nut', 'pc', -1]]);
    expect(result.rows).toEqual([]);
    expect(result.problems).toEqual(['Row 2: "Tax %" is between 0 and 100.', 'Row 3: "Tax %" cannot be negative.']);
  });
});
