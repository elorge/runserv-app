// mobile/src/utils/earningsInsights.js
//
// Pure maths behind the Driver and Courier earnings screens (no React, no network), so every figure is unit-tested.
//   normalizeTrips  – the server's rides / deliveries as one shape: { id, at, gross, fee, net, fleet, from, to, note, method }
//   previousRange   – the matching window just before the selected period (for "vs last week")
//   delta           – percentage change between two totals, with a direction the UI can colour
//   dailySeries     – the last seven days of take-home pay, in the shape the SpendWeek strip draws
//   splitOf         – gross / platform fee / take-home as shares of the fare (the split bar)
//   groupTripsByDay – trips newest first, grouped under Today / Yesterday / date headings
// Money the driver did NOT receive (trips done on a fleet vehicle are paid to the fleet) never counts towards take-home.

export const num = (v) => { const n = Number(v); return Number.isFinite(n) ? n : 0; };

const startOfDay = (d) => { const x = new Date(d); x.setHours(0, 0, 0, 0); return x; };
const dayKey = (d) => { const x = new Date(d); return `${x.getFullYear()}-${x.getMonth() + 1}-${x.getDate()}`; };

/** kind: 'driver' (data.rides) or 'courier' (data.deliveries). */
export function normalizeTrips(data, kind = 'driver') {
  const courier = kind === 'courier';
  const list = (courier ? data?.deliveries : data?.rides) || [];
  return list.map((r, i) => {
    const fleet = !!r.paidToFleet;
    return {
      id: r.id ?? `t${i}`,
      at: courier ? (r.deliveredAt ?? r.completedAt) : (r.completedAt ?? r.deliveredAt),
      gross: num(courier ? r.grossFee : r.grossFare),
      fee: fleet ? 0 : num(r.platformFee),
      net: fleet ? 0 : num(courier ? r.partnerEarnings : r.driverEarnings),
      fleet,
      from: r.pickupAddress || '',
      to: r.dropoffAddress || '',
      note: r.packageDescription || '',
      method: r.paymentMethod || '',
    };
  });
}

/** { startDate, endDate } (ISO) of the window just before `period`, or null for "all". Mirrors the server's own windows. */
export function previousRange(period, now = new Date()) {
  if (period === 'today') {
    const start = startOfDay(now); start.setDate(start.getDate() - 1);
    const end = new Date(startOfDay(now).getTime() - 1);
    return { startDate: start.toISOString(), endDate: end.toISOString() };
  }
  if (period === 'week') {
    const end = new Date(now); end.setDate(end.getDate() - 7);
    const start = new Date(now); start.setDate(start.getDate() - 14);
    return { startDate: start.toISOString(), endDate: end.toISOString() };
  }
  if (period === 'month') {
    const end = new Date(now); end.setMonth(end.getMonth() - 1);
    const start = new Date(now); start.setMonth(start.getMonth() - 2);
    return { startDate: start.toISOString(), endDate: end.toISOString() };
  }
  return null;
}

/** { pct, dir: 'up'|'down'|'flat'|'new' } - 'new' when there is nothing to compare to; null when neither period earned. */
export function delta(current, previous) {
  const c = num(current); const p = num(previous);
  if (c === 0 && p === 0) return null;
  if (p <= 0) return { pct: null, dir: 'new' };
  const pct = Math.round(((c - p) / p) * 100);
  return { pct, dir: pct > 0 ? 'up' : pct < 0 ? 'down' : 'flat' };
}

/** Seven days ending today (oldest first): { date, spent (= take-home), count, isToday }; `best` is the index of the top day or -1. */
export function dailySeries(trips, now = new Date()) {
  const today = startOfDay(now);
  const days = Array.from({ length: 7 }, (_, i) => {
    const d = new Date(today); d.setDate(today.getDate() - (6 - i));
    return { date: d, spent: 0, count: 0, isToday: i === 6 };
  });
  const index = new Map(days.map((d, i) => [dayKey(d.date), i]));
  (trips || []).forEach((t) => {
    const at = new Date(t.at);
    if (Number.isNaN(at.getTime())) return;
    const i = index.get(dayKey(at));
    if (i == null) return;
    days[i].spent += num(t.net);
    days[i].count += 1;
  });
  const total = days.reduce((a, d) => a + d.spent, 0);
  const peak = days.reduce((a, d) => Math.max(a, d.spent), 0);
  const best = peak > 0 ? days.findIndex((d) => d.spent === peak) : -1;
  return { days, total, peak, best };
}

/** Shares of the fare (0..1): what the platform kept and what the earner kept. Based on own (non-fleet) trips only. */
export function splitOf(trips) {
  let gross = 0; let fee = 0; let net = 0;
  (trips || []).forEach((t) => { if (t.fleet) return; gross += num(t.gross); fee += num(t.fee); net += num(t.net); });
  const base = net + fee > 0 ? net + fee : gross;
  return {
    gross, fee, net,
    feeShare: base > 0 ? Math.min(1, fee / base) : 0,
    netShare: base > 0 ? Math.min(1, net / base) : 0,
    feePct: base > 0 ? Math.round((fee / base) * 100) : 0,
  };
}

/** Trips newest first under Today / Yesterday / date headings, each with that day's take-home. */
export function groupTripsByDay(trips, now = new Date()) {
  const today = startOfDay(now);
  const yesterday = new Date(today); yesterday.setDate(today.getDate() - 1);
  const sections = []; const byKey = new Map();
  [...(trips || [])]
    .filter((t) => !Number.isNaN(new Date(t.at).getTime()))
    .sort((a, b) => new Date(b.at) - new Date(a.at))
    .forEach((t) => {
      const d = new Date(t.at); const key = dayKey(d);
      if (!byKey.has(key)) {
        const kind = key === dayKey(today) ? 'today' : key === dayKey(yesterday) ? 'yesterday' : 'date';
        const s = { key, kind, date: startOfDay(d), items: [], net: 0 };
        byKey.set(key, s); sections.push(s);
      }
      const s = byKey.get(key); s.items.push(t); s.net += num(t.net);
    });
  return sections;
}

/** Earnings Pass code, e.g. "RS-4F2A" (same family as the wallet pass). */
export const earnerCode = (id) => `RS-${String(id || '0000').replace(/[^a-z0-9]/gi, '').slice(-4).toUpperCase().padStart(4, '0')}`;
