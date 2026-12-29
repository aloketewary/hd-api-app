import { DATE_FORMATS, DEFAULT_DISPLAY, DisplaySettings, NUMBER_FORMATS, TIME_FORMATS } from '../format/display-format';

/** The PREFERENCE keys the Settings page writes. They are public with the rest of the tenant lookup, so no secrets. */
export const PREF = {
  dateFormat: 'DATE_FORMAT',
  timeFormat: 'TIME_FORMAT',
  numberFormat: 'NUMBER_FORMAT',
  currencySymbol: 'CURRENCY_SYMBOL',
  businessPhone: 'BUSINESS_PHONE',
  businessEmail: 'BUSINESS_EMAIL',
  businessAddress: 'BUSINESS_ADDRESS',
  billFooter: 'BILL_FOOTER',
  billTerms: 'BILL_TERMS',
  quoteValidDays: 'QUOTE_VALID_DAYS',
  allowNegativeStock: 'ALLOW_NEGATIVE_STOCK',
  defaultReorderLevel: 'DEFAULT_REORDER_LEVEL',
  idleSignOutMinutes: 'IDLE_SIGNOUT_MINUTES'
} as const;

export const DEFAULT_QUOTE_VALID_DAYS = 7;

/** How a workspace's saved preferences and time zone turn into display settings. A value that is not one of the known choices is ignored. */
export function displayFromPreferences(preferences: Record<string, string>, timezone: string | undefined): DisplaySettings {
  const pick = <T extends string>(key: string, choices: { value: T }[], fallback: T): T =>
    choices.find(choice => choice.value === preferences[key])?.value ?? fallback;
  return {
    dateFormat: pick(PREF.dateFormat, DATE_FORMATS, DEFAULT_DISPLAY.dateFormat as never),
    timeFormat: pick(PREF.timeFormat, TIME_FORMATS, DEFAULT_DISPLAY.timeFormat as never),
    numberFormat: pick(PREF.numberFormat, NUMBER_FORMATS, DEFAULT_DISPLAY.numberFormat as never),
    currencySymbol: (preferences[PREF.currencySymbol] ?? '').slice(0, 5),
    timeZone: timezone ?? ''
  };
}

/** Days a new quotation stays valid, from the preference, when it is one of the choices the quotation screen offers. */
export function quoteValidDays(preferences: Record<string, string> | undefined, offered: readonly number[]): number {
  const days = Number(preferences?.[PREF.quoteValidDays]);
  return offered.includes(days) ? days : DEFAULT_QUOTE_VALID_DAYS;
}

/** What a printed bill, quotation or credit note says about the business under its name. */
export function letterhead(preferences: Record<string, string> | undefined): { address: string; contact: string } {
  const pick = (key: string) => (preferences?.[key] ?? '').trim();
  return { address: pick(PREF.businessAddress), contact: [pick(PREF.businessPhone), pick(PREF.businessEmail)].filter(Boolean).join(' · ') };
}

/** The line at the foot of a bill, and the terms printed under the totals. */
export function documentText(preferences: Record<string, string> | undefined): { footer: string; terms: string } {
  return { footer: (preferences?.[PREF.billFooter] ?? '').trim() || 'Thank you.', terms: (preferences?.[PREF.billTerms] ?? '').trim() };
}

/** True when the workspace lets a bill take an item below zero stock. Anything but "yes" means no. */
export function allowsNegativeStock(preferences: Record<string, string> | undefined): boolean {
  return preferences?.[PREF.allowNegativeStock] === 'yes';
}

/** The choices for signing out an idle session, in minutes. Anything else saved is ignored. */
export const IDLE_SIGNOUT_CHOICES = [15, 30, 60, 120, 480] as const;

/** Minutes of inactivity after which a person is signed out, or 0 when the workspace has not set it. */
export function idleSignOutMinutes(preferences: Record<string, string> | undefined): number {
  const minutes = Number(preferences?.[PREF.idleSignOutMinutes]);
  return (IDLE_SIGNOUT_CHOICES as readonly number[]).includes(minutes) ? minutes : 0;
}
