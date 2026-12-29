import { DEFAULT_DISPLAY, configureDisplay, currencyPrefix, formatDate, formatDateTime, formatShortDate, formatTime, formatWeekdayDate, numberFormatter, previewDisplay } from './display-format';

describe('display-format', () => {
  // 18:05 in Kolkata, 12:35 in UTC, on 30 December 2026.
  const moment = '2026-12-30T12:35:00Z';
  const kolkata = { timeZone: 'Asia/Kolkata' };

  afterEach(() => configureDisplay(DEFAULT_DISPLAY));

  it('writes the date the way the workspace chose, in its time zone', () => {
    configureDisplay({ ...kolkata, dateFormat: 'dmy' });
    expect(formatDate(moment)).toBe('30/12/2026');
    configureDisplay({ ...kolkata, dateFormat: 'mdy' });
    expect(formatDate(moment)).toBe('12/30/2026');
    configureDisplay({ ...kolkata, dateFormat: 'ymd' });
    expect(formatDate(moment)).toBe('2026-12-30');
    configureDisplay({ ...kolkata, dateFormat: 'dmon' });
    expect(formatDate(moment)).toBe('30 Dec 2026');
  });

  it('puts a moment after midnight in the workspace time zone on the next day', () => {
    configureDisplay({ dateFormat: 'dmy', timeZone: 'Asia/Kolkata' });
    expect(formatDate('2026-12-30T20:00:00Z')).toBe('31/12/2026');
    configureDisplay({ dateFormat: 'dmy', timeZone: 'UTC' });
    expect(formatDate('2026-12-30T20:00:00Z')).toBe('30/12/2026');
  });

  it('writes the time on a 12-hour or 24-hour clock', () => {
    configureDisplay({ ...kolkata, timeFormat: '12h' });
    expect(formatTime(moment).replace(/\s/g, ' ')).toBe('6:05 pm');
    configureDisplay({ ...kolkata, timeFormat: '24h' });
    expect(formatTime(moment)).toBe('18:05');
  });

  it('joins date and time, and writes the short date month first only when the workspace does', () => {
    configureDisplay({ ...kolkata, dateFormat: 'dmy', timeFormat: '24h' });
    expect(formatDateTime(moment)).toBe('30/12/2026, 18:05');
    expect(formatShortDate(moment)).toBe('30 Dec');
    configureDisplay({ ...kolkata, dateFormat: 'mdy' });
    expect(formatShortDate(moment)).toBe('Dec 30');
    expect(formatWeekdayDate(moment)).toBe('Wed Dec 30');
  });

  it('follows the browser while nothing is chosen', () => {
    configureDisplay({ timeZone: 'Asia/Kolkata' });
    const auto = new Intl.DateTimeFormat(undefined, { day: 'numeric', month: 'short', year: 'numeric', hour: 'numeric', minute: '2-digit', timeZone: 'Asia/Kolkata' });
    expect(formatDateTime(moment)).toBe(auto.format(new Date(moment)));
  });

  it('groups numbers the Indian way or the international way', () => {
    const two = { minimumFractionDigits: 2, maximumFractionDigits: 2 };
    configureDisplay({ numberFormat: 'indian' });
    expect(numberFormatter(two, 'x').format(1234567.5)).toBe('12,34,567.50');
    configureDisplay({ numberFormat: 'international' });
    expect(numberFormatter(two, 'x').format(1234567.5)).toBe('1,234,567.50');
  });

  it('puts the currency symbol in front, trimmed', () => {
    expect(currencyPrefix()).toBe('');
    configureDisplay({ currencySymbol: ' ₹ ' });
    expect(currencyPrefix()).toBe('₹');
  });

  it('ignores a time zone the browser does not know instead of failing', () => {
    configureDisplay({ timeZone: 'Mars/Olympus', dateFormat: 'ymd' });
    expect(() => formatDate(moment)).not.toThrow();
  });

  it('previews a choice without changing what is in use', () => {
    configureDisplay({ dateFormat: 'dmy', timeZone: 'Asia/Kolkata' });
    const preview = previewDisplay({ dateFormat: 'ymd', timeFormat: '24h', numberFormat: 'indian', currencySymbol: '₹', timeZone: 'Asia/Kolkata' }, new Date(moment));
    expect(preview).toEqual({ dateTime: '2026-12-30, 18:05', amount: '₹12,34,567.50' });
    expect(formatDate(moment)).toBe('30/12/2026');
  });
});
