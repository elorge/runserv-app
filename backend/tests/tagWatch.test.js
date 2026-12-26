jest.mock('../src/lib/prisma', () => ({}));
const watch = require('../src/services/tagAlong/tagWatch.service');
const cancel = require('../src/services/tagAlong/tagCancel.service');
const walletOps = require('../src/services/walletOps');
const { T0, settings, mk, sums } = require('./helpers/tagFake');

const hours = (n) => new Date(T0.getTime() + n * 3600000);
const opsAlert = () => ({ raiseAndDeliver: jest.fn().mockResolvedValue({ created: true }) });

// The shared fake plus the extra queries the watcher makes.
const rig = (opts) => {
  const p = mk(opts);
  const t = p.db.trips[0];
  t.host.user = { firstName: 'Ade', lastName: 'Driver', phone: '0801' }; t.route.originLabel = 'Agbara'; t.route.destLabel = 'CMS';
  p.tagTrip.findMany = async ({ where }) => {
    if (where.status === 'COMPLETED') return p.db.trips.filter((x) => x.status === 'COMPLETED' && !x.payoutDoneAt && x.payoutDueAt < where.payoutDueAt.lt);
    return p.db.trips.filter((x) => where.status.in.includes(x.status) && (!where.departAt || x.departAt < where.departAt.lt)).map((x) => ({ ...x, _count: { bookings: p.db.bookings.filter((b) => b.tripId === x.id).length } }));
  };
  p.ledgerEntry.groupBy = async () => { const m = {}; p.db.ledger.filter((l) => l.account.startsWith('TAG_ESCROW:')).forEach((l) => { const k = `${l.account}|${l.direction}`; m[k] = m[k] || { account: l.account, direction: l.direction, currency: l.currency || 'NGN', _sum: { amount: 0 } }; m[k]._sum.amount += Number(l.amount); }); return Object.values(m); };
  const basicFind = p.tagBooking.findMany;
  p.tagBooking.findMany = async ({ where }) => {
    if (where.tripId?.in) return p.db.bookings.filter((b) => where.tripId.in.includes(b.tripId) && (['HELD', 'BOARDED'].includes(b.status) || (['COMPLETED', 'NO_SHOW'].includes(b.status) && (b.hostPayout === null || b.hostPayout === undefined))));
    return basicFind({ where });
  };
  return p;
};
const escrowIn = (p, tripId, amount) => p.db.ledger.push({ account: `TAG_ESCROW:${tripId}`, direction: 'CREDIT', amount, currency: 'NGN' });

describe('trips nobody started', () => {
  test('after 4 hours the trip is cancelled, riders refunded, host struck; before that nothing happens', async () => {
    const p = rig(); p.mkBooking('b1', 'c1'); const n = jest.fn().mockResolvedValue(); escrowIn(p, 't1', 2240);
    expect(await watch.expireUnstarted(p, { notify: n, now: hours(3.5) })).toBe(0);
    expect(await watch.expireUnstarted(p, { notify: n, now: hours(4.5) })).toBe(1);
    expect(p.db.trips[0]).toMatchObject({ status: 'CANCELLED' }); expect(p.db.bookings[0].status).toBe('REFUNDED'); expect(sums(p.db.ledger)['WALLET:w_c1']).toBe(2240);
    expect(p.db.trips[0].host.strikes).toBe(1); expect(n).toHaveBeenCalled();
    expect(await watch.expireUnstarted(p, { notify: n, now: hours(6) })).toBe(0);   // already done, nothing again
  });
});

describe('stuck trips', () => {
  const running = (p, extra) => Object.assign(p.db.trips[0], { status: 'IN_PROGRESS', ...extra });
  test('running far too long, or no location with riders, or an overdue payout', async () => {
    const a = rig(); a.mkBooking('b1', 'c1'); running(a, { lastLocationAt: hours(8.9) });
    expect((await watch.findStuck(a, { now: hours(9) })).map((i) => i.kind)).toEqual(['RUNNING_TOO_LONG']);
    const b = rig(); b.mkBooking('b1', 'c1'); running(b, { lastLocationAt: new Date(hours(1).getTime() - 40 * 60000) });
    expect((await watch.findStuck(b, { now: hours(1) })).map((i) => i.kind)).toEqual(['NO_LOCATION']);
    const ok = rig(); ok.mkBooking('b1', 'c1'); running(ok, { lastLocationAt: hours(1) });
    expect(await watch.findStuck(ok, { now: hours(1) })).toEqual([]);
    const c = rig(); Object.assign(c.db.trips[0], { status: 'COMPLETED', payoutDoneAt: null, payoutDueAt: hours(1) });
    expect((await watch.findStuck(c, { now: hours(30) })).map((i) => i.kind)).toEqual(['PAYOUT_OVERDUE']);
  });
  test('watch raises one critical alert per item with the host phone', async () => {
    const p = rig(); p.mkBooking('b1', 'c1'); running(p, { lastLocationAt: hours(8.9) }); const o = opsAlert();
    expect(await watch.watch(p, { opsAlert: o, now: hours(9) })).toBe(1);
    expect(o.raiseAndDeliver).toHaveBeenCalledWith(expect.objectContaining({ severity: 'CRITICAL', dedupeKey: `tag-stuck:RUNNING_TOO_LONG:t1` }));
    expect(o.raiseAndDeliver.mock.calls[0][0].message).toContain('0801');
  });
  test('force close: waiting riders refunded, boarded riders count as ridden, trip completes with a payout due', async () => {
    const p = rig(); p.mkBooking('b1', 'c1'); p.mkBooking('b2', 'c2', { status: 'BOARDED' }); running(p); escrowIn(p, 't1', 4480);
    await expect(watch.forceCloseTrip(p, { id: 'a1' }, 't1', { reason: 'x' }, { settings, walletOps })).rejects.toMatchObject({ code: 'TAG_REASON_REQUIRED' });
    const r = await watch.forceCloseTrip(p, { id: 'a1' }, 't1', { reason: 'Host phone died' }, { settings, walletOps, now: hours(9) });
    expect(r).toMatchObject({ status: 'COMPLETED', refunded: 1, completed: 1 });
    expect(p.db.bookings.map((b) => b.status)).toEqual(['REFUNDED', 'COMPLETED']); expect(p.db.trips[0].payoutDueAt).toBeTruthy();
    await expect(watch.forceCloseTrip(p, { id: 'a1' }, 't1', { reason: 'Again please' }, { settings, walletOps })).rejects.toMatchObject({ code: 'TAG_BAD_STATE' });
  });
  test('force close with nobody on board cancels the trip', async () => {
    const p = rig(); p.mkBooking('b1', 'c1'); running(p);
    expect(await watch.forceCloseTrip(p, { id: 'a1' }, 't1', { reason: 'Car broke down' }, { settings, walletOps, now: hours(9) })).toMatchObject({ status: 'CANCELLED', refunded: 1, completed: 0 });
  });
});

describe('escrow reconciliation', () => {
  test('balanced when the ledger matches the held bookings, including after a real refund', async () => {
    const p = rig(); p.mkBooking('b1', 'c1'); p.mkBooking('b2', 'c2'); escrowIn(p, 't1', 4480);
    expect((await watch.reconcile(p, { opsAlert: opsAlert() })).problems).toEqual([]);
    await cancel.cancelBooking(p, { id: 'c1' }, 'b1', { settings, walletOps, now: new Date(T0.getTime() - 3 * 3600000) });
    expect((await watch.reconcile(p, { opsAlert: opsAlert() })).problems).toEqual([]);
  });
  test('a difference is reported and raises a critical alert', async () => {
    const p = rig(); p.mkBooking('b1', 'c1'); escrowIn(p, 't1', 2240); escrowIn(p, 't1', 100); const o = opsAlert();
    const r = await watch.reconcile(p, { opsAlert: o });
    expect(r.problems).toEqual([{ tripId: 't1', currency: 'NGN', ledger: 2340, expected: 2240, difference: 100 }]);
    expect(o.raiseAndDeliver).toHaveBeenCalledWith(expect.objectContaining({ kind: 'TAG_ESCROW_MISMATCH', severity: 'CRITICAL' }));
    expect(watch.lastReconcileResult().problems).toHaveLength(1);
  });
  test('money paid out of escrow to the host also balances (settled bookings are no longer held)', async () => {
    const p = rig(); p.mkBooking('b1', 'c1', { status: 'COMPLETED', hostPayout: 1800 }); escrowIn(p, 't1', 2240);
    p.db.ledger.push({ account: 'TAG_ESCROW:t1', direction: 'DEBIT', amount: 2240, currency: 'NGN' });
    expect((await watch.reconcile(p, { opsAlert: opsAlert() })).problems).toEqual([]);
  });
});

describe('finance summary', () => {
  test('shapes the totals per currency', async () => {
    const p = {
      tagBooking: { groupBy: async ({ by }) => (by.includes('status') ? [{ status: 'COMPLETED', currency: 'NGN', _count: { _all: 3 }, _sum: { total: 6720, serviceFee: 720, hostPayout: 5400, cancelFee: null } }] : [{ currency: 'NGN', _count: { _all: 2 }, _sum: { total: 4480 } }]) },
      ledgerEntry: { groupBy: async () => [{ direction: 'CREDIT', currency: 'NGN', _sum: { amount: 1320 } }, { direction: 'DEBIT', currency: 'NGN', _sum: { amount: 100 } }] },
      tagHost: { groupBy: async () => [{ status: 'APPROVED', _count: { _all: 4 } }] },
      tagReport: { count: async ({ where }) => (where.kind === 'SOS' ? 1 : 2) },
    };
    const f = await watch.finance(p, { days: 30, now: T0 });
    expect(f.currencies[0]).toMatchObject({ currency: 'NGN', heldNow: 4480, heldCount: 2, revenue: 1320, revenueReversed: 100, bookings: { COMPLETED: { count: 3, hostPayout: 5400 } } });
    expect(f).toMatchObject({ openSos: 1, openReports: 2, hosts: { APPROVED: 4 } });
  });
});

describe('host phone dies mid-trip', () => {
  const runningTrip = (p, lastMinAgo, now) => Object.assign(p.db.trips[0], { status: 'IN_PROGRESS', startedAt: T0, lastLocationAt: new Date(now.getTime() - lastMinAgo * 60000) });
  const addEvents = (p) => { const ev = []; p.tagTripEvent.create = async ({ data }) => { ev.push({ ...data, at: p.__now || new Date() }); return data; }; p.tagTripEvent.findFirst = async ({ where }) => ev.find((e) => e.tripId === where.tripId && e.type === where.type && e.at >= where.at.gte) || null; };
  test('warns host and riders once after 30 quiet minutes, then closes by itself after 90', async () => {
    const p = rig(); addEvents(p); p.mkBooking('b1', 'c1'); p.mkBooking('b2', 'c2', { status: 'BOARDED' }); escrowIn(p, 't1', 4480);
    const now = hours(2); p.__now = now; runningTrip(p, 35, now); const n = jest.fn().mockResolvedValue();
    expect(await watch.autoRecover(p, { notify: n, now, settings, walletOps })).toEqual({ warned: 1, closed: 0 });
    expect(n.mock.calls.map((c) => c[0].userId).sort()).toEqual(['c1', 'c2', 'host1']);
    expect(await watch.autoRecover(p, { notify: n, now, settings, walletOps })).toEqual({ warned: 0, closed: 0 });   // not again
    expect(p.db.trips[0].status).toBe('IN_PROGRESS');
    const later = hours(3); p.db.trips[0].lastLocationAt = new Date(later.getTime() - 95 * 60000);
    expect(await watch.autoRecover(p, { notify: n, now: later, settings, walletOps })).toEqual({ warned: 0, closed: 1 });
    expect(p.db.trips[0].status).toBe('COMPLETED'); expect(p.db.bookings.map((b) => b.status)).toEqual(['REFUNDED', 'COMPLETED']);
    expect(p.db.trips[0].payoutDueAt.getTime() - later.getTime()).toBe(4 * 30 * 60000);   // host payout waits 4x the normal delay
  });
  test('a trip that is talking again is left alone; nobody boarded means the trip is cancelled', async () => {
    const p = rig(); addEvents(p); p.mkBooking('b1', 'c1'); const now = hours(2); runningTrip(p, 2, now);
    expect(await watch.autoRecover(p, { now, settings, walletOps })).toEqual({ warned: 0, closed: 0 });
    p.db.trips[0].lastLocationAt = new Date(now.getTime() - 100 * 60000);
    await watch.autoRecover(p, { now, settings, walletOps }); expect(p.db.trips[0].status).toBe('CANCELLED'); expect(p.db.bookings[0].status).toBe('REFUNDED');
  });
  test('a closing time of 0 switches automatic closing off (warning only)', async () => {
    const p = rig(); addEvents(p); p.mkBooking('b1', 'c1'); const now = hours(5); runningTrip(p, 200, now);
    settings.over = { tag_lost_contact_close_minutes: 0 };
    try { expect(await watch.autoRecover(p, { now, settings, walletOps })).toEqual({ warned: 1, closed: 0 }); } finally { settings.over = null; }
  });
});

describe('route closed or host suspended with riders booked', () => {
  const tripsFinder = (p) => { p.tagTrip.findMany = async ({ where }) => p.db.trips.filter((t) => ['SCHEDULED', 'FULL'].includes(t.status) && p.db.bookings.some((b) => b.tripId === t.id && b.status === 'HELD') && (!where.hostId || t.hostId === where.hostId) && (!where.routeId || true)); };
  test('cancelHostFutureTrips refunds riders and gives no strike', async () => {
    const p = rig(); tripsFinder(p); p.mkBooking('b1', 'c1');
    expect(await cancel.cancelHostFutureTrips(p, 'h1', { walletOps, settings, now: hours(-5) })).toBe(1);
    expect(p.db.trips[0].status).toBe('CANCELLED'); expect(p.db.bookings[0].status).toBe('REFUNDED'); expect(p.db.trips[0].host.strikes).toBe(0);
  });
  test('closing a route by staff cancels booked trips without a strike; by the host with a strike; pausing keeps them unless staff ask', async () => {
    const routes = require('../src/services/tagAlong/tagRoute.service');
    const mkRoute = () => { const p = rig(); tripsFinder(p); p.mkBooking('b1', 'c1'); p.tagRoute = { updateMany: async () => ({ count: 1 }) }; p.tagTrip.deleteMany = async () => ({ count: 0 }); return p; };
    const route = { id: 'r1', status: 'ACTIVE', reviewedAt: T0 };
    const a = mkRoute(); expect(await routes.changeStatus(a, { route, action: 'close', admin: { id: 'a1' }, settings, now: hours(-5) })).toMatchObject({ status: 'CLOSED', cancelledTrips: 1 });
    expect(a.db.trips[0].host.strikes).toBe(0);
    const h = mkRoute(); expect(await routes.changeStatus(h, { route, action: 'close', settings, now: hours(-5) })).toMatchObject({ cancelledTrips: 1 }); expect(h.db.trips[0].host.strikes).toBe(1);
    const k = mkRoute(); expect(await routes.changeStatus(k, { route, action: 'pause', admin: { id: 'a1' }, settings, now: hours(-5) })).toMatchObject({ status: 'PAUSED', cancelledTrips: 0 }); expect(k.db.bookings[0].status).toBe('HELD');
    const c = mkRoute(); expect(await routes.changeStatus(c, { route, action: 'pause', admin: { id: 'a1' }, cancelBooked: true, settings, now: hours(-5) })).toMatchObject({ cancelledTrips: 1 });
    const hp = mkRoute(); expect(await routes.changeStatus(hp, { route, action: 'pause', settings, cancelBooked: true, now: hours(-5) })).toMatchObject({ cancelledTrips: 0 });   // a host cannot use the staff option
  });
});
