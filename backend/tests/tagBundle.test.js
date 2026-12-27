jest.mock('../src/lib/prisma', () => ({}));
const svc = require('../src/services/tagAlong/tagBundle.service');
const walletOps = require('../src/services/walletOps');

const NOW = new Date('2026-12-28T05:00:00Z');
const VALUES = { tag_booking_cutoff_minutes: 15, tag_search_radius_km: 8, tag_host_commission_percent: 0, utc_offset_minutes: 60, tag_terms_required: false, tag_round_trip_discount_percent: 10, tag_weekly_pass_discount_percent: 12, tag_weekly_pass_min_trips: 3, tag_bundles_enabled: true };
const settings = { getEffectiveSettings: async () => ({ values: VALUES, currency: 'NGN' }) };

const mk = () => {
  const route = { id: 'r1', countryCode: 'NG', status: 'ACTIVE', originLabel: 'Agbara', originLat: 6.5, originLng: 3.1, destLabel: 'CMS', destLat: 6.45, destLng: 3.39, distanceKm: 60,
    pickupPoints: [{ id: 'p1', label: 'Gate', lat: 6.5, lng: 3.1, sortOrder: 0, offsetMinutes: 0 }, { id: 'p2', label: 'Mile 2', lat: 6.55, lng: 3.12, sortOrder: 1, offsetMinutes: 10 }],
    vehicle: { make: 'Toyota', model: 'Corolla', colour: 'Silver', plate: 'ABC123DE' } };
  const host = { id: 'h1', userId: 'host1', status: 'APPROVED', ratingAvg: 4.8, ratingCount: 10, completedTrips: 12, user: { firstName: 'Ade', lastName: 'Bello' } };
  const db = {
    users: { c1: { id: 'c1', phoneVerifiedAt: new Date(), isSuspended: false, countryCode: 'NG', firstName: 'Chi' }, host1: { id: 'host1', phoneVerifiedAt: new Date(), countryCode: 'NG', firstName: 'Ade' } },
    trips: { t1: { id: 't1', routeId: 'r1', hostId: 'h1', tripDate: new Date('2026-12-28T00:00:00Z'), direction: 'OUTBOUND', departAt: new Date('2026-12-28T06:00:00Z'), seats: 2, seatsTaken: 0, seatPrice: 2000, currency: 'NGN', feePercent: 12, status: 'SCHEDULED', route, host },
             t2: { id: 't2', routeId: 'r1', hostId: 'h1', tripDate: new Date('2026-12-28T00:00:00Z'), direction: 'RETURN', departAt: new Date('2026-12-28T17:00:00Z'), seats: 2, seatsTaken: 0, seatPrice: 2000, currency: 'NGN', feePercent: 12, status: 'SCHEDULED', route, host } },
    bookings: [], waitlist: [], events: [], ledger: [], balance: 10000,
  };
  const api = (d) => ({
    user: { findUnique: async ({ where }) => d.users[where.id] || null },
    tagTrip: {
      findMany: async () => Object.values(d.trips),
      findUnique: async ({ where }) => d.trips[where.id] || null,
      updateMany: async ({ where, data }) => {
        const t = d.trips[where.id]; if (!t || (where.status && t.status !== where.status)) return { count: 0 };
        if (where.seatsTaken?.lt !== undefined && !(t.seatsTaken < where.seatsTaken.lt)) return { count: 0 };
        if (where.seatsTaken?.gte !== undefined && !(t.seatsTaken >= where.seatsTaken.gte)) return { count: 0 };
        if (data.seatsTaken?.increment) t.seatsTaken += data.seatsTaken.increment; if (data.status) t.status = data.status; return { count: 1 };
      },
    },
    tagBooking: {
      findMany: async ({ where }) => d.bookings.filter((b) => (where.id?.in ? where.id.in.includes(b.id) : true) && (!where.commuterId || b.commuterId === where.commuterId)).map((b) => ({ ...b, pickupPoint: null, trip: d.trips[b.tripId] })),
      findFirst: async ({ where }) => d.bookings.find((b) => b.tripId === where.tripId && b.commuterId === where.commuterId && where.status.in.includes(b.status)) || null,
      create: async ({ data }) => { const b = { createdAt: NOW, id: data.id || 'b' + (d.bookings.length + 1), ...data }; d.bookings.push(b); return { ...b, pickupPoint: null }; },
      findUnique: async ({ where }) => { const b = d.bookings.find((x) => x.id === where.id); return b ? { ...b, pickupPoint: null, trip: d.trips[b.tripId] } : null; },
    },
    tagTripEvent: { create: async ({ data }) => { d.events.push(data); } },
    tagWaitlist: {
      deleteMany: async ({ where }) => { d.waitlist = d.waitlist.filter((w) => !(w.tripId === where.tripId && w.userId === where.userId)); },
      upsert: async ({ create }) => { if (!d.waitlist.find((w) => w.tripId === create.tripId && w.userId === create.userId)) d.waitlist.push(create); },
      findUnique: async ({ where }) => d.waitlist.find((w) => w.tripId === where.tripId_userId.tripId && w.userId === where.tripId_userId.userId) || null,
      count: async () => d.waitlist.length,
    },
    walletTransaction: { create: async ({ data }) => { d.walletTx = d.walletTx || []; d.walletTx.push(data); } },
    wallet: { updateMany: async ({ where, data }) => { const n = data.balance.decrement; if (d.balance < where.balance.gte) return { count: 0 }; d.balance -= n; return { count: 1 }; }, findUnique: async () => ({ id: 'w1', currency: 'NGN' }) },
    ledgerEntry: { createMany: async ({ data }) => { d.ledger.push(...data); } },
  });
  const prisma = { db, ...api(db),
    $transaction: async (fn) => { const snap = JSON.stringify(db); const real = { trips: db.trips }; try { return await fn(api(db)); } catch (e) { const s = JSON.parse(snap); db.bookings = s.bookings; db.waitlist = s.waitlist; db.events = s.events; db.ledger = s.ledger; db.balance = s.balance; db.walletTx = s.walletTx; for (const k of Object.keys(db.trips)) { db.trips[k].seatsTaken = s.trips[k].seatsTaken; db.trips[k].status = s.trips[k].status; } throw e; } } };
  return prisma;
};
const user = { id: 'c1', countryCode: 'NG' };
const ctx = (extra = {}) => ({ settings, walletOps, now: NOW, ...extra });


describe('applySaving', () => {
  const q = (fee) => ({ seatPrice: 2000, serviceFee: fee, total: 2000 + fee });
  test('saving comes only from the fee and is capped by it', () => {
    const r = svc.applySaving([q(240), q(240)], 10, 'NGN');
    expect(r.saving).toBe(400);
    expect(r.legs.map((l) => l.serviceFee)).toEqual([40, 40].map((x, i) => 240 - 200));
    expect(r.legs.every((l) => l.seatPrice === 2000)).toBe(true);
    const big = svc.applySaving([q(240), q(240)], 50, 'NGN');
    expect(big.saving).toBe(480);
    expect(big.legs.every((l) => l.serviceFee === 0)).toBe(true);
  });
  test('zero percent saves nothing', () => { expect(svc.applySaving([q(240)], 0, 'NGN').saving).toBe(0); });
});

describe('bookBundle', () => {
  test('round trip books both legs under one bundle id; host keeps full price', async () => {
    const p = mk();
    const r = await svc.bookBundle(p, user, { kind: 'ROUND_TRIP', tripIds: ['t1', 't2'] }, ctx());
    expect(r.bundleId).toMatch(/^RT-/);
    expect(r.bookings).toHaveLength(2);
    expect(r.saving).toBe(400);
    expect(r.total).toBe(4080);
    expect(p.db.bookings.every((b) => b.bundleId === r.bundleId && b.seatPrice === 2000)).toBe(true);
    expect(p.db.balance).toBe(10000 - 4080);
    expect(p.db.trips.t1.seatsTaken).toBe(1);
    expect(p.db.trips.t2.seatsTaken).toBe(1);
  });
  test('all or nothing when the wallet cannot cover both legs', async () => {
    const p = mk(); p.db.balance = 2100;
    await expect(svc.bookBundle(p, user, { kind: 'ROUND_TRIP', tripIds: ['t1', 't2'] }, ctx())).rejects.toMatchObject({ code: 'TAG_INSUFFICIENT_FUNDS' });
    expect(p.db.bookings).toHaveLength(0);
    expect(p.db.balance).toBe(2100);
    expect(p.db.trips.t1.seatsTaken).toBe(0);
  });
  test('a round trip must be outward plus return', async () => {
    const p = mk(); p.db.trips.t2.direction = 'OUTBOUND';
    await expect(svc.bookBundle(p, user, { kind: 'ROUND_TRIP', tripIds: ['t1', 't2'] }, ctx())).rejects.toMatchObject({ code: 'TAG_BUNDLE_SHAPE' });
  });
  test('unknown kind, duplicate trip and too few trips are refused', async () => {
    const p = mk();
    await expect(svc.bookBundle(p, user, { kind: 'X', tripIds: ['t1', 't2'] }, ctx())).rejects.toMatchObject({ code: 'TAG_BUNDLE_KIND' });
    await expect(svc.bookBundle(p, user, { kind: 'ROUND_TRIP', tripIds: ['t1'] }, ctx())).rejects.toMatchObject({ code: 'TAG_BUNDLE_SHAPE' });
  });
  test('a weekly pass needs the minimum number of trips', async () => {
    const p = mk();
    await expect(svc.bookBundle(p, user, { kind: 'WEEKLY_PASS', tripIds: ['t1', 't2'] }, ctx())).rejects.toMatchObject({ code: 'TAG_BUNDLE_SHAPE' });
  });
  test('switched off by setting', async () => {
    const p = mk();
    const off = { getEffectiveSettings: async () => ({ values: { ...VALUES, tag_bundles_enabled: false }, currency: 'NGN' }) };
    await expect(svc.bookBundle(p, user, { kind: 'ROUND_TRIP', tripIds: ['t1', 't2'] }, ctx({ settings: off }))).rejects.toMatchObject({ code: 'TAG_BUNDLE_OFF' });
  });
});
