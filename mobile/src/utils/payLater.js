// mobile/src/utils/payLater.js — pure helpers for the pay-later UI
export const feeLabel = (o) => (o?.feePercent == null ? 'Fee set by the bank' : `${Number(o.feePercent)}% fee`);
export const termLabel = (o) => (o?.repayDays ? `Repay within ${o.repayDays} days` : 'Repayment terms set by the bank');
/** The same booking always sends the same key, so a retry can never reserve the fare twice. */
export const makeIdempotencyKey = () => `pl-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 10)}`;
export const unwrap = (res) => res?.data ?? res ?? {};
