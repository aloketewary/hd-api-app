import { BillFormat } from './bill-formats';
/**
 * Prints the sheet on the page (a bill or a quotation) and nothing else. The page gets body classes that the print
 * styles in styles.scss read, and an @page rule sets the paper. Both are removed when printing ends.
 */
export function printSheet(kind: 'a4' | 'receipt'): void {
  runPrint(kind === 'receipt' ? '@page { size: 80mm auto; margin: 3mm; }' : '@page { size: A4; margin: 12mm; }', ['print-bill', `print-${kind}`]);
}
/** Prints the sheet on the page on the paper of a bill format. */
export function printFormat(format: BillFormat): void {
  runPrint(`@page { size: ${format.pageSize}; margin: ${format.pageMargin}; }`, ['print-bill', 'print-format', `print-layout-${format.layout}`]);
}
function runPrint(pageRule: string, classes: string[]): void {
  const style = document.createElement('style');
  style.textContent = pageRule;
  document.head.appendChild(style);
  document.body.classList.add(...classes);
  const done = () => {
    document.body.classList.remove(...classes);
    style.remove();
    window.removeEventListener('afterprint', done);
  };
  window.addEventListener('afterprint', done);
  window.print();
}
