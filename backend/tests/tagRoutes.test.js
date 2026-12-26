jest.mock('../src/lib/prisma', () => ({}));
const pricing = require('../src/services/tagAlong/tagPricing');
const gen = require('../src/services/tagAlong/tagGenerator');
const svc = require('../src/services/tagAlong/tagRoute.service');

const VALUES = { tag_max_price_per_km: 50, tag_min_price_per_km: 15, tag_min_seat_price: 300, tag_service_fee_percent: 12, tag_max_seats_per_car: 4, tag_booking_window_days: 14, tag_auto_approve_after_trips: 0, utc_offset_minutes: 60, tag_terms_required: false };
const settings = { getEffectiveSettings: async () => ({ values: VALUES, currency: 'NGN' }) };
const NOW = new Date('2026-12-28T05:00:00Z'); // Monday 06:00 Lagos

describe('tagPricing', () => {
  test('band comes from distance and per-km settings', () => {
    expect(pricing.priceBand({ distanceKm: 60, values: VALUES, currency: 'NGN' })).toEqual({ min: 900, max: 3000 });
  });
  test('short route: the absolute floor applies, and the cap wins if floor > cap', () => {
    expect(pricing.priceBand({ distanceKm: 10, values: VALUES, currency: 'NGN' })).toEqual({ min: 300, max: 500 });
    expect(pricing.priceBand({ distanceKm: 4, values: VALUES, currency: 'NGN' })).toEqual({ min: 200, max: 200 });
  });
  test('route overrides beat the country settings', () => {
    expect(pricing.priceBand({ distanceKm: 60, values: VALUES, currency: 'NGN', capOverride: 2000, floorOverride: 1000 })).toEqual({ min: 1000, max: 2000 });
  });
  test('checkSeatPrice', () => {
    const band = { min: 900, max: 3000 };
    expect(pricing.checkSeatPrice(1500, band).ok).toBe(true);
    expect(pricing.checkSeatPrice(3001, band).ok).toBe(false);
    expect(pricing.checkSeatPrice(100, band).ok).toBe(false);
    expect(pricing.checkSeatPrice('abc', band).ok).toBe(false);
  });
  test('quote, fee override and round trip', () => {
    expect(pricing.quoteSeat({ seatPrice: 2000, feePercent: 12, currency: 'NGN' })).toEqual({ seatPrice: 2000, serviceFee: 240, total: 2240, hostCommission: 0, hostNet: 2000 });
    expect(pricing.feePercentFor({ feePercentOverride: 5 }, VALUES)).toBe(5);
    expect(pricing.feePercentFor({ feePercentOverride: null }, VALUES)).toBe(12);
    expect(pricing.roundTripPrice({ outbound: 2000, ret: 2000, discountPercent: 10, currency: 'NGN' })).toBe(3600);
  });
});

describe('planTrips', () => {
  const route = { id: 'r1', hostId: 'h1', daysOfWeek: 31, outboundTime: '07:00', returnTime: '18:00', seats: 3, seatPrice: 2000, returnSeatPrice: null, currency: 'NGN', startsOn: new Date('2026-12-01'), endsOn: null };
  test('weekdays only, both legs, Lagos time converted to UTC', () => {
    const t = gen.planTrips(route, { now: NOW, windowDays: 7, utcOffsetMinutes: 60, feePercent: 12 });
    expect(t).toHaveLength(10); // Mon-Fri x 2
    expect(t[0].direction).toBe('OUTBOUND');
    expect(t[0].departAt.toISOString()).toBe('2026-12-28T06:00:00.000Z');
    expect(t[1].departAt.toISOString()).toBe('2026-12-28T17:00:00.000Z');
    expect(t[1].seatPrice).toBe(2000); // return price defaults to outbound
    expect(t.every((x) => x.feePercent === 12)).toBe(true);
  });
  test('departures already past are skipped', () => {
    const t = gen.planTrips(route, { now: new Date('2026-12-28T10:00:00Z'), windowDays: 1, utcOffsetMinutes: 60, feePercent: 12 });
    expect(t).toHaveLength(1); expect(t[0].direction).toBe('RETURN');
  });
  test('respects startsOn / endsOn and one-way routes', () => {
    const r = { ...route, returnTime: null, startsOn: new Date('2026-12-30'), endsOn: new Date('2026-12-31') };
    const t = gen.planTrips(r, { now: NOW, windowDays: 14, utcOffsetMinutes: 60, feePercent: 12 });
    expect(t.map((x) => x.tripDate.toISOString().slice(0, 10))).toEqual(['2026-12-30', '2026-12-31']);
  });
  test('generateForRoute creates with skipDuplicates', async () => {
    const calls = [];
    const prisma = { tagTrip: { createMany: async (a) => { calls.push(a); return { count: a.data.length }; } } };
    const n = await gen.generateForRoute(prisma, { ...route, countryCode: 'NG' }, { settings, now: NOW });
    expect(n).toBe(20); expect(calls[0].skipDuplicates).toBe(true);
  });
});

const pts = [{ label: 'Agbara Estate gate', lat: 6.5, lng: 3.1, offsetMinutes: 0 }];
const input = (o = {}) => ({ origin: { label: 'Agbara', lat: 6.5, lng: 3.1 }, destination: { label: 'CMS, Lagos Island', lat: 6.45, lng: 3.39 }, daysOfWeek: 31, outboundTime: '07:00', returnTime: '18:00', seats: 3, seatPrice: 1500, startsOn: '2026-12-28', pickupPoints: pts, ...o });
const opts = { maxSeats: 4, vehicleSeats: 3, today: '2026-12-28' };

describe('validateRouteInput', () => {
  test('accepts a good route', () => { const r = svc.validateRouteInput(input(), opts); expect(r.ok).toBe(true); expect(r.value.returnSeatPrice).toBe(1500); });
  test('collects field errors', () => {
    const r = svc.validateRouteInput(input({ daysOfWeek: 0, outboundTime: '7am', seats: 5, seatPrice: 0, pickupPoints: [], startsOn: '2026-12-01' }), opts);
    expect(r.ok).toBe(false);
    expect(Object.keys(r.errors)).toEqual(expect.arrayContaining(['daysOfWeek', 'outboundTime', 'seats', 'seatPrice', 'pickupPoints', 'startsOn']));
  });
  test('return must be an hour later; start and end cannot be the same place', () => {
    expect(svc.validateRouteInput(input({ returnTime: '07:30' }), opts).errors.returnTime).toBeTruthy();
    expect(svc.validateRouteInput(input({ destination: { label: 'Same', lat: 6.5, lng: 3.1 } }), opts).errors.destination).toBeTruthy();
  });
});

// Fake database
const fake = (over = {}) => {
  const db = { routes: [], pickups: [], trips: [], host: { id: 'h1', userId: 'u1', status: 'APPROVED', licenceExpiry: new Date('2030-01-01'), completedTrips: 0, vehicles: [{ id: 'v1', status: 'ACTIVE', seatsOffered: 3, plate: 'ABC', make: 'T', model: 'C', colour: 'S' }] }, ...over };
  const prisma = { db,
    tagHost: { findUnique: async ({ where }) => (where.userId === 'u1' || where.id === 'h1' ? db.host : null) },
    tagRoute: {
      count: async () => db.routes.filter((r) => ['PENDING_REVIEW', 'ACTIVE', 'PAUSED', 'DRAFT'].includes(r.status)).length,
      create: async ({ data }) => { const { pickupPoints, ...rest } = data; const r = { id: `r${db.routes.length + 1}`, createdAt: NOW, reviewedAt: null, ...rest, pickupPoints: pickupPoints.create.map((p, i) => ({ id: `p${i}`, ...p })), vehicle: db.host.vehicles[0] }; db.routes.push(r); return r; },
      findUnique: async ({ where }) => { const r = db.routes.find((x) => x.id === where.id); return r ? { ...r, host: db.host } : null; },
      update: async ({ where, data }) => { const r = db.routes.find((x) => x.id === where.id); const { pickupPoints, ...rest } = data; Object.assign(r, rest); if (pickupPoints) r.pickupPoints = pickupPoints.create.map((p, i) => ({ id: `n${i}`, ...p })); return { ...r }; },
      updateMany: async ({ where, data }) => { const r = db.routes.find((x) => x.id === where.id && x.status === where.status); if (!r) return { count: 0 }; Object.assign(r, data); return { count: 1 }; },
      findMany: async () => db.routes,
    },
    tagPickupPoint: { deleteMany: async () => ({ count: 1 }) },
    tagTrip: { findMany: async () => [], createMany: async ({ data }) => { db.trips.push(...data); return { count: data.length }; }, deleteMany: async () => { db.pruned = (db.pruned || 0) + 1; return { count: 0 }; } },
  };
  return prisma;
};
const user = { id: 'u1', countryCode: 'NG' };
const ctx = { settings, distance: async () => 60, now: NOW };

describe('createRoute', () => {
  test('goes to review, no trips yet', async () => {
    const p = fake(); const r = await svc.createRoute(p, user, input(), ctx);
    expect(r.status).toBe('PENDING_REVIEW'); expect(p.db.trips).toHaveLength(0); expect(r.distanceKm).toBe(60);
  });
  test('price outside the band is refused with the band', async () => {
    await expect(svc.createRoute(fake(), user, input({ seatPrice: 9000 }), ctx)).rejects.toMatchObject({ code: 'TAG_PRICE_OUT_OF_BAND', details: { band: { min: 900, max: 3000 } } });
  });
  test('needs an approved host and respects the open-route limit', async () => {
    await expect(svc.createRoute(fake({ host: { id: 'h1', userId: 'u1', status: 'PENDING', vehicles: [] } }), user, input(), ctx)).rejects.toMatchObject({ code: 'TAG_NOT_APPROVED' });
    const p = fake(); p.db.routes = [1, 2, 3, 4].map((i) => ({ id: `x${i}`, status: 'ACTIVE' }));
    await expect(svc.createRoute(p, user, input(), ctx)).rejects.toMatchObject({ code: 'TAG_ROUTE_LIMIT' });
  });
  test('trusted hosts are approved automatically and get trips', async () => {
    const s = { getEffectiveSettings: async () => ({ values: { ...VALUES, tag_auto_approve_after_trips: 5 }, currency: 'NGN' }) };
    const p = fake(); p.db.host.completedTrips = 6;
    const r = await svc.createRoute(p, user, input(), { ...ctx, settings: s });
    expect(r.status).toBe('ACTIVE'); expect(p.db.trips.length).toBeGreaterThan(0);
  });
});

describe('review and status', () => {
  const pending = async () => { const p = fake(); const r = await svc.createRoute(p, user, input(), ctx); return { p, id: r.id }; };
  test('approve makes it active and generates trips; notifies the host', async () => {
    const { p, id } = await pending(); const notify = jest.fn().mockResolvedValue(); const audit = jest.fn();
    const out = await svc.review(p, { routeId: id, action: 'approve', admin: { id: 'a1' }, notify, audit, settings, now: NOW });
    expect(out.status).toBe('ACTIVE'); expect(p.db.trips.length).toBeGreaterThan(0); expect(notify).toHaveBeenCalled(); expect(audit).toHaveBeenCalled();
  });
  test('reject needs a note and the host can edit it back into review', async () => {
    const { p, id } = await pending();
    await expect(svc.review(p, { routeId: id, action: 'reject', admin: { id: 'a1' }, note: 'no', settings })).rejects.toMatchObject({ code: 'TAG_REASON_REQUIRED' });
    await svc.review(p, { routeId: id, action: 'reject', admin: { id: 'a1' }, note: 'Please add a pickup point near the gate.', settings });
    expect(p.db.routes[0].status).toBe('REJECTED');
    const u = await svc.updateRoute(p, user, id, { seatPrice: 1600 }, { settings, now: NOW });
    expect(u.status).toBe('PENDING_REVIEW');
  });
  test('a second reviewer cannot decide the same route again', async () => {
    const { p, id } = await pending();
    await svc.review(p, { routeId: id, action: 'approve', admin: { id: 'a1' }, settings, now: NOW });
    await expect(svc.review(p, { routeId: id, action: 'approve', admin: { id: 'a2' }, settings, now: NOW })).rejects.toMatchObject({ code: 'TAG_BAD_STATE' });
  });
  test('pause, resume, close and bad transitions', async () => {
    const { p, id } = await pending();
    await expect(svc.hostChange(p, user, id, 'pause', { settings })).rejects.toMatchObject({ code: 'TAG_BAD_STATE' }); // not active yet
    await svc.review(p, { routeId: id, action: 'approve', admin: { id: 'a1' }, settings, now: NOW });
    expect((await svc.hostChange(p, user, id, 'pause', { settings, now: NOW })).status).toBe('PAUSED');
    expect(p.db.pruned).toBeGreaterThan(0);
    expect((await svc.hostChange(p, user, id, 'resume', { settings, now: NOW })).status).toBe('ACTIVE');
    expect((await svc.hostChange(p, user, id, 'close', { settings, now: NOW })).status).toBe('CLOSED');
  });
  test('another host cannot touch the route', async () => {
    const { p, id } = await pending();
    await expect(svc.hostChange(p, { id: 'u9' }, id, 'close', { settings })).rejects.toMatchObject({ code: 'TAG_NOT_FOUND' });
  });
  test('edit re-checks the price against route overrides', async () => {
    const { p, id } = await pending();
    await svc.setOverrides(p, { routeId: id, admin: { id: 'a1' }, body: { priceCapOverride: 1200 } });
    await expect(svc.updateRoute(p, user, id, { seatPrice: 1500 }, { settings, now: NOW })).rejects.toMatchObject({ code: 'TAG_PRICE_OUT_OF_BAND' });
  });
  test('an override on a live route rebuilds unbooked trips with the new fee', async () => {
    const { p, id } = await pending();
    await svc.review(p, { routeId: id, action: 'approve', admin: { id: 'a1' }, settings, now: NOW });
    p.db.trips.length = 0;
    await svc.setOverrides(p, { routeId: id, admin: { id: 'a1' }, body: { feePercentOverride: 5 }, settings, now: NOW });
    expect(p.db.pruned).toBeGreaterThan(0);
    expect(p.db.trips.length).toBeGreaterThan(0); expect(p.db.trips.every((t) => Number(t.feePercent) === 5)).toBe(true);
  });
  test('override values are validated', async () => {
    const { p, id } = await pending();
    await expect(svc.setOverrides(p, { routeId: id, admin: { id: 'a1' }, body: { feePercentOverride: 90 } })).rejects.toMatchObject({ code: 'TAG_BAD_VALUE' });
    await expect(svc.setOverrides(p, { routeId: id, admin: { id: 'a1' }, body: { priceCapOverride: 100, priceFloorOverride: 500 } })).rejects.toMatchObject({ code: 'TAG_BAD_VALUE' });
    expect((await svc.setOverrides(p, { routeId: id, admin: { id: 'a1' }, body: { feePercentOverride: 5 } })).feePercentOverride).toBe(5);
  });
});
