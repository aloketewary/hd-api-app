import { BILL_FORMATS, DEFAULT_FORMAT_ID, formatById, resolveFormats } from './bill-formats';
import { printFormat } from './print-sheet';
describe('bill formats', () => {
  it('has a thermal, a dot matrix and a laser format, each with a unique id and its own paper', () => {
    expect(new Set(BILL_FORMATS.map(format => format.id)).size).toBe(BILL_FORMATS.length);
    expect(new Set(BILL_FORMATS.map(format => format.printer))).toEqual(new Set(['laser', 'thermal', 'dot-matrix']));
    expect(BILL_FORMATS.every(format => /^[a-z0-9-]{1,40}$/.test(format.id))).toBeTrue();
    expect(formatById('thermal-58')?.pageSize).toBe('58mm auto');
    expect(formatById('dot-matrix-full')?.pageSize).toBe('9.5in 11in');
    expect(formatById('nope')).toBeNull();
  });
  it('turns stored ids into formats and keeps the stored default when it is offered', () => {
    const resolved = resolveFormats(['thermal-80', 'a4-classic'], 'thermal-80');
    expect(resolved.formats.map(format => format.id)).toEqual(['thermal-80', 'a4-classic']);
    expect(resolved.defaultFormat.id).toBe('thermal-80');
  });
  it('drops ids it does not know, and takes the first offered format when the default is not offered', () => {
    const resolved = resolveFormats(['future-format', 'thermal-58', 'thermal-58'], 'a4-classic');
    expect(resolved.formats.map(format => format.id)).toEqual(['thermal-58']);
    expect(resolved.defaultFormat.id).toBe('thermal-58');
  });
  it('falls back to the A4 invoice when nothing usable is stored', () => {
    expect(resolveFormats([], null).defaultFormat.id).toBe(DEFAULT_FORMAT_ID);
    expect(resolveFormats(['future-format'], 'future-format').formats.map(format => format.id)).toEqual([DEFAULT_FORMAT_ID]);
    expect(resolveFormats(undefined, undefined).formats.length).toBe(1);
  });
  it('sets the paper of the format while printing, and removes it afterwards', () => {
    const printSpy = spyOn(window, 'print');
    printFormat(formatById('dot-matrix-half')!);
    expect(printSpy).toHaveBeenCalled();
    expect(document.body.classList).toContain('print-layout-text');
    expect(Array.from(document.head.querySelectorAll('style')).some(style => style.textContent?.includes('size: 9.5in 5.5in'))).toBeTrue();
    window.dispatchEvent(new Event('afterprint'));
    expect(document.body.classList).not.toContain('print-bill');
    expect(Array.from(document.head.querySelectorAll('style')).some(style => style.textContent?.includes('9.5in 5.5in'))).toBeFalse();
  });
});
