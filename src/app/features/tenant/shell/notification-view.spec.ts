import { StockRow } from '../inventory/inventory.service';
import { toNotice, toNotices } from './notification-view';
describe('notification view', () => {
  const row = (overrides: Partial<StockRow>): StockRow => ({
    variantId: 'v1', productName: 'Hex bolt', localName: null, variantName: 'M8', code: null, unitSymbol: 'pc',
    locationId: 'l1', locationName: 'Main store', locationKind: 'store', quantity: 0, reorderLevel: 10, status: 'out', ...overrides
  });
  it('words an out-of-stock row with the item and the place', () => {
    expect(toNotice(row({}))).toEqual(jasmine.objectContaining({
      tone: 'bad', status: 'out', icon: 'ban', title: 'Hex bolt M8 is out of stock', detail: 'Nothing left at Main store'
    }));
  });
  it('words a low row with what is left and the reorder level', () => {
    expect(toNotice(row({ status: 'low', quantity: 4 }))).toEqual(jasmine.objectContaining({
      tone: 'warn', status: 'low', title: 'Hex bolt M8 is running low', detail: '4 pc left at Main store. Reorder at 10.'
    }));
  });
  it('gives each variant and location its own id, and skips rows that are fine', () => {
    const notices = toNotices([row({}), row({ locationId: 'l2' }), row({ status: 'ok', quantity: 50 })]);
    expect(notices.length).toBe(2);
    expect(new Set(notices.map(notice => notice.id)).size).toBe(2);
  });
  it('leaves out an empty variant name', () => {
    expect(toNotice(row({ variantName: '' }))?.title).toBe('Hex bolt is out of stock');
  });
});
