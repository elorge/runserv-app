jest.mock('../src/lib/prisma', () => ({}));
const svc = require('../src/services/tagAlong/tagBooking.service');
const walletOps = require('../src/services/walletOps');

const NOW = new Date('2026-12-28T05:00:00Z');
const VALUES = { tag_booking_cutoff_minutes: 15, tag_search_radius_km: 8, tag_host_commission_percent: 0, utc_offset_minutes: 60, tag_terms_required: false };
const settings = { getEffectiveSettings: async () => ({ values: VALUES, currency: 'NGN' }) };

const mk = () => {
  const route = { stops: [{ id: 's1', label: 'Sagamu', lat: 6.48, lng: 3.25, sortOrder: 0, priceFraction: 0.6 }], id: 'r1', countryCode: 'NG', status: 'ACTIVE', originLabel: 'Agbara', originLat: 6.5, originLng: 3.1, destLabel: 'CMS', destLat: 6.45, destLng: 3.39, distanceKm: 60,
    pickupPoints: [{ id: 'p1', label: 'Gate', lat: 6.5, lng: 3.1, sortOrder: 0, offsetMinutes: 0 }, { id: 'p2', label: 'Mile 2', lat: 6.55, lng: 3.12, sortOrder: 1, offsetMinutes: 10 }],
    vehicle: { make: 'Toyota', model: 'Corolla', colour: 'Silver', plate: 'ABC123DE' } };
  const host = { id: 'h1', userId: 'host1', status: 'APPROVED', ratingAvg: 4.8, ratingCount: 10, completedTrips: 12, user: { firstName: 'Ade', lastName: 'Bello' } };
  const db = {
    users: { c1: { id: 'c1', phoneVerifiedAt: new Date(), isSuspended: false, countryCode: 'NG', firstName: 'Chi' }, host1: { id: 'host1', phoneVerifiedAt: new Date(), countryCode: 'NG', firstName: 'Ade' } },
    trips: { t1: { id: 't1', routeId: 'r1', hostId: 'h1', direction: 'OUTBOUND', departAt: new Date('2026-12-28T06:00:00Z'), seats: 2, seatsTaken: 0, seatPrice: 2000, currency: 'NGN', feePercent: 12, status: 'SCHEDULED', route, host },
             t2: { id: 't2', routeId: 'r1', hostId: 'h1', direction: 'RETURN', departAt: new Date('2026-12-28T17:00:00Z'), seats: 2, seatsTaken: 2, seatPrice: 2000, currency: 'NGN', feePercent: 12, status: 'FULL', route, host } },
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
      findFirst: async ({ where }) => d.bookings.find((b) => b.tripId === where.tripId && b.commuterId === where.commuterId && where.status.in.includes(b.status)) || null,
      create: async ({ data }) => { const b = { createdAt: NOW, ...data }; d.bookings.push(b); return { ...b, pickupPoint: null }; },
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


const routes = require('../src/services/tagAlong/tagRoute.service');

describe('stops: booking and search', () => {
  test('a rider going to a stop pays the part price and the booking remembers the stop', async () => {
    const p = mk();
    const b = await svc.book(p, user, 't1', { pickupPointId: 'p1', stopId: 's1' }, ctx());
    expect(b.seatPrice).toBe(1200);
    expect(b.serviceFee).toBe(144);
    expect(b.total).toBe(1344);
    expect(p.db.bookings[0].stopId).toBe('s1');
    expect(p.db.balance).toBe(10000 - 1344);
    expect(b.dropOff).toBeDefined();
  });
  test('no stop means the full price to the destination', async () => {
    const p = mk();
    const b = await svc.book(p, user, 't1', { pickupPointId: 'p1' }, ctx());
    expect(b.seatPrice).toBe(2000);
    expect(p.db.bookings[0].stopId).toBeUndefined();
  });
  test('an unknown stop, or a stop on a return trip, is refused', async () => {
    const p = mk();
    await expect(svc.book(p, user, 't1', { pickupPointId: 'p1', stopId: 'nope' }, ctx())).rejects.toMatchObject({ code: 'TAG_BAD_STOP' });
    p.db.trips.t2.seatsTaken = 0; p.db.trips.t2.status = 'SCHEDULED';
    await expect(svc.book(p, user, 't2', { stopId: 's1' }, ctx())).rejects.toMatchObject({ code: 'TAG_BAD_STOP' });
  });
  test('search finds a trip by its stop and shows the part price', async () => {
    const p = mk();
    const r = await svc.search(p, user, { originLat: 6.51, originLng: 3.11, destLat: 6.481, destLng: 3.251, date: '2026-12-28' }, { settings, now: NOW });
    expect(r).toHaveLength(1);
    expect(r[0]).toMatchObject({ matchStopId: 's1', seatPrice: 1200, total: 1344 });
    expect(r[0].to.label).toBe('Sagamu');
    expect(r[0].stops).toHaveLength(1);
  });
  test('search for the real destination keeps the full price', async () => {
    const p = mk();
    const r = await svc.search(p, user, { originLat: 6.51, originLng: 3.11, destLat: 6.46, destLng: 3.38, date: '2026-12-28' }, { settings, now: NOW });
    expect(r[0]).toMatchObject({ matchStopId: null, seatPrice: 2000 });
  });
});

describe('stops: route validation', () => {
  const base = { origin: { label: 'Agbara', lat: 6.5, lng: 3.1 }, destination: { label: 'CMS', lat: 6.45, lng: 3.39 }, daysOfWeek: 31, outboundTime: '07:00', returnTime: null, seats: 3, seatPrice: 2000, pickupPoints: [{ label: 'Gate', lat: 6.5, lng: 3.1 }], startsOn: '2027-01-05' };
  const check = (stops) => routes.validateRouteInput({ ...base, stops }, { today: '2027-01-01' });
  test('a good stop passes and is stored as a fraction', () => {
    const r = check([{ label: 'Sagamu', lat: 6.48, lng: 3.25, pricePercent: 60 }]);
    expect(r.ok).toBe(true);
    expect(r.value.stops[0]).toMatchObject({ label: 'Sagamu', priceFraction: 0.6, sortOrder: 0 });
  });
  test('no stops is fine', () => { expect(check(undefined).value.stops).toEqual([]); });
  test('too many, too cheap, too dear, at an end, or in the wrong order', () => {
    const s = (n, pct) => ({ label: 'S' + n, lat: 6.5 - n * 0.01, lng: 3.1 + n * 0.05, pricePercent: pct });
    expect(check([s(1, 20), s(2, 50)]).errors.stops).toMatch(/30%/);
    expect(check([s(1, 99)]).errors.stops).toMatch(/95%/);
    expect(check([s(1, 40), s(2, 50), s(3, 60), s(4, 70)]).errors.stops).toMatch(/up to 3/);
    expect(check([{ label: 'Same', lat: 6.5, lng: 3.1, pricePercent: 50 }]).errors.stops).toMatch(/between/);
    expect(check([{ label: 'Past', lat: 6.4, lng: 3.6, pricePercent: 50 }]).errors.stops).toMatch(/between/);
    expect(check([s(1, 60), s(2, 50)]).errors.stops).toMatch(/cost more/);
  });
});
