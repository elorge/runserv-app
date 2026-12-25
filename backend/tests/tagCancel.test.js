jest.mock('../src/lib/prisma', () => ({}));
const cancel = require('../src/services/tagAlong/tagCancel.service');
const payout = require('../src/services/tagAlong/tagPayout.service');
const walletOps = require('../src/services/walletOps');

const T0 = new Date('2026-12-28T06:00:00Z');
const VALUES = { tag_free_cancel_minutes: 30, tag_late_cancel_fee_percent: 100, tag_late_cancel_host_share_percent: 70, tag_host_cancel_strike_limit: 2, tag_waitlist_offer_minutes: 15 };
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
const notify = () => jest.fn().mockResolvedValue();
const early = new Date(T0.getTime() - 3 * 3600000);   // 3 h before departure
const late = new Date(T0.getTime() - 10 * 60000);     // 10 min before departure

describe('rider cancels', () => {
  test('quote: free early, late charge near departure', async () => {
    const p = mk(); p.mkBooking('b1', 'c1');
    expect(await cancel.cancelQuote(p, { id: 'c1' }, 'b1', { settings, now: early })).toMatchObject({ free: true, fee: 0, refund: 2240 });
    expect(await cancel.cancelQuote(p, { id: 'c1' }, 'b1', { settings, now: late })).toMatchObject({ free: false, fee: 2000, hostShare: 1400, runserv: 600, refund: 240 });
  });
  test('free cancel refunds everything, frees the seat, re-opens a FULL trip', async () => {
    const p = mk(); p.mkBooking('b1', 'c1'); p.mkBooking('b2', 'c2'); const n = notify();
    const r = await cancel.cancelBooking(p, { id: 'c1' }, 'b1', { settings, walletOps, notify: n, now: early });
    expect(r).toMatchObject({ status: 'CANCELLED_FREE', refund: 2240 });
    expect(p.db.trips[0]).toMatchObject({ status: 'SCHEDULED', seatsTaken: 1 });
    const by = sums(p.db.ledger); expect(by['WALLET:w_c1']).toBe(2240); expect(by['TAG_ESCROW:t1']).toBe(-2240);
    expect(p.db.walletTx.some((t) => t.type === 'REFUND' && t.amount === 2240)).toBe(true); expect(n).toHaveBeenCalled();
  });
  test('late cancel: fee split host / Runserv, rest refunded, escrow nets out', async () => {
    const p = mk(); p.mkBooking('b1', 'c1');
    const r = await cancel.cancelBooking(p, { id: 'c1' }, 'b1', { settings, walletOps, now: late });
    expect(r).toMatchObject({ status: 'CANCELLED_LATE', fee: 2000, refund: 240 });
    const by = sums(p.db.ledger); expect(by['WALLET:w_host1']).toBe(1400); expect(by['PLATFORM:TAG_REVENUE']).toBe(600); expect(by['WALLET:w_c1']).toBe(240); expect(by['TAG_ESCROW:t1']).toBe(-2240);
    expect(p.db.bookings[0]).toMatchObject({ cancelFee: 2000, hostPayout: 1400 });
  });
  test('cannot cancel twice, someone else\'s booking, or after the trip started', async () => {
    const p = mk(); p.mkBooking('b1', 'c1');
    await expect(cancel.cancelBooking(p, { id: 'x' }, 'b1', { settings, walletOps, now: early })).rejects.toMatchObject({ code: 'TAG_NOT_FOUND' });
    await cancel.cancelBooking(p, { id: 'c1' }, 'b1', { settings, walletOps, now: early });
    await expect(cancel.cancelBooking(p, { id: 'c1' }, 'b1', { settings, walletOps, now: early })).rejects.toMatchObject({ code: 'TAG_BAD_STATE' });
    const n = p.db.ledger.length; expect(n).toBeGreaterThan(0);
    const q = mk(); q.mkBooking('b1', 'c1'); q.db.trips[0].status = 'EN_ROUTE';
    await expect(cancel.cancelBooking(q, { id: 'c1' }, 'b1', { settings, walletOps, now: early })).rejects.toMatchObject({ code: 'TAG_TRIP_STARTED' });
  });
  test('the freed seat is offered to the first waiting rider only', async () => {
    const p = mk(); p.mkBooking('b1', 'c1'); p.mkBooking('b2', 'c2');
    p.db.waitlist.push({ id: 'w1', tripId: 't1', userId: 'u1', createdAt: new Date(1), notifiedAt: null }, { id: 'w2', tripId: 't1', userId: 'u2', createdAt: new Date(2), notifiedAt: null });
    const n = notify();
    await cancel.cancelBooking(p, { id: 'c1' }, 'b1', { settings, walletOps, notify: n, now: early });
    const told = n.mock.calls.map((c) => c[0].userId);
    expect(told).toContain('u1'); expect(told).not.toContain('u2');
    // the sweep does not tell the second one while the first one's offer is still open
    expect(await cancel.waitlistSweep(p, { notify: n, settings, now: new Date(early.getTime() + 60000) })).toBe(0);
  });
});

describe('host / staff cancel a trip', () => {
  test('everyone is refunded in full, trip is CANCELLED, host gets a strike, waitlist told', async () => {
    const p = mk(); p.mkBooking('b1', 'c1'); p.mkBooking('b2', 'c2'); p.db.waitlist.push({ id: 'w1', tripId: 't1', userId: 'u1', createdAt: new Date(1), notifiedAt: null });
    const n = notify();
    const r = await cancel.hostCancelTrip(p, host, 't1', { reason: 'Car broke down' }, { settings, walletOps, notify: n, now: early });
    expect(r).toMatchObject({ status: 'CANCELLED', refunded: 2, amount: 4480, strike: true, strikes: 1, suspended: false });
    const by = sums(p.db.ledger); expect(by['WALLET:w_c1']).toBe(2240); expect(by['WALLET:w_c2']).toBe(2240); expect(by['TAG_ESCROW:t1']).toBe(-4480);
    expect(p.db.bookings.map((b) => b.status)).toEqual(['REFUNDED', 'REFUNDED']);
    expect(p.db.trips[0]).toMatchObject({ status: 'CANCELLED', cancelReason: 'Car broke down' }); expect(p.db.waitlist).toHaveLength(0);
    expect(n.mock.calls.some((c) => c[0].userId === 'u1')).toBe(true);
  });
  test('second strike in 30 days suspends the host (limit 2)', async () => {
    const p = mk(); p.mkBooking('b1', 'c1');
    p.db.events.push({ type: 'HOST_CANCEL_STRIKE', tripId: 'old', at: new Date(early.getTime() - 5 * 86400000) });
    const r = await cancel.hostCancelTrip(p, host, 't1', {}, { settings, walletOps, now: early });
    expect(r.suspended).toBe(true); expect(p.db.trips[0].host.status).toBe('SUSPENDED');
  });
  test('no riders, no strike; started trip and strangers refused', async () => {
    const p = mk(); const r = await cancel.hostCancelTrip(p, host, 't1', {}, { settings, walletOps, now: early });
    expect(r.strike).toBe(false); expect(p.db.trips[0].host.strikes).toBe(0);
    const q = mk(); q.db.trips[0].status = 'IN_PROGRESS';
    await expect(cancel.hostCancelTrip(q, host, 't1', {}, { settings, walletOps })).rejects.toMatchObject({ code: 'TAG_BAD_STATE' });
    await expect(cancel.hostCancelTrip(mk(), { id: 'zzz' }, 't1', {}, { settings, walletOps })).rejects.toMatchObject({ code: 'TAG_NOT_FOUND' });
  });
  test('staff cancel needs a reason and gives no strike by default; the sweep finishes a half-done refund', async () => {
    const p = mk(); p.mkBooking('b1', 'c1');
    await expect(cancel.adminCancelTrip(p, { id: 'a1' }, 't1', { reason: 'x' }, { settings, walletOps })).rejects.toMatchObject({ code: 'TAG_REASON_REQUIRED' });
    const r = await cancel.adminCancelTrip(p, { id: 'a1' }, 't1', { reason: 'Road closed' }, { settings, walletOps, now: early });
    expect(r.strike).toBe(false);
    const q = mk(); q.mkBooking('b1', 'c1'); q.db.trips[0].status = 'CANCELLED';   // cancelled but nobody refunded yet
    expect(await cancel.refundSweep(q, { walletOps })).toBe(1);
    expect(await cancel.refundSweep(q, { walletOps })).toBe(0); expect(sums(q.db.ledger)['WALLET:w_c1']).toBe(2240);
  });
});

describe('staff refunds a booking', () => {
  test('a held booking is cancelled with a full refund and the seat reopens', async () => {
    const p = mk(); p.mkBooking('b1', 'c1');
    const r = await cancel.adminRefundBooking(p, { id: 'a1' }, 'b1', { reason: 'Rider complaint' }, { settings, walletOps, now: early });
    expect(r).toMatchObject({ mode: 'cancelled', refunded: 2240 }); expect(p.db.trips[0]).toMatchObject({ status: 'SCHEDULED', seatsTaken: 1 });
  });
  test('goodwill refund after a no-show comes out of Runserv revenue, once, capped at the fee', async () => {
    const p = mk(); p.mkBooking('b1', 'c1', { status: 'NO_SHOW', hostPayout: 1400, cancelFee: 2000 });
    await expect(cancel.adminRefundBooking(p, { id: 'a1' }, 'b1', { amount: 2500, reason: 'Host was late' }, { walletOps })).rejects.toMatchObject({ code: 'TAG_BAD_AMOUNT' });
    const r = await cancel.adminRefundBooking(p, { id: 'a1' }, 'b1', { amount: 1000, reason: 'Host was late' }, { walletOps });
    expect(r).toMatchObject({ mode: 'goodwill', refunded: 1000 });
    const by = sums(p.db.ledger); expect(by['WALLET:w_c1']).toBe(1000); expect(by['PLATFORM:TAG_REVENUE']).toBe(-1000);
    await expect(cancel.adminRefundBooking(p, { id: 'a1' }, 'b1', { amount: 100, reason: 'Host was late' }, { walletOps })).rejects.toMatchObject({ code: 'TAG_ALREADY_REFUNDED' });
  });
  test('unsettled or boarded bookings and missing reasons are refused', async () => {
    const p = mk(); p.mkBooking('b1', 'c1', { status: 'COMPLETED' }); p.mkBooking('b2', 'c2', { status: 'BOARDED' });
    await expect(cancel.adminRefundBooking(p, { id: 'a1' }, 'b1', { amount: 10, reason: 'Because' }, { walletOps })).rejects.toMatchObject({ code: 'TAG_NOT_SETTLED' });
    await expect(cancel.adminRefundBooking(p, { id: 'a1' }, 'b2', { amount: 10, reason: 'Because' }, { walletOps })).rejects.toMatchObject({ code: 'TAG_BAD_STATE' });
    await expect(cancel.adminRefundBooking(p, { id: 'a1' }, 'b1', { amount: 10, reason: '' }, { walletOps })).rejects.toMatchObject({ code: 'TAG_REASON_REQUIRED' });
  });
});
