const plain = new Intl.NumberFormat(undefined, { maximumFractionDigits: 0 });
const compact = new Intl.NumberFormat(undefined, { notation: 'compact', maximumFractionDigits: 1 });
const monthName = new Intl.DateTimeFormat(undefined, { month: 'short' });
const monthYear = new Intl.DateTimeFormat(undefined, { month: 'long', year: 'numeric' });
const timeOfDay = new Intl.DateTimeFormat(undefined, { hour: 'numeric', minute: '2-digit' });
const dayAndMonth = new Intl.DateTimeFormat(undefined, { day: 'numeric', month: 'short' });

/** A whole number with grouping, or a short form (12.3K) from 100,000. The workspace has no currency yet, so none is shown. */
export function formatAmount(value: number): string {
  return Math.abs(value) >= 100_000 ? compact.format(value) : plain.format(value);
}

/** "2027-03-01" to a local date without a timezone shift. */
export function monthDate(month: string): Date {
  const [year, number] = month.split('-').map(Number);
  return new Date(year, number - 1, 1);
}

export const shortMonth = (month: string): string => monthName.format(monthDate(month));
export const longMonth = (month: string): string => monthYear.format(monthDate(month));

/** Time of day for something that happened today, otherwise the day and month. */
export function whenText(iso: string, now = new Date()): string {
  const date = new Date(iso);
  return date.toDateString() === now.toDateString() ? timeOfDay.format(date) : dayAndMonth.format(date);
}

const twoDecimals = new Intl.NumberFormat(undefined, { minimumFractionDigits: 2, maximumFractionDigits: 2 });

/** Exact amounts with two decimals, and a short form from 100,000 so a card never overflows. */
export function formatMoneyCompact(value: number): string {
  return Math.abs(value) >= 100_000 ? compact.format(value) : twoDecimals.format(value);
}

const dayMonth = new Intl.DateTimeFormat(undefined, { day: 'numeric', month: 'short' });
const weekdayDayMonth = new Intl.DateTimeFormat(undefined, { weekday: 'short', day: 'numeric', month: 'short' });

/** "2027-03-05" to a local date, without a time zone shift. */
export function dayDate(day: string): Date {
  const [year, month, date] = day.split('-').map(Number);
  return new Date(year, month - 1, date);
}

export const shortDay = (day: string): string => dayMonth.format(dayDate(day));
export const longDay = (day: string): string => weekdayDayMonth.format(dayDate(day));
