/**
 * How the open workspace shows dates, times and numbers. A workspace chooses these on the Settings page (Regional). Every
 * value starts as 'auto', which keeps what the browser's language would show, so a workspace that never chose anything
 * looks exactly as before.
 *
 * The formatters elsewhere (money.ts, dashboard format.ts) read from here at the moment they format, so changing a setting
 * shows everywhere without each page knowing about it.
 */
export type DateFormat = 'auto' | 'dmy' | 'mdy' | 'ymd' | 'dmon';
export type TimeFormat = 'auto' | '12h' | '24h';
export type NumberFormat = 'auto' | 'indian' | 'international';

export interface DisplaySettings {
  dateFormat: DateFormat;
  timeFormat: TimeFormat;
  numberFormat: NumberFormat;
  /** Put in front of money amounts. Empty shows no symbol. */
  currencySymbol: string;
  /** An IANA name such as Asia/Kolkata, or empty for the browser's own time zone. */
  timeZone: string;
}

export const DEFAULT_DISPLAY: DisplaySettings = { dateFormat: 'auto', timeFormat: 'auto', numberFormat: 'auto', currencySymbol: '', timeZone: '' };

export const DATE_FORMATS: { value: Exclude<DateFormat, 'auto'>; label: string; example: string }[] = [
  { value: 'dmy', label: 'Day / month / year', example: '30/12/2026' },
  { value: 'mdy', label: 'Month / day / year', example: '12/30/2026' },
  { value: 'ymd', label: 'Year-month-day', example: '2026-12-30' },
  { value: 'dmon', label: 'Day month name year', example: '30 Dec 2026' }
];
export const TIME_FORMATS: { value: Exclude<TimeFormat, 'auto'>; label: string; example: string }[] = [
  { value: '12h', label: '12-hour clock', example: '6:05 pm' },
  { value: '24h', label: '24-hour clock', example: '18:05' }
];
export const NUMBER_FORMATS: { value: Exclude<NumberFormat, 'auto'>; label: string; example: string }[] = [
  { value: 'indian', label: 'Indian grouping (lakh, crore)', example: '12,34,567.00' },
  { value: 'international', label: 'International grouping', example: '1,234,567.00' }
];

let settings: DisplaySettings = { ...DEFAULT_DISPLAY };
const cache = new Map<string, unknown>();

/** Replaces the settings, for example when a workspace opens or its Regional settings are saved. */
export function configureDisplay(next: Partial<DisplaySettings>): void {
  settings = { ...DEFAULT_DISPLAY, ...next };
  cache.clear();
}

export function currentDisplay(): DisplaySettings {
  return settings;
}

function memo<T>(key: string, build: () => T): T {
  if (!cache.has(key)) {
    cache.set(key, build());
  }
  return cache.get(key) as T;
}

/** The language tag that gives the grouping the workspace chose, or undefined to follow the browser. */
export function numberLocale(): string | undefined {
  return settings.numberFormat === 'indian' ? 'en-IN' : settings.numberFormat === 'international' ? 'en-US' : undefined;
}

export function numberFormatter(options: Intl.NumberFormatOptions, name: string): Intl.NumberFormat {
  return memo(`n:${name}`, () => new Intl.NumberFormat(numberLocale(), options));
}

/** Text in front of every money amount. */
export function currencyPrefix(): string {
  return settings.currencySymbol.trim();
}

/** A time zone Intl accepts, or undefined. A bad name must never break every page that shows a date. */
function zone(): string | undefined {
  return memo('zone', () => {
    if (!settings.timeZone) {
      return undefined;
    }
    try {
      new Intl.DateTimeFormat(undefined, { timeZone: settings.timeZone });
      return settings.timeZone;
    } catch {
      return undefined;
    }
  });
}

function dateTimeFormatter(locale: string | undefined, options: Intl.DateTimeFormatOptions, name: string): Intl.DateTimeFormat {
  return memo(`d:${name}`, () => new Intl.DateTimeFormat(locale, { ...options, timeZone: zone() }));
}

/** Day, month and year of a moment, in the chosen date format and the workspace's time zone. */
export function formatDate(value: string | Date): string {
  const date = typeof value === 'string' ? new Date(value) : value;
  if (settings.dateFormat === 'auto') {
    return dateTimeFormatter(undefined, { day: 'numeric', month: 'short', year: 'numeric' }, 'date-auto').format(date);
  }
  const parts = dateTimeFormatter('en-US', { day: '2-digit', month: '2-digit', year: 'numeric' }, 'date-parts').formatToParts(date);
  const pick = (type: string) => parts.find(part => part.type === type)?.value ?? '';
  const [day, month, year] = [pick('day'), pick('month'), pick('year')];
  switch (settings.dateFormat) {
    case 'dmy':
      return `${day}/${month}/${year}`;
    case 'mdy':
      return `${month}/${day}/${year}`;
    case 'ymd':
      return `${year}-${month}-${day}`;
    default: {
      const name = dateTimeFormatter('en-US', { month: 'short' }, 'month-name').format(date);
      return `${Number(day)} ${name} ${year}`;
    }
  }
}

/** Day and month only, for a place where the year is clear: "30 Dec", or "Dec 30" when the workspace writes month first. */
export function formatShortDate(value: string | Date): string {
  const date = typeof value === 'string' ? new Date(value) : value;
  if (settings.dateFormat === 'auto') {
    return dateTimeFormatter(undefined, { day: 'numeric', month: 'short' }, 'short-auto').format(date);
  }
  const text = dateTimeFormatter('en-US', { day: 'numeric', month: 'short' }, 'short-us').format(date);
  if (settings.dateFormat === 'mdy') {
    return text;
  }
  const [name, day] = text.split(' ');
  return `${day} ${name}`;
}

/** "Wed 30 Dec": the weekday in front of the short date, for the greeting on the dashboard. */
export function formatWeekdayDate(value: string | Date): string {
  const date = typeof value === 'string' ? new Date(value) : value;
  if (settings.dateFormat === 'auto') {
    return dateTimeFormatter(undefined, { weekday: 'short', day: 'numeric', month: 'short' }, 'weekday-auto').format(date);
  }
  return `${dateTimeFormatter('en-US', { weekday: 'short' }, 'weekday').format(date)} ${formatShortDate(date)}`;
}

/** Time of day in the chosen clock and the workspace's time zone. */
export function formatTime(value: string | Date): string {
  const date = typeof value === 'string' ? new Date(value) : value;
  switch (settings.timeFormat) {
    case '12h':
      return dateTimeFormatter('en-US', { hour: 'numeric', minute: '2-digit', hour12: true }, 'time-12').format(date).toLowerCase();
    case '24h':
      return dateTimeFormatter('en-GB', { hour: '2-digit', minute: '2-digit', hourCycle: 'h23' }, 'time-24').format(date);
    default:
      return dateTimeFormatter(undefined, { hour: 'numeric', minute: '2-digit' }, 'time-auto').format(date);
  }
}

/** Date and time together, for a bill, a payment or a quotation. */
export function formatDateTime(value: string | Date): string {
  const date = typeof value === 'string' ? new Date(value) : value;
  if (settings.dateFormat === 'auto' && settings.timeFormat === 'auto') {
    return dateTimeFormatter(undefined, { day: 'numeric', month: 'short', year: 'numeric', hour: 'numeric', minute: '2-digit' }, 'stamp-auto').format(date);
  }
  return `${formatDate(date)}, ${formatTime(date)}`;
}

/** The date and time of the same moment, for the preview under the Regional settings. */
export function previewDisplay(candidate: Partial<DisplaySettings>, moment = new Date()): { dateTime: string; amount: string } {
  const saved = settings;
  const savedCache = new Map(cache);
  try {
    configureDisplay(candidate);
    const amount = numberFormatter({ minimumFractionDigits: 2, maximumFractionDigits: 2 }, 'preview').format(1234567.5);
    return { dateTime: formatDateTime(moment), amount: `${currencyPrefix()}${amount}` };
  } finally {
    settings = saved;
    cache.clear();
    savedCache.forEach((value, key) => cache.set(key, value));
  }
}
