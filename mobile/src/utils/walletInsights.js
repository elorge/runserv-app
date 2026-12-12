// mobile/src/utils/walletInsights.js
//
// Pure maths for the wallet screen: what the last seven days looked like, what came in and went out this month,
// how to group activity by day, and which icon a transaction gets. No React, no network - unit tested.
//
// Only COMPLETED transactions count towards "spent" / "in": a pending withdrawal or a failed debit has not moved money.
// The exact month totals and the last seven days of spend come from the server (GET /wallet/summary, aggregated in the
// database), so they are right however busy the wallet is. weekSpend / monthFlow also work on a plain list of transactions:
// that is the fallback when the server is older and has no summary endpoint (then limited to the rows the app loaded).

const IN_TYPES = new Set(['CREDIT', 'REFUND']);

export const isInflow = (tx) => IN_TYPES.has(String(tx?.type || '').toUpperCase());
export const isSettled = (tx) => String(tx?.status || '').toUpperCase() === 'COMPLETED';

const startOfDay = (d) => { const x = new Date(d); x.setHours(0, 0, 0, 0); return x; };
const dayKey = (d) => { const x = new Date(d); return `${x.getFullYear()}-${x.getMonth() + 1}-${x.getDate()}`; };
const amountOf = (tx) => { const n = Number(tx?.amount); return Number.isFinite(n) ? Math.abs(n) : 0; };

/**
 * Seven day columns ending today (oldest first): { date, spent, isToday }.
 * `total` is the sum, `peak` the tallest day (for scaling the bars), `avg` the mean of the days that had any spend.
 */
export function weekSpend(txns, now = new Date()) {
  const today = startOfDay(now);
  const days = Array.from({ length: 7 }, (_, i) => {
    const d = new Date(today); d.setDate(today.getDate() - (6 - i));
    return { date: d, spent: 0, isToday: i === 6 };
  });
  const index = new Map(days.map((d, i) => [dayKey(d.date), i]));
  (txns || []).forEach((tx) => {
    if (!isSettled(tx) || isInflow(tx)) return;
    const created = new Date(tx.createdAt);
    if (Number.isNaN(created.getTime())) return;
    const i = index.get(dayKey(created));
    if (i != null) days[i].spent += amountOf(tx);
  });
  const total = days.reduce((a, d) => a + d.spent, 0);
  const peak = days.reduce((a, d) => Math.max(a, d.spent), 0);
  const active = days.filter((d) => d.spent > 0).length;
  return { days, total, peak, avg: active ? total / active : 0 };
}

/** Money in and out during the calendar month of `now`. */
export function monthFlow(txns, now = new Date()) {
  const y = now.getFullYear(); const m = now.getMonth();
  let inn = 0; let out = 0;
  (txns || []).forEach((tx) => {
    if (!isSettled(tx)) return;
    const d = new Date(tx.createdAt);
    if (Number.isNaN(d.getTime()) || d.getFullYear() !== y || d.getMonth() !== m) return;
    if (isInflow(tx)) inn += amountOf(tx); else out += amountOf(tx);
  });
  return { in: inn, out, net: inn - out };
}

/**
 * Group newest-first transactions into day sections: [{ key, kind: 'today'|'yesterday'|'date', date, items }].
 * The screen turns `kind` into words ("Today", "Yesterday") or a formatted date, so this stays language-free.
 */
export function groupByDay(txns, now = new Date()) {
  const today = startOfDay(now);
  const yesterday = new Date(today); yesterday.setDate(today.getDate() - 1);
  const sections = [];
  const byKey = new Map();
  [...(txns || [])]
    .sort((a, b) => new Date(b.createdAt) - new Date(a.createdAt))
    .forEach((tx) => {
      const d = new Date(tx.createdAt);
      if (Number.isNaN(d.getTime())) return;
      const key = dayKey(d);
      if (!byKey.has(key)) {
        const kind = key === dayKey(today) ? 'today' : key === dayKey(yesterday) ? 'yesterday' : 'date';
        const s = { key, kind, date: startOfDay(d), items: [] };
        byKey.set(key, s); sections.push(s);
      }
      byKey.get(key).items.push(tx);
    });
  return sections;
}

/** Icon + tone for a transaction. Looks at the type first, then at what the description says it was for. */
export function txMeta(tx) {
  const type = String(tx?.type || '').toUpperCase();
  const d = String(tx?.description || '').toLowerCase();
  const inflow = IN_TYPES.has(type);
  if (type === 'WITHDRAWAL' || /withdraw|payout/.test(d)) return { icon: 'arrow-redo-outline', tone: 'out' };
  if (type === 'REFUND' || /refund|revers/.test(d)) return { icon: 'refresh-outline', tone: 'in' };
  if (/airtime|recharge/.test(d)) return { icon: 'call-outline', tone: 'out' };
  if (/\bdata\b|bundle/.test(d)) return { icon: 'cellular-outline', tone: 'out' };
  if (/electric|power|token|disco/.test(d)) return { icon: 'flash-outline', tone: 'out' };
  if (/\btv\b|cable|dstv|gotv|startimes/.test(d)) return { icon: 'tv-outline', tone: 'out' };
  if (/deliver|parcel|package/.test(d)) return { icon: 'cube-outline', tone: inflow ? 'in' : 'out' };
  if (/ride|trip|fare/.test(d)) return { icon: 'car-outline', tone: inflow ? 'in' : 'out' };
  if (/transfer|sent|received/.test(d)) return { icon: 'swap-horizontal-outline', tone: inflow ? 'in' : 'out' };
  if (/top-?up|deposit|fund/.test(d) || inflow) return { icon: 'arrow-down-outline', tone: 'in' };
  return { icon: 'arrow-up-outline', tone: 'out' };
}

/** A short, stable pass code from the wallet id: RS-4F7A. Same wallet, same code, always. */
export function passCode(id) {
  const tail = String(id || '').replace(/[^a-z0-9]/gi, '').slice(-4).toUpperCase();
  return `RS-${(tail || '0000').padStart(4, '0')}`;
}

/** What to ask GET /wallet/summary for: the start of the customer's local month and of the 7-day window (local midnights). */
export function summaryRange(now = new Date()) {
  const monthStart = new Date(now.getFullYear(), now.getMonth(), 1);
  const weekStart = startOfDay(now); weekStart.setDate(weekStart.getDate() - 6);
  return { monthStart: monthStart.toISOString(), weekStart: weekStart.toISOString() };
}

/** The server's week rows ({ amount, createdAt }) as spend for weekSpend(). */
export const weekFromSummary = (rows, now = new Date()) =>
  weekSpend((rows || []).map((r) => ({ type: 'DEBIT', status: 'COMPLETED', amount: r.amount, createdAt: r.createdAt })), now);
