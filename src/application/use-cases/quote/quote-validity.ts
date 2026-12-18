import { BadRequestException } from '@nestjs/common';
import { getTodayDateString } from '../../../shared/utils/date.util';

const HOUR = 60 * 60 * 1000;
const DAY = 24 * HOUR;
/** Lima has no daylight saving time: its offset is always UTC-5. */
const LIMA_END_OF_DAY = 'T23:59:59.999-05:00';
const DATE_ONLY = /^\d{4}-\d{2}-\d{2}$/;

/** A quote is valid until the end of its validity day in Lima. */
export function quoteValidUntilFromDay(day: string): Date {
  return new Date(`${day}${LIMA_END_OF_DAY}`);
}

function addDays(day: string, days: number): string {
  const date = new Date(`${day}T12:00:00Z`);
  date.setUTCDate(date.getUTCDate() + days);
  return date.toISOString().slice(0, 10);
}

/**
 * Normalizes the requested validity. A plain date means "valid through that
 * day in Lima"; past days are rejected. Without a date the quote lasts 15 days.
 */
export function resolveQuoteValidUntil(value?: string): Date {
  const today = getTodayDateString();
  if (!value) return quoteValidUntilFromDay(addDays(today, 15));
  const day = DATE_ONLY.test(value) ? value : new Date(value).toLocaleDateString('en-CA', { timeZone: 'America/Lima' });
  if (!DATE_ONLY.test(day)) throw new BadRequestException('Ingresa una fecha de validez correcta');
  if (day < today) throw new BadRequestException('La fecha de validez no puede ser anterior a hoy');
  return quoteValidUntilFromDay(day);
}

/**
 * Older quotes stored the validity day as UTC midnight. They stay valid until
 * the end of that same day in Lima (UTC midnight + 29 h).
 */
export function quoteValidityEnd(value?: Date | string | null): Date | undefined {
  if (!value) return undefined;
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return undefined;
  const legacyMidnight = date.getUTCHours() === 0 && date.getUTCMinutes() === 0 && date.getUTCSeconds() === 0 && date.getUTCMilliseconds() === 0;
  return legacyMidnight ? new Date(date.getTime() + DAY + 5 * HOUR - 1) : date;
}

export function isQuoteExpired(quote: { status: string; validUntil?: Date | string | null }, now = new Date()): boolean {
  const end = quoteValidityEnd(quote.validUntil);
  return quote.status === 'PENDING' && !!end && end.getTime() < now.getTime();
}

/** MongoDB condition equivalent to isQuoteExpired for stored PENDING quotes. */
export function expiredValidityQuery(now = new Date()) {
  return {
    $or: [
      { validUntil: { $lt: new Date(now.getTime() - DAY - 5 * HOUR + 1) } },
      {
        validUntil: { $lt: now },
        $expr: { $ne: [{ $dateToString: { format: '%H:%M:%S.%L', date: '$validUntil', timezone: 'UTC' } }, '00:00:00.000'] },
      },
    ],
  };
}
