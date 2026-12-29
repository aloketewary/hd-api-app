import { averageCost, countError, levelError, quantityLimit, receiveCostError, receiveQuantityError, statusFromParam, statusReason, statusText, unitCostFrom } from './stock-view';

describe('stock view helpers', () => {
  it('reads only the known statuses from the address, and shows everything otherwise', () => {
    expect(statusFromParam('out')).toBe('out');
    expect(statusFromParam('low')).toBe('low');
    expect(statusFromParam('all')).toBe('all');
    expect(statusFromParam('sold')).toBe('all');
    expect(statusFromParam(null)).toBe('all');
  });

  it('names each status in words, not only colour', () => {
    expect(statusText('out')).toBe('Out of stock');
    expect(statusText('low')).toBe('Low stock');
    expect(statusText('ok')).toBe('In stock');
  });

  it('explains why a row is flagged, and says nothing for a healthy row', () => {
    expect(statusReason('out', 0, 20)).toBe('Nothing here. Reorder at 20.');
    expect(statusReason('out', 0, 0)).toBe('Nothing here.');
    expect(statusReason('low', 12, 20)).toBe('12 left. Reorder at 20.');
    expect(statusReason('ok', 50, 20)).toBe('');
  });

  it('refuses a blank, non-numeric or negative count, and accepts zero', () => {
    expect(countError('')).toBe('Enter the counted quantity.');
    expect(countError(null)).toBe('Enter the counted quantity.');
    expect(countError('abc')).toBe('Enter a number.');
    expect(countError(-1)).toBe('Cannot be negative.');
    expect(countError(0)).toBeNull();
    expect(countError('2.5')).toBeNull();
  });

  it('refuses a blank or negative reorder level, and accepts zero for not tracked', () => {
    expect(levelError('')).toBe('Enter a reorder level. Use 0 if you do not track it here.');
    expect(levelError(-3)).toBe('Cannot be negative.');
    expect(levelError(0)).toBeNull();
    expect(levelError(20)).toBeNull();
  });
  it('works out the price of one unit from what the supplier billed for the lot', () => {
    expect(unitCostFrom('total', '2000', '50')).toBe(40);
    expect(unitCostFrom('total', 2500, 50)).toBe(50);
    expect(unitCostFrom('unit', '42.5', '50')).toBe(42.5);
    expect(unitCostFrom('total', '', '50')).toBeNull();
    expect(unitCostFrom('total', '2000', '')).toBeNull();
    expect(unitCostFrom('total', '2000', '0')).toBeNull();
    expect(unitCostFrom('total', '-5', '50')).toBeNull();
  });
  it('averages a new batch into the buy price like the database does', () => {
    expect(averageCost(50, 40, 50, 50)).toBe(45);
    expect(averageCost(100, 45, 100, 60)).toBe(52.5);
    expect(averageCost(0, 40, 50, 50)).toBe(50);
    expect(averageCost(-3, 40, 50, 50)).toBe(50);
    expect(averageCost(10, 10, 20, 11)).toBe(10.67);
  });
  it('checks the quantity and the optional cost when receiving', () => {
    expect(receiveQuantityError('')).toBe('Enter the quantity that arrived.');
    expect(receiveQuantityError(0)).toBe('Enter a quantity above zero.');
    expect(receiveQuantityError('abc')).toBe('Enter a number.');
    expect(receiveQuantityError('50')).toBeNull();
    expect(receiveCostError('')).toBeNull();
    expect(receiveCostError(null)).toBeNull();
    expect(receiveCostError('-1')).toBe('Cannot be negative.');
    expect(receiveCostError('2000')).toBeNull();
  });
  it('refuses a quantity above the column limit or with more than 3 decimals', () => {
    expect(quantityLimit(12.125)).toBeNull();
    expect(quantityLimit(1.2345)).toBe('Use at most 3 decimal places.');
    expect(quantityLimit(1e12)).toContain('Too large.');
    expect(countError(1e12)).toContain('Too large.');
    expect(levelError(0.0005)).toBe('Use at most 3 decimal places.');
    expect(receiveQuantityError(1.2345)).toBe('Use at most 3 decimal places.');
  });
  it('refuses a cost above the column limit or with more than 2 decimals', () => {
    expect(receiveCostError('10.555')).toBe('Use at most 2 decimal places.');
    expect(receiveCostError(1e11)).toContain('Too large.');
  });
});
