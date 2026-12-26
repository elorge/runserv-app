jest.mock('../src/lib/prisma', () => ({}));
const run = require('../src/services/tagAlong/tagTripRun.service');
const payout = require('../src/services/tagAlong/tagPayout.service');
const booking = require('../src/services/tagAlong/tagBooking.service');
const walletOps = require('../src/services/walletOps');

const T0 = new Date('2026-12-28T06:00:00Z');                       // departure
const VALUES = { tag_start_early_minutes: 60, tag_pickup_grace_minutes: 5, tag_payout_delay_minutes: 30, tag_alert_first_minutes: 30, tag_alert_second_minutes: 20, tag_fallback_speed_kmh: 30, tag_eta_traffic_factor: 1.3, tag_stop_minutes: 2, tag_max_host_weekly_payout: 0, tag_location_retention_days: 90, tag_terms_required: false };
const settings = { getEffectiveSettings: async () => ({ values: { ...VALUES, ...(settings.over || {}) }, currency: 'NGN' }) };
const user = { id: 'host1' };

const match = (row, where = {}) => Object.entries(where).every(([k, v]) => {
  if (k === 'OR' || k === 'NOT' || v === undefined) return true;
  const x = row[k];
  if (v && typeof v === 'object' && !(v instanceof Date)) {
    if ('in' in v) return v.in.includes(x); if ('not' in v) return x !== v.not; if ('notIn' in v) return !v.notIn.includes(x);
    if ('gt' in v) return x > v.gt; if ('lte' in v) return x <= v.lte; if ('gte' in v) return x >= v.gte; if ('lt' in v) return x < v.lt;
    return true;
  }
  return (v === null ? (x === null || x === undefined) : x === v);
});
const mk = () => {
  const route = { countryCode: 'NG', destLabel: 'CMS', destLat: 6.45, destLng: 3.39, originLabel: 'Agbara', originLat: 6.5, originLng: 3.1, pickupPoints: [{ id: 'p1', label: 'Gate', lat: 6.5, lng: 3.1, sortOrder: 0 }] };
  const host = { id: 'h1', userId: 'host1', status: 'APPROVED', completedTrips: 0 };
  const db = { trips: [{ id: 't1', routeId: 'r1', hostId: 'h1', direction: 'OUTBOUND', departAt: T0, status: 'FULL', seats: 2, seatsTaken: 2, currency: 'NGN', lastLocationAt: null, route, host }],
    bookings: [], events: [], locs: [], ledger: [], walletTx: [], balances: { w_host: 0, w_c1: 0, w_c2: 0 }, notes: [] };
  const mkBooking = (id, cid, extra = {}) => { const code = booking.boardingCode(id); const b = { id, reference: `TAG-${id}`, tripId: 't1', commuterId: cid, pickupPointId: 'p1', status: 'HELD', seatPrice: 2000, serviceFee: 240, total: 2240, hostCommission: 0, hostPayout: null, currency: 'NGN', boardingAttempts: 0, arrivedAt: null, alert1SentAt: null, alert2SentAt: null, boardingCodeHash: booking.codeHash(code, id), pickupPoint: route.pickupPoints[0], commuter: { id: cid, firstName: cid, lastName: 'Rider' }, ...extra }; db.bookings.push(b); return b; };
  const withTrip = (b) => ({ ...b, trip: db.trips.find((t) => t.id === b.tripId) });
  const prisma = { db, mkBooking,
    tagHost: { findUnique: async () => db.trips[0].host, update: async ({ data }) => { db.trips[0].host.completedTrips += data.completedTrips.increment; } },
    tagTrip: {
      findUnique: async ({ where }) => db.trips.find((t) => t.id === where.id) || null,
      findFirst: async ({ where }) => db.trips.find((t) => match(t, { hostId: where.hostId, status: where.status }) && t.id !== where.id?.not) || null,
      findMany: async ({ where }) => db.trips.filter((t) => match(t, { status: where.status, payoutDoneAt: where.payoutDoneAt, payoutDueAt: where.payoutDueAt })),
      updateMany: async ({ where, data }) => { const ts = db.trips.filter((t) => match(t, { id: where.id, status: where.status, payoutDoneAt: where.payoutDoneAt })); ts.forEach((t) => Object.assign(t, data)); return { count: ts.length }; },
      update: async ({ where, data }) => Object.assign(db.trips.find((t) => t.id === where.id), data),
    },
    tagBooking: {
      findMany: async ({ where }) => db.bookings.filter((b) => match(b, where)).map(withTrip),
      findUnique: async ({ where }) => { const b = db.bookings.find((x) => x.id === where.id); return b ? withTrip(b) : null; },
      count: async ({ where }) => db.bookings.filter((b) => match(b, where)).length,
      updateMany: async ({ where, data }) => { const bs = db.bookings.filter((b) => match(b, where)); bs.forEach((b) => { for (const [k, v] of Object.entries(data)) b[k] = (v && v.increment) ? (b[k] || 0) + v.increment : v; }); return { count: bs.length }; },
      update: async ({ where, data }) => { const b = db.bookings.find((x) => x.id === where.id); if (data.boardingAttempts?.increment) b.boardingAttempts += data.boardingAttempts.increment; return b; },
      aggregate: async () => ({ _sum: { hostPayout: 0 } }),
    },
    tagRoute: { update: async ({ data }) => { if ('etaFactor' in data) route.etaFactor = data.etaFactor; if (data.etaSamples?.increment) route.etaSamples = (route.etaSamples || 0) + data.etaSamples.increment; return route; } },
    tagTripEvent: { create: async ({ data }) => { db.events.push(data); }, findFirst: async ({ where }) => db.events.find((e) => e.type === where.type && e.tripId === where.tripId) || null },
    tagTripLocation: { create: async ({ data }) => { db.locs.push(data); } },
    wallet: { findUnique: async ({ where }) => { const id = where.userId === 'host1' ? 'w_host' : where.userId ? `w_${where.userId}` : where.id; return id ? { id, currency: 'NGN' } : null; }, updateMany: async ({ where, data }) => { db.balances[where.id] += data.balance.increment; return { count: 1 }; }, create: async () => ({ id: 'w_host', currency: 'NGN' }) },
    walletTransaction: { create: async ({ data }) => { db.walletTx.push(data); } },
    ledgerEntry: { createMany: async ({ data }) => { db.ledger.push(...data); } },
  };
  prisma.$transaction = async (fn) => fn(prisma);
  return prisma;
};
const notify = () => jest.fn().mockResolvedValue();
const stops = { routeBetween: async () => null };   // forces the estimate path, deterministic

describe('start', () => {
  beforeEach(() => run._resetMemory());
  test('too early, then OK inside the window, and notifies riders', async () => {
    const p = mk(); p.mkBooking('b1', 'c1'); const n = notify();
    await expect(run.startTrip(p, user, 't1', { settings, now: new Date('2026-12-28T04:30:00Z') })).rejects.toMatchObject({ code: 'TAG_START_WINDOW' });
    const r = await run.startTrip(p, user, 't1', { settings, notify: n, now: new Date('2026-12-28T05:15:00Z') });
    expect(r.status).toBe('EN_ROUTE'); expect(p.db.trips[0].status).toBe('EN_ROUTE'); expect(n).toHaveBeenCalledTimes(1);
  });
  test('not your trip, a second running trip, or far too late', async () => {
    const p = mk();
    await expect(run.startTrip(p, { id: 'other' }, 't1', { settings, now: T0 })).rejects.toMatchObject({ code: 'TAG_NOT_FOUND' });
    await expect(run.startTrip(p, user, 't1', { settings, now: new Date('2026-12-28T10:00:00Z') })).rejects.toMatchObject({ code: 'TAG_START_WINDOW' });
    p.db.trips.push({ ...p.db.trips[0], id: 't2', status: 'EN_ROUTE' });
    await expect(run.startTrip(p, user, 't1', { settings, now: T0 })).rejects.toMatchObject({ code: 'TAG_TRIP_ACTIVE' });
  });
});

describe('location and alerts', () => {
  beforeEach(() => run._resetMemory());
  const started = async () => { const p = mk(); p.mkBooking('b1', 'c1'); await run.startTrip(p, user, 't1', { settings, now: T0 }); return p; };
  test('stores the point, throttles quick repeats, and alerts by distance to the pickup', async () => {
    const p = await started(); const n = notify();
    const far = await run.pushLocation(p, user, 't1', { lat: 6.5 - 0.5, lng: 3.1 }, { settings, routing: stops, notify: n, now: T0 });
    expect(far).toMatchObject({ stored: true, alerts: [] });
    const quick = await run.pushLocation(p, user, 't1', { lat: 6.5 - 0.5, lng: 3.1 }, { settings, routing: stops, notify: n, now: new Date(T0.getTime() + 1000) });
    expect(quick.stored).toBe(false);
    const near = await run.pushLocation(p, user, 't1', { lat: 6.5 - 0.06, lng: 3.1 }, { settings, routing: stops, notify: n, now: new Date(T0.getTime() + 60000) });   // ~6.7 km, ~18 min by estimate
    expect(near.alerts).toHaveLength(1); expect(n).toHaveBeenCalledTimes(1);
    expect(p.db.locs.length).toBe(2);                                    // history keeps one point per 15 s
  });
  test('refuses bad coordinates, and pings when the trip is not running', async () => {
    const p = mk(); p.mkBooking('b1', 'c1');
    await expect(run.pushLocation(p, user, 't1', { lat: 'x', lng: 1 }, { settings })).rejects.toMatchObject({ code: 'TAG_BAD_LOCATION' });
    await expect(run.pushLocation(p, user, 't1', { lat: 6.4, lng: 3.1 }, { settings, now: T0 })).rejects.toMatchObject({ code: 'TAG_BAD_STATE' });
  });
  test('a rider can follow the car, with the time to their own pickup', async () => {
    const p = await started();
    await run.pushLocation(p, user, 't1', { lat: 6.5 - 0.06, lng: 3.1 }, { settings, routing: stops, now: T0 });
    const t = await run.track(p, { id: 'c1' }, 'b1', { settings, routing: stops, now: new Date(T0.getTime() + 5000) });
    expect(t).toMatchObject({ live: true, pickupLabel: 'Gate' }); expect(t.etaMinutes).toBeGreaterThan(0); expect(t.location.lat).toBeCloseTo(6.44, 2);
    await expect(run.track(p, { id: 'someone' }, 'b1', { settings })).rejects.toMatchObject({ code: 'TAG_NOT_FOUND' });
  });
  test('a stale location is not shown', async () => {
    const p = await started();
    await run.pushLocation(p, user, 't1', { lat: 6.4, lng: 3.1 }, { settings, routing: stops, now: T0 });
    const t = await run.track(p, { id: 'c1' }, 'b1', { settings, routing: stops, now: new Date(T0.getTime() + 20 * 60000) });
    expect(t.location).toBeNull();
  });
});

describe('board, arrive, no-show, complete', () => {
  beforeEach(() => { run._resetMemory(); settings.over = { tag_arrive_radius_m: 0 }; });
  afterEach(() => { settings.over = null; });
  const started = async (...ids) => { const p = mk(); ids.forEach((id, i) => p.mkBooking(id, `c${i + 1}`)); await run.startTrip(p, user, 't1', { settings, now: T0 }); return p; };
  test('right code boards the rider and the trip goes IN_PROGRESS', async () => {
    const p = await started('b1'); const n = notify();
    const r = await run.board(p, user, 'b1', booking.boardingCode('b1'), { notify: n });
    expect(r.status).toBe('BOARDED'); expect(p.db.trips[0].status).toBe('IN_PROGRESS'); expect(n).toHaveBeenCalled();
  });
  test('wrong code counts down and locks after five tries, even for the right code', async () => {
    const p = await started('b1'); const good = booking.boardingCode('b1'); const bad = good === '0000' ? '1111' : '0000';
    await expect(run.board(p, user, 'b1', bad)).rejects.toMatchObject({ code: 'TAG_CODE_WRONG', details: { attemptsLeft: 4 } });
    for (let i = 0; i < 4; i += 1) await run.board(p, user, 'b1', bad).catch(() => {});
    await expect(run.board(p, user, 'b1', good)).rejects.toMatchObject({ code: 'TAG_CODE_LOCKED' });
  });
  test('only the trip host can check a code', async () => {
    const p = await started('b1');
    await expect(run.board(p, { id: 'x' }, 'b1', booking.boardingCode('b1'))).rejects.toMatchObject({ code: 'TAG_NOT_FOUND' });
  });
  test('arrive tells the waiting riders; no-show only after the grace time', async () => {
    const p = await started('b1'); const n = notify();
    expect((await run.arrive(p, user, 't1', { pickupPointId: 'p1' }, { settings, notify: n, now: T0 })).arrived).toBe(1);
    await expect(run.markNoShow(p, user, 'b1', { settings, now: new Date(T0.getTime() + 2 * 60000) })).rejects.toMatchObject({ code: 'TAG_GRACE_NOT_OVER' });
    expect((await run.markNoShow(p, user, 'b1', { settings, now: new Date(T0.getTime() + 6 * 60000) })).status).toBe('NO_SHOW');
  });
  test('no-show needs "arrived" first', async () => {
    const p = await started('b1');
    await expect(run.markNoShow(p, user, 'b1', { settings, now: T0 })).rejects.toMatchObject({ code: 'TAG_NOT_ARRIVED' });
  });
  test('cannot complete while someone is still waiting; completes once resolved, counts the host trip, sets the payout time', async () => {
    const p = await started('b1', 'b2'); const n = notify();
    await run.board(p, user, 'b1', booking.boardingCode('b1'));
    await expect(run.completeTrip(p, user, 't1', { settings, now: T0 })).rejects.toMatchObject({ code: 'TAG_UNRESOLVED_RIDERS', details: { waiting: 1 } });
    await run.arrive(p, user, 't1', { pickupPointId: 'p1' }, { settings, now: T0 });
    await run.markNoShow(p, user, 'b2', { settings, now: new Date(T0.getTime() + 6 * 60000) });
    const r = await run.completeTrip(p, user, 't1', { settings, notify: n, now: new Date(T0.getTime() + 3600000) });
    expect(r).toMatchObject({ status: 'COMPLETED', riders: 1 });
    expect(p.db.bookings.map((b) => b.status)).toEqual(['COMPLETED', 'NO_SHOW']);
    expect(p.db.trips[0].host.completedTrips).toBe(1); expect(new Date(r.payoutDueAt).getTime()).toBe(T0.getTime() + 3600000 + 30 * 60000);
  });
});

describe('payout', () => {
  const done = async () => {
    const p = mk(); p.mkBooking('b1', 'c1', { status: 'COMPLETED' }); p.mkBooking('b2', 'c2', { status: 'COMPLETED' });
    Object.assign(p.db.trips[0], { status: 'COMPLETED', completedAt: T0, payoutDueAt: new Date(T0.getTime() + 1800000), payoutDoneAt: null });
    return p;
  };
  const sums = (ledger) => { const by = {}; ledger.forEach((l) => { by[l.account] = (by[l.account] || 0) + (l.direction === 'CREDIT' ? 1 : -1) * Number(l.amount); }); return by; };
  test('not before it is due', async () => {
    const p = await done();
    expect((await payout.releaseTrip(p, 't1', { walletOps, settings, now: T0 })).notDue).toBe(true); expect(p.db.ledger).toHaveLength(0);
  });
  test('host gets the seat price, Runserv gets the fee, escrow nets to zero, host history row written', async () => {
    const p = await done(); const n = notify();
    const r = await payout.releaseTrip(p, 't1', { walletOps, settings, notify: n, now: new Date(T0.getTime() + 3600000) });
    expect(r).toMatchObject({ paid: 2, amount: 4000 });
    const by = sums(p.db.ledger);
    expect(by['WALLET:w_host']).toBe(4000); expect(by['PLATFORM:TAG_REVENUE']).toBe(480); expect(by['TAG_ESCROW:t1']).toBe(-4480);
    expect(p.db.balances.w_host).toBe(4000); expect(p.db.walletTx).toHaveLength(2);
    expect(p.db.trips[0].payoutDoneAt).toBeTruthy(); expect(n).toHaveBeenCalledTimes(1);
  });
  test('running it again pays nothing more', async () => {
    const p = await done(); const now = new Date(T0.getTime() + 3600000);
    await payout.releaseTrip(p, 't1', { walletOps, settings, now });
    const again = await payout.releaseTrip(p, 't1', { walletOps, settings, now });
    expect(again.skipped).toBe(true); expect(p.db.balances.w_host).toBe(4000);
  });
  test('host commission is taken out of the host share and kept by Runserv', async () => {
    const p = await done(); p.db.bookings.forEach((b) => { b.hostCommission = 200; });
    await payout.releaseTrip(p, 't1', { walletOps, settings, now: new Date(T0.getTime() + 3600000) });
    const by = sums(p.db.ledger); expect(by['WALLET:w_host']).toBe(3600); expect(by['PLATFORM:TAG_REVENUE']).toBe(880); expect(by['TAG_ESCROW:t1']).toBe(-4480);
  });
  test('weekly payout cap holds the trip for staff instead of paying', async () => {
    const p = await done(); settings.over = { tag_max_host_weekly_payout: 3000 };
    const r = await payout.releaseTrip(p, 't1', { walletOps, settings, now: new Date(T0.getTime() + 3600000) });
    settings.over = null;
    expect(r.held).toBe(true); expect(p.db.ledger).toHaveLength(0); expect(p.db.events.some((e) => e.type === 'PAYOUT_HELD')).toBe(true);
  });
  test('runDue picks up due trips only', async () => {
    const p = await done();
    expect((await payout.runDue(p, { walletOps, settings, now: T0 })).due).toBe(0);
    expect((await payout.runDue(p, { walletOps, settings, now: new Date(T0.getTime() + 3600000) })).released).toBe(1);
  });
});


describe('arrival check (geofence)', () => {
  beforeEach(() => { run._resetMemory(); settings.over = null; });
  const startedAt = async (lat, lng, ageMs = 0) => {
    const p = mk(); p.mkBooking('b1', 'c1'); await run.startTrip(p, user, 't1', { settings, now: T0 });
    Object.assign(p.db.trips[0], { lastLat: lat, lastLng: lng, lastAccuracyM: 10, lastLocationAt: new Date(T0.getTime() - ageMs) });
    return p;
  };
  test('arrive works when the host is at the pickup', async () => {
    const p = await startedAt(6.5005, 3.1005);
    expect((await run.arrive(p, user, 't1', { pickupPointId: 'p1' }, { settings, now: T0 })).arrived).toBe(1);
  });
  test('arrive is refused when the host is far away, and when there is no fresh location', async () => {
    const far = await startedAt(6.45, 3.39);
    await expect(run.arrive(far, user, 't1', { pickupPointId: 'p1' }, { settings, now: T0 })).rejects.toMatchObject({ code: 'TAG_NOT_AT_PICKUP' });
    const stale = await startedAt(6.5, 3.1, 10 * 60000);
    await expect(run.arrive(stale, user, 't1', { pickupPointId: 'p1' }, { settings, now: T0 })).rejects.toMatchObject({ code: 'TAG_LOCATION_STALE' });
  });
  test('no-show is also refused when the host is not at the pickup', async () => {
    const p = await startedAt(6.5, 3.1);
    await run.arrive(p, user, 't1', { pickupPointId: 'p1' }, { settings, now: T0 });
    const later = new Date(T0.getTime() + 6 * 60000);
    Object.assign(p.db.trips[0], { lastLat: 6.6, lastLng: 3.3, lastLocationAt: later });
    await expect(run.markNoShow(p, user, 'b1', { settings, now: later })).rejects.toMatchObject({ code: 'TAG_NOT_AT_PICKUP' });
    Object.assign(p.db.trips[0], { lastLat: 6.5, lastLng: 3.1 });
    expect((await run.markNoShow(p, user, 'b1', { settings, now: later })).status).toBe('NO_SHOW');
  });
});

describe('arrival times learn from real arrivals', () => {
  beforeEach(() => { run._resetMemory(); settings.over = { tag_arrive_radius_m: 0 }; });
  afterEach(() => { settings.over = null; });
  test('slower than predicted raises the route factor a little, with an event', async () => {
    const p = mk(); p.mkBooking('b1', 'c1', { etaPredMin: 20, etaPredAt: T0 }); await run.startTrip(p, user, 't1', { settings, now: T0 });
    await run.arrive(p, user, 't1', { pickupPointId: 'p1' }, { settings, now: new Date(T0.getTime() + 30 * 60000) });
    const route = p.db.trips[0].route;
    expect(route.etaFactor).toBeCloseTo(1.3 + 0.25 * (1.3 * 1.5 - 1.3), 2); expect(route.etaSamples).toBe(1);
    expect(p.db.events.some((e) => e.type === 'ETA_SAMPLE')).toBe(true);
  });
  test('tiny predictions and absurd durations are ignored', () => {
    const { learnedFactor } = require('../src/services/tagAlong/tagEta');
    expect(learnedFactor({ current: 1.5, predictedMin: 5, actualMin: 9 })).toBeNull();
    expect(learnedFactor({ current: 1.5, predictedMin: 20, actualMin: 400 })).toBeNull();
    expect(learnedFactor({ current: 3.4, predictedMin: 20, actualMin: 100 })).toBeLessThanOrEqual(3.5);
    expect(learnedFactor({ current: 1.2, predictedMin: 20, actualMin: 5 })).toBeGreaterThanOrEqual(1);
  });
});

describe('missed rides are settled', () => {
  const sums = (ledger) => { const by = {}; ledger.forEach((l) => { by[l.account] = (by[l.account] || 0) + (l.direction === 'CREDIT' ? 1 : -1) * Number(l.amount); }); return by; };
  const setup = () => {
    const p = mk(); p.mkBooking('b1', 'c1', { status: 'NO_SHOW' }); p.mkBooking('b2', 'c2', { status: 'COMPLETED' });
    Object.assign(p.db.trips[0], { status: 'COMPLETED', completedAt: T0, payoutDueAt: new Date(T0.getTime() + 1800000), payoutDoneAt: null });
    return p;
  };
  const now = new Date(T0.getTime() + 3600000);
  test('rider pays the no-show fee, host gets its share, Runserv the rest, the remainder is refunded; escrow nets to zero', async () => {
    const p = setup(); settings.over = { tag_noshow_fee_percent: 50, tag_late_cancel_host_share_percent: 70 }; const n = notify();
    await payout.releaseTrip(p, 't1', { walletOps, settings, notify: n, now }); settings.over = null;
    const by = sums(p.db.ledger);
    // b1 (no-show): fee 1000 -> host 700, Runserv 300, rider refund 1240.  b2 (completed): host 2000, Runserv 240.
    expect(by['WALLET:w_c1']).toBe(1240); expect(by['WALLET:w_host']).toBe(2700); expect(by['PLATFORM:TAG_REVENUE']).toBe(540);
    expect(by['TAG_ESCROW:t1']).toBe(-(2240 + 2240));
    expect(p.db.walletTx.some((t) => t.type === 'REFUND' && t.amount === 1240)).toBe(true);
    const b1 = p.db.bookings.find((b) => b.id === 'b1'); expect(b1.hostPayout).toBe(700); expect(b1.cancelFee).toBe(1000);
    expect(p.db.trips[0].payoutDoneAt).toBeTruthy();
  });
  test('default is a full seat-price charge: the service fee alone goes back', async () => {
    const p = setup(); await payout.releaseTrip(p, 't1', { walletOps, settings, now });
    const by = sums(p.db.ledger); expect(by['WALLET:w_c1']).toBe(240);
  });
  test('settling twice moves nothing more', async () => {
    const p = setup(); await payout.releaseTrip(p, 't1', { walletOps, settings, now });
    const n = p.db.ledger.length; const r = await payout.releaseTrip(p, 't1', { walletOps, settings, now });
    expect(r.skipped).toBe(true); expect(p.db.ledger.length).toBe(n);
    // and the building block itself is idempotent via its claim
    const b1 = p.db.bookings.find((b) => b.id === 'b1');
    expect(await payout.settleNoShow(p, { booking: b1, trip: p.db.trips[0], hostUserId: 'host1', walletOps, values: VALUES })).toBeNull();
  });
  test('a trip where everybody was a no-show is still settled and closed', async () => {
    const p = mk(); p.mkBooking('b1', 'c1', { status: 'NO_SHOW' });
    Object.assign(p.db.trips[0], { status: 'COMPLETED', completedAt: T0, payoutDueAt: T0, payoutDoneAt: null });
    await payout.releaseTrip(p, 't1', { walletOps, settings, now });
    expect(p.db.trips[0].payoutDoneAt).toBeTruthy(); expect(sums(p.db.ledger)['TAG_ESCROW:t1']).toBe(-2240);
  });
});
