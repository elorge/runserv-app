'use strict';
// Shared in-memory fake of the Tag Along tables used by the cancellation, watcher and settlement tests.
const T0 = new Date('2026-12-28T06:00:00Z');
const VALUES = { tag_free_cancel_minutes: 30, tag_late_cancel_fee_percent: 100, tag_late_cancel_host_share_percent: 70, tag_host_cancel_strike_limit: 2, tag_waitlist_offer_minutes: 15, tag_terms_required: false };
const settings = { getEffectiveSettings: async () => ({ values: { ...VALUES, ...(settings.over || {}) }, currency: 'NGN' }) };
const host = { id: 'host1' };

const match = (row, where = {}) => Object.entries(where).every(([k, v]) => {
  if (['OR', 'NOT', 'trip', 'bookings'].includes(k) || v === undefined) return true;
  const x = row[k];
  if (v && typeof v === 'object' && !(v instanceof Date)) {
    if ('in' in v) return v.in.includes(x); if ('gt' in v) return x > v.gt; if ('gte' in v) return x >= v.gte; if ('lt' in v) return x < v.lt; return true;
  }
  return v === null ? (x === null || x === undefined) : x === v;
});

const mk = ({ seats = 2 } = {}) => {
  const route = { countryCode: 'NG' };
  const hostRow = { id: 'h1', userId: 'host1', status: 'APPROVED', strikes: 0 };
  const db = { trips: [{ id: 't1', hostId: 'h1', host: hostRow, route, departAt: T0, status: 'FULL', seats, seatsTaken: seats }], bookings: [], events: [], waitlist: [], ledger: [], walletTx: [], balances: {} };
  const mkBooking = (id, cid, extra = {}) => { const b = { id, reference: `TAG-${id}`, tripId: 't1', commuterId: cid, status: 'HELD', seatPrice: 2000, serviceFee: 240, total: 2240, hostCommission: 0, hostPayout: null, cancelFee: null, currency: 'NGN', ...extra }; db.bookings.push(b); return b; };
  const withTrip = (b) => ({ ...b, trip: db.trips.find((t) => t.id === b.tripId) });
  const upd = (rows, data) => rows.forEach((r) => { for (const [k, v] of Object.entries(data)) r[k] = (v && typeof v === 'object' && 'increment' in v) ? (r[k] || 0) + v.increment : (v && typeof v === 'object' && 'decrement' in v) ? r[k] - v.decrement : v; });
  const prisma = { db, mkBooking,
    tagTrip: {
      findUnique: async ({ where }) => db.trips.find((t) => t.id === where.id) || null,
      findMany: async () => db.trips.filter((t) => t.status === 'CANCELLED' && db.bookings.some((b) => b.tripId === t.id && b.status === 'HELD')),
      updateMany: async ({ where, data }) => { const ts = db.trips.filter((t) => match(t, { id: where.id, status: where.status, seatsTaken: where.seatsTaken })); upd(ts, data); return { count: ts.length }; },
    },
    tagHost: { update: async ({ data }) => upd([hostRow], data), updateMany: async ({ where, data }) => { const ok = hostRow.id === where.id && hostRow.status === where.status; if (ok) upd([hostRow], data); return { count: ok ? 1 : 0 }; } },
    tagBooking: {
      findUnique: async ({ where }) => { const b = db.bookings.find((x) => x.id === where.id); return b ? withTrip(b) : null; },
      findMany: async ({ where }) => db.bookings.filter((b) => match(b, where)).map(withTrip),
      count: async ({ where }) => db.bookings.filter((b) => match(b, where)).length,
      updateMany: async ({ where, data }) => { const bs = db.bookings.filter((b) => match(b, where)); upd(bs, data); return { count: bs.length }; },
    },
    tagTripEvent: { create: async ({ data }) => { db.events.push({ ...data, at: new Date() }); }, findFirst: async ({ where }) => db.events.find((e) => e.bookingId === where.bookingId && e.type === where.type) || null, count: async ({ where }) => db.events.filter((e) => e.type === where.type).length },
    tagWaitlist: {
      count: async ({ where }) => db.waitlist.filter((w) => w.tripId === where.tripId && w.notifiedAt && w.notifiedAt >= where.notifiedAt.gte).length,
      findMany: async ({ where, take }) => db.waitlist.filter((w) => w.tripId === where.tripId && (where.notifiedAt === null ? !w.notifiedAt : true)).sort((a, b) => a.createdAt - b.createdAt).slice(0, take || 99),
      updateMany: async ({ where, data }) => { const ws = db.waitlist.filter((w) => w.id === where.id && !w.notifiedAt); upd(ws, data); return { count: ws.length }; },
      deleteMany: async ({ where }) => { db.waitlist = db.waitlist.filter((w) => w.tripId !== where.tripId); },
    },
    wallet: { findUnique: async ({ where }) => { const id = `w_${where.userId}`; if (!(id in db.balances)) db.balances[id] = 0; return { id, currency: 'NGN' }; }, updateMany: async ({ where, data }) => { db.balances[where.id] += data.balance.increment; return { count: 1 }; }, create: async ({ data }) => ({ id: `w_${data.userId}`, currency: 'NGN' }) },
    walletTransaction: { create: async ({ data }) => { db.walletTx.push(data); } },
    ledgerEntry: { createMany: async ({ data }) => { db.ledger.push(...data); } },
  };
  prisma.$transaction = async (fn) => fn(prisma);
  return prisma;
};
const sums = (ledger) => { const by = {}; ledger.forEach((l) => { by[l.account] = (by[l.account] || 0) + (l.direction === 'CREDIT' ? 1 : -1) * Number(l.amount); }); return by; };

module.exports = { T0, VALUES, settings, host, match, mk, sums };
