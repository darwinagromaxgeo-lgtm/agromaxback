const pad = (value: number, size = 2) => String(value).padStart(size, '0');

/** Same instant expressed with Lima wall-clock components in the server's local time. */
export function toPeruLocal(date: Date): Date {
  return new Date(date.toLocaleString('en-US', { timeZone: 'America/Lima' }));
}

/** The controller builds dates from 'YYYY-MM-DD' (UTC midnight): keep the calendar day, not the instant. */
const calendarDay = (date: Date) => new Date(date.getUTCFullYear(), date.getUTCMonth(), date.getUTCDate());

/** Real instant for a Lima wall-clock date (Peru has no daylight saving time). */
const limaInstant = (date: Date) => new Date(
  `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())}T${pad(date.getHours())}:${pad(date.getMinutes())}:${pad(date.getSeconds())}.${pad(date.getMilliseconds(), 3)}-05:00`,
);

/**
 * Chart range in Lima days. `start`/`end` use Lima wall-clock components (for day keys) and
 * `query` holds the real instants from 00:00 of the first day to 23:59:59.999 of the last one.
 */
export function dashboardRange(startDate?: Date, endDate?: Date, defaultDays = 30) {
  const today = toPeruLocal(new Date());
  const start = startDate ? calendarDay(startDate) : new Date(today.getFullYear(), today.getMonth(), today.getDate() - (defaultDays - 1));
  const lastDay = endDate ? calendarDay(endDate) : today;
  const end = new Date(lastDay.getFullYear(), lastDay.getMonth(), lastDay.getDate(), 23, 59, 59, 999);
  return { start, end, query: { startDate: limaInstant(start), endDate: limaInstant(end) } };
}
