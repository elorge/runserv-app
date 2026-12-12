// mobile/src/utils/billFlow.js
//
// The small rules behind the Pay screen, kept pure so they are unit-tested: which label a number gets, whether "Pay" is allowed,
// the idempotency key that makes a double tap safe, and the polling rhythm while an order settles.

/** Text key for what the customer types in ("Phone number", "Meter number", ...). */
export function customerLabelKey(category, item) {
  const l = String(item?.labelName || '').toLowerCase();
  if (category === 'AIRTIME' || category === 'DATA' || /phone|mobile|msisdn/.test(l)) return 'billPay.phoneLabel';
  if (category === 'ELECTRICITY' || /meter/.test(l)) return 'billPay.meterLabel';
  if (category === 'CABLE_TV' || /card|iuc|decoder/.test(l)) return 'billPay.smartcardLabel';
  return 'billPay.accountLabel';
}

export const cleanCustomer = (v) => String(v ?? '').replace(/\s+/g, '');
export const customerOk = (v) => /^[A-Za-z0-9+-]{4,30}$/.test(cleanCustomer(v));
export const isPhoneCategory = (category) => category === 'AIRTIME' || category === 'DATA';

/** What will be charged: a fixed-price option is always its own price, otherwise what was typed. */
export function chargeFor(item, typed) {
  if (!item) return 0;
  if (item.fixedAmount && Number(item.amount) > 0) return Number(item.amount);
  const n = Number(String(typed ?? '').replace(/,/g, ''));
  return Number.isFinite(n) && n > 0 ? n : 0;
}

/**
 * The service fee for an amount under the rule the backend published in the catalog ({ flat, pct, min, max }).
 * Mirrors backend/src/services/bills/billFees.js exactly (the server decides; this only SHOWS it before paying, and the
 * payment is refused if the two ever disagree).
 */
export function billFee(rule, amount) {
  const a = Number(amount);
  if (!rule || !Number.isFinite(a) || a <= 0) return 0;
  let fee = (Number(rule.flat) || 0) + (a * (Number(rule.pct) || 0)) / 100;
  if (Number(rule.pct) > 0) {
    if (Number(rule.min) > 0) fee = Math.max(fee, Number(rule.min));
    if (Number(rule.max) > 0) fee = Math.min(fee, Number(rule.max));
  }
  return Math.round(fee * 100) / 100;
}

/**
 * Why Pay is (not) allowed. Returns { ok, reason } with reason one of:
 * 'item' | 'customer' | 'amount' | 'range' | 'verify' | 'funds' | null
 */
export function payState({ item, customer, typed, balance, limits, needsVerify, verified, feeRule }) {
  if (!item) return { ok: false, reason: 'item' };
  if (!customerOk(customer)) return { ok: false, reason: 'customer' };
  const amount = chargeFor(item, typed);
  if (!(amount > 0)) return { ok: false, reason: 'amount' };
  if (!item.fixedAmount && limits && (amount < limits.min || amount > limits.max)) return { ok: false, reason: 'range' };
  if (needsVerify && !verified) return { ok: false, reason: 'verify' };
  const fee = billFee(feeRule, amount);
  const total = Math.round((amount + fee) * 100) / 100;
  if (balance != null && Number(balance) < total) return { ok: false, reason: 'funds', amount, fee, total };
  return { ok: true, reason: null, amount, fee, total };
}

/** A fresh Idempotency-Key. The screen keeps ONE per unchanged request, so a retry or double tap is the same payment. */
export const newIdemKey = () => `bp-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 10)}`;
export const requestSig = ({ category, itemId, customer, amount }) => [category, itemId, cleanCustomer(customer), amount].join('|');

export const isTerminal = (status) => status === 'COMPLETED' || status === 'FAILED';

/** Poll quickly at first, then ease off; stop after ~2 minutes (the order keeps settling on the server regardless). */
export const POLL_STEPS_MS = [1500, 2000, 3000, 3000, 5000, 5000, 5000, 5000, 10000, 10000, 10000, 10000, 10000];
export const nextPollDelay = (attempt) => (attempt < POLL_STEPS_MS.length ? POLL_STEPS_MS[attempt] : null);

// ── provider list: popular first, searchable ─────────────────────────────────
// Flutterwave can return dozens of providers per category. Customers almost always want one of the well-known ones, so those
// lead the list (in this order) and everything else follows alphabetically; typing narrows the list by name.
const POPULAR = ['mtn', 'airtel', 'glo', '9mobile', 'etisalat', 'ikeja', 'eko', 'abuja', 'ibadan', 'enugu', 'kano', 'port harcourt', 'kaduna', 'jos', 'dstv', 'gotv', 'startimes', 'showmax'];
const norm = (v) => String(v ?? '').toLowerCase().replace(/[^a-z0-9 ]+/g, ' ').replace(/\s+/g, ' ').trim();
const popularRank = (name) => { const n = norm(name); const i = POPULAR.findIndex((p) => n.includes(p)); return i === -1 ? POPULAR.length : i; };

/** `list` of { id, name }, sorted popular-first then A-Z, filtered by `query` (case/punctuation-insensitive). Never mutates. */
export function arrangeBillers(list, query = '') {
  const q = norm(query);
  return [...(list || [])]
    .filter((b) => !q || norm(b.name).includes(q))
    .sort((a, b) => (popularRank(a.name) - popularRank(b.name)) || norm(a.name).localeCompare(norm(b.name)));
}
export const SEARCH_FROM = 8; // show the search box once there are more providers than this
