/**
 * Prints the sheet on the page (a bill or a quotation) and nothing else. The page gets body classes that the print
 * styles in styles.scss read, and an @page rule sets the paper. Both are removed when printing ends.
 */
export function printSheet(kind: 'a4' | 'receipt'): void {
  const style = document.createElement('style');
  style.textContent = kind === 'receipt' ? '@page { size: 80mm auto; margin: 3mm; }' : '@page { size: A4; margin: 12mm; }';
  document.head.appendChild(style);
  document.body.classList.add('print-bill', `print-${kind}`);
  const done = () => {
    document.body.classList.remove('print-bill', `print-${kind}`);
    style.remove();
    window.removeEventListener('afterprint', done);
  };
  window.addEventListener('afterprint', done);
  window.print();
}
