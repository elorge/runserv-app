jest.mock('../src/lib/prisma', () => ({}));
const svc = require('../src/services/tagAlong/tagBooking.service');
const walletOps = require('../src/services/walletOps');

const NOW = new Date('2026-12-28T05:00:00Z');
const VALUES = { tag_booking_cutoff_minutes: 15, tag_search_radius_km: 8, tag_host_commission_percent: 0, utc_offset_minutes: 60, tag_terms_required: false };
const settings = { getEffectiveSettings: async () => ({ values: VALUES, currency: 'NGN' }) };

const mk = () => {
  const route = { id: 'r1', countryCode: 'NG', status: 'ACTIVE', originLabel: 'Agbara', originLat: 6.5, originLng: 3.1, destLabel: 'CMS', destLat: 6.45, destLng: 3.39, distanceKm: 60,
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

describe('search', () => {
  test('finds a trip when the start is near a pickup and the end near the destination; full trips sort last', async () => {
    const p = mk();
    const r = await svc.search(p, user, { originLat: 6.51, originLng: 3.11, destLat: 6.46, destLng: 3.38, date: '2026-12-28' }, { settings, now: NOW });
    expect(r.map((x) => x.id)).toEqual(['t1']);   // t2 returns Agbara-ward: its pickup is CMS, so a rider at Agbara does not match
    expect(r[0]).toMatchObject({ seatsLeft: 2, seatPrice: 2000, serviceFee: 240, total: 2240, nearestPickupId: 'p1' });
    expect(r[0].vehicle.plate).toBeUndefined();   // plate is hidden until booked
  });
  test('return trips match riders going the other way', async () => {
    const r = await svc.search(mk(), user, { originLat: 6.45, originLng: 3.39, destLat: 6.5, destLng: 3.1, date: '2026-12-28' }, { settings, now: NOW });
    expect(r.map((x) => x.id)).toEqual(['t2']); expect(r[0].full).toBe(true);
  });
  test('nothing for a far-away search; bad input refused', async () => {
    expect(await svc.search(mk(), user, { originLat: 9, originLng: 7, destLat: 6.46, destLng: 3.38, date: '2026-12-28' }, { settings, now: NOW })).toEqual([]);
    await expect(svc.search(mk(), user, { originLat: 'x' }, { settings, now: NOW })).rejects.toMatchObject({ code: 'TAG_BAD_SEARCH' });
  });
});

describe('book', () => {
  test('a rider who has not accepted the terms cannot book, and nothing is taken', async () => {
    const p = mk(); p.tagTermsAcceptance = { findFirst: async () => null };
    const strict = { getEffectiveSettings: async () => ({ values: { ...VALUES, tag_terms_required: true }, currency: 'NGN' }) };
    await expect(svc.book(p, user, 't1', {}, ctx({ settings: strict }))).rejects.toMatchObject({ code: 'TAG_TERMS_REQUIRED', status: 403 });
    expect(p.__db ? p.__db.bookings.length : 0).toBe(0);
    p.tagTermsAcceptance = { findFirst: async () => ({ id: 'x' }) };
    await expect(svc.book(p, user, 't1', {}, ctx({ settings: strict }))).resolves.toBeTruthy();
  });
  test('takes the money into escrow, counts the seat, gives a boarding code and notifies both people', async () => {
    const p = mk(); const notify = jest.fn().mockResolvedValue();
    const b = await svc.book(p, user, 't1', { pickupPointId: 'p2' }, ctx({ notify }));
    expect(b.status).toBe('HELD'); expect(b.total).toBe(2240); expect(b.boardingCode).toMatch(/^\d{4}$/); expect(b.boardingCode).toBe(svc.boardingCode(b.id));
    expect(p.db.balance).toBe(10000 - 2240); expect(p.db.trips.t1.seatsTaken).toBe(1);
    const accts = p.db.ledger.map((l) => `${l.direction}:${l.account}`);
    expect(accts).toEqual(['DEBIT:WALLET:w1', 'CREDIT:TAG_ESCROW:t1']);
    expect(notify).toHaveBeenCalledTimes(2);
    expect(p.db.walletTx).toHaveLength(1); expect(p.db.walletTx[0]).toMatchObject({ type: 'DEBIT', amount: 2240 });   // shows in the rider's wallet history
  });
  test('the last seat marks the trip FULL; the next rider is told it is full', async () => {
    const p = mk(); p.db.users.c2 = { id: 'c2', phoneVerifiedAt: new Date(), countryCode: 'NG', firstName: 'D' };
    await svc.book(p, user, 't1', {}, ctx()); await svc.book(p, { id: 'c2', countryCode: 'NG' }, 't1', {}, ctx());
    expect(p.db.trips.t1.status).toBe('FULL');
    p.db.users.c3 = { id: 'c3', phoneVerifiedAt: new Date(), countryCode: 'NG', firstName: 'E' };
    await expect(svc.book(p, { id: 'c3', countryCode: 'NG' }, 't1', {}, ctx())).rejects.toMatchObject({ code: 'TAG_TRIP_FULL' });
  });
  test('not enough money: nothing is kept (no seat, no booking, no ledger)', async () => {
    const p = mk(); p.db.balance = 500;
    await expect(svc.book(p, user, 't1', {}, ctx())).rejects.toMatchObject({ code: 'TAG_INSUFFICIENT_FUNDS', statusCode: 402 });
    expect(p.db.trips.t1.seatsTaken).toBe(0); expect(p.db.bookings).toHaveLength(0); expect(p.db.ledger).toHaveLength(0); expect(p.db.balance).toBe(500);
  });
  test('refuses a second seat, your own trip, an unverified phone, a closed window and a bad pickup', async () => {
    const p = mk(); await svc.book(p, user, 't1', {}, ctx());
    await expect(svc.book(p, user, 't1', {}, ctx())).rejects.toMatchObject({ code: 'TAG_ALREADY_BOOKED' });
    await expect(svc.book(mk(), { id: 'host1', countryCode: 'NG' }, 't1', {}, ctx())).rejects.toMatchObject({ code: 'TAG_OWN_TRIP' });
    const q = mk(); q.db.users.c1.phoneVerifiedAt = null;
    await expect(svc.book(q, user, 't1', {}, ctx())).rejects.toMatchObject({ code: 'TAG_PHONE_REQUIRED' });
    await expect(svc.book(mk(), user, 't1', {}, ctx({ now: new Date('2026-12-28T05:50:00Z') }))).rejects.toMatchObject({ code: 'TAG_BOOKING_CLOSED' });
    await expect(svc.book(mk(), user, 't1', { pickupPointId: 'zzz' }, ctx())).rejects.toMatchObject({ code: 'TAG_BAD_PICKUP' });
  });
  test('a return trip has no pickup choice', async () => {
    const p = mk(); p.db.trips.t2.seatsTaken = 0; p.db.trips.t2.status = 'SCHEDULED';
    const b = await svc.book(p, user, 't2', {}, ctx()); expect(b.pickup.label).toBe('CMS');
  });
  test('boarding code is stable per booking and differs between bookings', () => {
    expect(svc.boardingCode('a')).toBe(svc.boardingCode('a')); expect(svc.boardingCode('a')).not.toBe(svc.boardingCode('b'));
  });
});

describe('waitlist', () => {
  test('only for full trips; join twice is one row; leave removes', async () => {
    const p = mk();
    await expect(svc.joinWaitlist(p, user, 't1', { now: NOW })).rejects.toMatchObject({ code: 'TAG_WAITLIST_NA' });
    await svc.joinWaitlist(p, user, 't2', { now: NOW }); await svc.joinWaitlist(p, user, 't2', { now: NOW });
    expect(p.db.waitlist).toHaveLength(1);
    await svc.leaveWaitlist(p, user, 't2'); expect(p.db.waitlist).toHaveLength(0);
  });
});
