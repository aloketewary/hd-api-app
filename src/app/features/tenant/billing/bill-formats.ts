/** How a bill is laid out. Each layout is drawn by BillSheetComponent. */
export type BillLayout = 'invoice' | 'receipt' | 'text';
export type PrinterKind = 'laser' | 'thermal' | 'dot-matrix';
/**
 * One way to show and print a bill: the layout, the paper it is set for and the printer it suits. The formats are fixed
 * here. A location chooses which of them its people may use (Settings > Bill formats), and the database stores only the ids.
 */
export interface BillFormat {
  id: string;
  name: string;
  printer: PrinterKind;
  /** Paper in words, for the person choosing. */
  paper: string;
  layout: BillLayout;
  /** The CSS `size` and `margin` of the printed page. A roll has an automatic length. */
  pageSize: string;
  pageMargin: string;
  /** Width of the paper in millimetres, so the preview has the shape of the paper. */
  widthMm: number;
  description: string;
}
export const PRINTER_LABEL: Record<PrinterKind, string> = {
  laser: 'Laser or inkjet printer',
  thermal: 'Thermal receipt printer',
  'dot-matrix': 'Dot matrix printer'
};
/** The id every location can fall back to. */
export const DEFAULT_FORMAT_ID = 'a4-classic';
export const BILL_FORMATS: readonly BillFormat[] = [
  {
    id: 'a4-classic', name: 'A4 invoice', printer: 'laser', paper: 'A4 sheet, 210 × 297 mm', layout: 'invoice',
    pageSize: 'A4', pageMargin: '12mm', widthMm: 210,
    description: 'Full tax invoice with letterhead, item table and totals. For laser and inkjet printers.'
  },
  {
    id: 'a5-compact', name: 'A5 invoice', printer: 'laser', paper: 'A5 sheet, 148 × 210 mm', layout: 'invoice',
    pageSize: 'A5', pageMargin: '8mm', widthMm: 148,
    description: 'The same invoice on half a sheet. Saves paper at a busy counter.'
  },
  {
    id: 'thermal-80', name: '80 mm receipt', printer: 'thermal', paper: '80 mm roll', layout: 'receipt',
    pageSize: '80mm auto', pageMargin: '3mm', widthMm: 80,
    description: 'Narrow receipt with one item per two lines. For the usual counter receipt printer.'
  },
  {
    id: 'thermal-58', name: '58 mm receipt', printer: 'thermal', paper: '58 mm roll', layout: 'receipt',
    pageSize: '58mm auto', pageMargin: '2mm', widthMm: 58,
    description: 'The receipt for small 58 mm printers. Shorter lines, smaller type.'
  },
  {
    id: 'dot-matrix-full', name: 'Dot matrix, full page', printer: 'dot-matrix', paper: '9.5 × 11 in continuous stationery', layout: 'text',
    pageSize: '9.5in 11in', pageMargin: '0.25in', widthMm: 241.3,
    description: 'Plain monospaced text with no shading or boxes, so it prints fast and clear on a dot matrix printer.'
  },
  {
    id: 'dot-matrix-half', name: 'Dot matrix, half page', printer: 'dot-matrix', paper: '9.5 × 5.5 in continuous stationery', layout: 'text',
    pageSize: '9.5in 5.5in', pageMargin: '0.2in', widthMm: 241.3,
    description: 'The same plain text on half-height stationery, for short bills.'
  }
];
export function formatById(id: string | null | undefined): BillFormat | null {
  return BILL_FORMATS.find(format => format.id === id) ?? null;
}
/** What a location offers its people: the formats they may choose from, and the one used when they have not chosen. */
export interface ResolvedFormats {
  formats: BillFormat[];
  defaultFormat: BillFormat;
}
/**
 * Turns the ids stored on a location into formats. An id this version of the app does not know is dropped. When nothing
 * usable is left, the A4 invoice is offered, so a bill can always be viewed and printed.
 */
export function resolveFormats(ids: readonly string[] | null | undefined, defaultId: string | null | undefined): ResolvedFormats {
  const formats = (ids ?? []).map(formatById).filter((format): format is BillFormat => format !== null);
  const unique = formats.filter((format, index) => formats.indexOf(format) === index);
  const offered = unique.length > 0 ? unique : [formatById(DEFAULT_FORMAT_ID) as BillFormat];
  return { formats: offered, defaultFormat: offered.find(format => format.id === defaultId) ?? offered[0] };
}
