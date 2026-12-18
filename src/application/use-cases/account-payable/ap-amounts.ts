import { AccountPayableEntity } from '../../../domain/entities/account-payable.entity';

type APAmounts = Pick<AccountPayableEntity, 'totalAmount' | 'paidAmount' | 'pendingAmount' | 'status' | 'currency' | 'totalAmountPen'> & { payments?: unknown[] };

const round2 = (value: number) => Math.round(value * 100) / 100;

/** PEN per USD stored when the purchase was registered (only for USD debts with a PEN equivalent). */
export function apStoredRate(ap: APAmounts): number | undefined {
  return ap.currency === 'USD' && ap.totalAmount > 0 && (ap.totalAmountPen ?? 0) > 0 ? ap.totalAmountPen! / ap.totalAmount : undefined;
}

/**
 * Pending amount in the debt's own currency.
 * Payments (paidAmount) are always recorded in soles. Older USD records stored the PEN remainder in
 * pendingAmount after the first payment, so for paid USD debts the USD balance is derived from the
 * share of the PEN equivalent that is still unpaid. This keeps reads correct without migrating data.
 */
export function apPendingInCurrency(ap: APAmounts): number {
  if (ap.status === 'PAID') return 0;
  const rate = apStoredRate(ap);
  if (rate && (ap.payments?.length ?? 0) > 0) return round2(Math.max(0, ap.totalAmountPen! - ap.paidAmount) / rate);
  return ap.pendingAmount;
}

/** Mongo aggregation expression equivalent to apPendingInCurrency for PENDING/PARTIAL documents. */
export const pendingInCurrencyExpression = {
  $cond: [
    {
      $and: [
        { $eq: ['$currency', 'USD'] },
        { $gt: ['$totalAmountPen', 0] },
        { $gt: ['$totalAmount', 0] },
        { $gt: [{ $size: { $ifNull: ['$payments', []] } }, 0] },
      ],
    },
    { $round: [{ $divide: [{ $max: [0, { $subtract: ['$totalAmountPen', '$paidAmount'] }] }, { $divide: ['$totalAmountPen', '$totalAmount'] }] }, 2] },
    '$pendingAmount',
  ],
};
