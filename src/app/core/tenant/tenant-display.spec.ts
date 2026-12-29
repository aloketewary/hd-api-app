import { PREF, allowsNegativeStock, displayFromPreferences, documentText, idleSignOutMinutes, letterhead, quoteValidDays } from './tenant-display';

describe('tenant-display', () => {
  it('turns saved preferences and the time zone into display settings', () => {
    expect(displayFromPreferences({ DATE_FORMAT: 'dmy', TIME_FORMAT: '24h', NUMBER_FORMAT: 'indian', CURRENCY_SYMBOL: '₹' }, 'Asia/Kolkata'))
      .toEqual({ dateFormat: 'dmy', timeFormat: '24h', numberFormat: 'indian', currencySymbol: '₹', timeZone: 'Asia/Kolkata' });
  });

  it('keeps the browser defaults for anything missing or not a known choice', () => {
    expect(displayFromPreferences({ DATE_FORMAT: 'banana', CURRENCY: 'INR' }, undefined))
      .toEqual({ dateFormat: 'auto', timeFormat: 'auto', numberFormat: 'auto', currencySymbol: '', timeZone: '' });
  });

  it('offers the saved quotation validity only when the quotation screen has that choice', () => {
    expect(quoteValidDays({ [PREF.quoteValidDays]: '15' }, [3, 7, 15, 30])).toBe(15);
    expect(quoteValidDays({ [PREF.quoteValidDays]: '9' }, [3, 7, 15, 30])).toBe(7);
    expect(quoteValidDays(undefined, [3, 7, 15, 30])).toBe(7);
  });

  it('builds the letterhead and the document text, with "Thank you." as the default footer', () => {
    expect(letterhead({ BUSINESS_ADDRESS: ' Shop 4 ', BUSINESS_PHONE: '98200', BUSINESS_EMAIL: 'a@b.test' })).toEqual({ address: 'Shop 4', contact: '98200 · a@b.test' });
    expect(letterhead(undefined)).toEqual({ address: '', contact: '' });
    expect(documentText({})).toEqual({ footer: 'Thank you.', terms: '' });
    expect(documentText({ BILL_FOOTER: 'Visit again', BILL_TERMS: 'No returns.' })).toEqual({ footer: 'Visit again', terms: 'No returns.' });
  });
});

describe('tenant-display stock and security preferences', () => {
  it('allows selling below zero only when the workspace said yes', () => {
    expect(allowsNegativeStock({ ALLOW_NEGATIVE_STOCK: 'yes' })).toBeTrue();
    expect(allowsNegativeStock({ ALLOW_NEGATIVE_STOCK: 'no' })).toBeFalse();
    expect(allowsNegativeStock({})).toBeFalse();
    expect(allowsNegativeStock(undefined)).toBeFalse();
  });

  it('reads the idle sign-out time only from the offered choices, and is off otherwise', () => {
    expect(idleSignOutMinutes({ IDLE_SIGNOUT_MINUTES: '30' })).toBe(30);
    expect(idleSignOutMinutes({ IDLE_SIGNOUT_MINUTES: '7' })).toBe(0);
    expect(idleSignOutMinutes({})).toBe(0);
    expect(idleSignOutMinutes(undefined)).toBe(0);
  });
});
