import { databaseErrorMessage } from './database-error';

describe('databaseErrorMessage', () => {
  it('explains a numeric overflow', () => {
    expect(databaseErrorMessage({ code: '22003', message: 'numeric field overflow' })).toContain('A number is too large.');
  });
  it('explains a known check constraint by its name', () => {
    const error = { code: '23514', message: 'new row for relation "product_variants" violates check constraint "product_variants_sale_within_selling"' };
    expect(databaseErrorMessage(error)).toBe('The sale price cannot be above the selling price.');
    const phone = { code: '23514', message: 'new row for relation "parties" violates check constraint "parties_phone_format"' };
    expect(databaseErrorMessage(phone)).toBe('Enter a 10-digit phone number. A +91 in front is fine.');
  });
  it('leaves unknown constraints and other errors alone', () => {
    expect(databaseErrorMessage({ code: '23514', message: 'violates check constraint "something_else"' })).toBeNull();
    expect(databaseErrorMessage({ code: '23505', message: 'duplicate key' })).toBeNull();
    expect(databaseErrorMessage(null)).toBeNull();
  });
});
