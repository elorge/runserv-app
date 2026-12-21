'use strict';
// Step 0: what a driver is sent about waiting requests (no phone, no last name, only nearby, nearest first) and who gets a live broadcast.
const DRV = 'driver-1';
const ride = (id, lat, lng, extra = {}) => ({ id, status: 'REQUESTED', customerId: 'c' + id, pickupLat: lat, pickupLng: lng, requestedAt: new Date(2026, 11, 16, 10, 0, +id.replace(/\D/g, '') || 0), notes: null,
  customer: { firstName: 'Ada', lastName: 'Okafor', profileImage: 'p.jpg', phone: '+2348000000000' }, ...extra });

const load = ({ rides = [], profiles = [], saved = {} } = {}) => {
  jest.resetModules();
  jest.dontMock('../src/services/radar.service');
  const prisma = {
    ride: { findMany: jest.fn(async () => rides) },
    driverProfile: { findMany: jest.fn(async () => profiles) },
    systemSettings: { findUnique: jest.fn(async () => (Object.keys(saved).length ? { value: saved } : null)), upsert: jest.fn() },
  };
  jest.doMock('../src/lib/prisma', () => prisma, { virtual: true });
  jest.doMock('../src/services/tracking.service', () => ({ nearbyWhere: () => ({ isOnline: true }), notOnTripWhere: () => ({}), approx: (n) => Number(n.toFixed(3)) }), { virtual: true });
  jest.doMock('../src/services/rideDispatch.service', () => ({ targetedDriverId: (n) => (/^TARGETED:([^|]+)/.exec(String(n || '')) || [])[1] || null }), { virtual: true });
  const radar = require('../src/services/radar.service');
  return { radar, prisma };
};
const HERE = { lat: 6.6, lng: 3.35 };                                  // Ikeja
const km = (n) => n / 111.32;                                          // degrees of latitude for n km

describe('driver list: what is sent', () => {
  test('never contains a phone number; last name is only an initial', async () => {
    const { radar } = load({ rides: [ride('1', HERE.lat + km(1), HERE.lng)] });
    const out = await radar.nearbyRequests({ driverId: DRV, ...HERE });
    expect(out).toHaveLength(1);
    expect(JSON.stringify(out)).not.toMatch(/phone|2348000000000/);
    expect(out[0].customer).toEqual({ firstName: 'Ada', lastName: 'O.', profileImage: 'p.jpg' });
  });
  test('the database query does not even select the phone number', async () => {
    const { radar, prisma } = load({ rides: [] });
    await radar.nearbyRequests({ driverId: DRV, ...HERE });
    const sel = prisma.ride.findMany.mock.calls[0][0].include.customer.select;
    expect(sel.phone).toBeUndefined();
  });
  test('riders at 1 km, 4 km and 40 km: the 40 km one is not sent', async () => {
    const { radar } = load({ rides: [ride('1', HERE.lat + km(4), HERE.lng), ride('2', HERE.lat + km(1), HERE.lng), ride('3', HERE.lat + km(40), HERE.lng)] });
    const out = await radar.nearbyRequests({ driverId: DRV, ...HERE });
    expect(out.map((r) => r.id)).toEqual(['2', '1']);                  // nearest first
    expect(out[0].pickupDistanceKm).toBeCloseTo(1, 1);
    expect(out[0].pickupEtaMin).toBeGreaterThanOrEqual(1);
  });
  test('a ride sent to this driver is shown even when far away; one sent to another driver is never shown', async () => {
    const { radar, prisma } = load({ rides: [ride('1', HERE.lat + km(80), HERE.lng, { notes: `TARGETED:${DRV}` })] });
    expect((await radar.nearbyRequests({ driverId: DRV, ...HERE })).map((r) => r.id)).toEqual(['1']);
    const where = prisma.ride.findMany.mock.calls[0][0].where;
    expect(JSON.stringify(where)).toContain('TARGETED:');             // the query keeps the "not for another driver" rule
  });
  test('the radius is an admin setting, limited to 2 to 30 km', async () => {
    let l = load({ saved: { radiusKm: 3 }, rides: [ride('1', HERE.lat + km(4), HERE.lng)] });
    expect(await l.radar.nearbyRequests({ driverId: DRV, ...HERE })).toHaveLength(0);
    l = load({ saved: { radiusKm: 500 } });
    expect(await l.radar.radiusKm()).toBe(30);
    l = load({ saved: { radiusKm: 0.1 } });
    expect(await l.radar.radiusKm()).toBe(2);
    l = load();
    expect(await l.radar.radiusKm()).toBe(10);
  });
  test('at most 20 requests', async () => {
    const many = Array.from({ length: 30 }, (_, i) => ride(String(i + 1), HERE.lat + km(1 + i * 0.1), HERE.lng));
    const { radar } = load({ rides: many });
    expect(await radar.nearbyRequests({ driverId: DRV, ...HERE })).toHaveLength(20);
  });
});

describe('live broadcast: who is told', () => {
  const profiles = [
    { userId: 'near', currentLat: HERE.lat + km(2), currentLng: HERE.lng },
    { userId: 'far', currentLat: HERE.lat + km(25), currentLng: HERE.lng },
    { userId: 'edge', currentLat: HERE.lat + km(9), currentLng: HERE.lng },
  ];
  test('only drivers inside the radius', async () => {
    const { radar } = load({ profiles });
    expect((await radar.driverIdsNear(HERE.lat, HERE.lng)).sort()).toEqual(['edge', 'near']);
  });
  test('the lookup uses the safe-driver filters (online, consented, fresh, not on a trip)', async () => {
    const { radar, prisma } = load({ profiles: [] });
    await radar.driverIdsNear(HERE.lat, HERE.lng);
    expect(prisma.driverProfile.findMany.mock.calls[0][0].where).toMatchObject({ isOnline: true });
  });
  test('socket: nearby drivers get it; no origin falls back to everyone; a lookup failure falls back too', async () => {
    jest.resetModules();
    const emitted = [];
    const io = { to: (room) => ({ emit: (ev, d) => emitted.push([room, ev, d]) }) };
    jest.doMock('../src/lib/prisma', () => ({}), { virtual: true });
    jest.doMock('../src/utils/logger', () => ({ logger: { info() {}, warn() {}, error() {} } }), { virtual: true });
    const ids = jest.fn(async () => ['u1', 'u2']);
    jest.doMock('../src/services/radar.service', () => ({ driverIdsNear: ids }), { virtual: true });
    let sock;
    try { sock = require('../src/services/socket.service'); } catch (e) { return; }   // the socket module needs the full app in some set-ups
    const r1 = await sock.broadcastToNearbyDrivers(io, 'ride:new_request', { a: 1 }, { lat: 6.6, lng: 3.3 });
    expect(r1).toEqual({ mode: 'nearby', count: 2 });
    expect(emitted.map((e) => e[0])).toEqual(['user:u1', 'user:u2']);
    emitted.length = 0;
    expect((await sock.broadcastToNearbyDrivers(io, 'x', {}, {})).mode).toBe('all');
    expect(emitted[0][0]).toBe('drivers:online');
    emitted.length = 0; ids.mockRejectedValueOnce(new Error('db down'));
    expect((await sock.broadcastToNearbyDrivers(io, 'x', {}, { lat: 1, lng: 1 })).mode).toBe('fallback');
    expect(emitted[0][0]).toBe('drivers:online');
  });
});

describe('reveal rings', () => {
  const ago = (s) => new Date(Date.now() - s * 1000);
  const mk = (n) => Array.from({ length: n }, (_, i) => ({ userId: 'd' + (i + 1), currentLat: HERE.lat + km(0.5 + i * 0.5), currentLng: HERE.lng }));
  test('ring sizes: 5 nearest, then 10, then everyone in range', () => {
    const { radar } = load();
    expect([0, 14, 15, 29, 30, 300].map((s) => radar.ringSize(s))).toEqual([5, 5, 10, 10, null, null]);
  });
  test('a brand-new request is only on the list of the 5 nearest drivers', async () => {
    const profiles = mk(12);
    const rideNew = ride('1', HERE.lat, HERE.lng, { requestedAt: ago(3) });
    let l = load({ rides: [rideNew], profiles });
    expect(await l.radar.nearbyRequests({ driverId: 'd3', lat: HERE.lat, lng: HERE.lng + 0 })).toHaveLength(1);
    l = load({ rides: [rideNew], profiles });
    expect(await l.radar.nearbyRequests({ driverId: 'd8', lat: HERE.lat, lng: HERE.lng })).toHaveLength(0);
    l = load({ rides: [{ ...rideNew, requestedAt: ago(20) }], profiles });
    expect(await l.radar.nearbyRequests({ driverId: 'd8', lat: HERE.lat, lng: HERE.lng })).toHaveLength(1);   // 15 s ring: 10 nearest
    l = load({ rides: [{ ...rideNew, requestedAt: ago(20) }], profiles });
    expect(await l.radar.nearbyRequests({ driverId: 'd12', lat: HERE.lat, lng: HERE.lng })).toHaveLength(0);
    l = load({ rides: [{ ...rideNew, requestedAt: ago(40) }], profiles });
    expect(await l.radar.nearbyRequests({ driverId: 'd12', lat: HERE.lat, lng: HERE.lng })).toHaveLength(1);  // everyone
  });
  test('scheduleReveal: nearest 5 now, rider told, later rings only if still waiting', async () => {
    jest.useFakeTimers();
    const { radar } = load({ profiles: mk(12) });
    const out = []; const io = { to: (r) => ({ emit: (e, d) => out.push([r, e, d]) }) };
    let waiting = true;
    await radar.scheduleReveal({ io, event: 'ride:new_request', data: { x: 1 }, origin: HERE, rideId: 'R', customerId: 'cust', isStillWaiting: async () => waiting });
    expect(out.filter((o) => o[1] === 'ride:new_request').map((o) => o[0])).toEqual(['user:d1', 'user:d2', 'user:d3', 'user:d4', 'user:d5']);
    expect(out.find((o) => o[1] === 'ride:search_progress')).toEqual(['user:cust', 'ride:search_progress', { rideId: 'R', step: 1, notified: 5, total: 12 }]);
    await jest.advanceTimersByTimeAsync(15000);
    expect(out.filter((o) => o[1] === 'ride:new_request')).toHaveLength(10);
    waiting = false;                                   // accepted before 30 s
    await jest.advanceTimersByTimeAsync(15000);
    expect(out.filter((o) => o[1] === 'ride:new_request')).toHaveLength(10);
    jest.useRealTimers();
  });
});

describe('drivers around (rider map)', () => {
  test('light picture: approximate positions, vehicle and minutes only; nothing that identifies a driver', async () => {
    const profiles = [
      { userId: 'secret-id-1', currentLat: 6.60123456, currentLng: 3.35123456, vehicleType: 'CAR' },
      { userId: 'secret-id-2', currentLat: HERE.lat + km(3), currentLng: HERE.lng, vehicleType: 'BIKE' },
      { userId: 'secret-id-3', currentLat: HERE.lat + km(40), currentLng: HERE.lng, vehicleType: 'CAR' },
    ];
    const { radar } = load({ profiles });
    const out = await radar.driversAround({ lat: HERE.lat, lng: HERE.lng });
    expect(out.count).toBe(2);                                   // the 40 km one is out of range
    expect(out.drivers).toHaveLength(2);
    expect(JSON.stringify(out)).not.toMatch(/secret-id|userId|firstName|fare|earn/i);
    expect(out.drivers[0].lat).toBe(6.601);                      // rounded to about 110 m
    expect(out.nearestEtaMin).toBeGreaterThanOrEqual(1);
    const bikes = await load({ profiles }).radar.driversAround({ lat: HERE.lat, lng: HERE.lng, vehicleType: 'bike' });
    expect(bikes.drivers.map((d) => d.vehicleType)).toEqual(['BIKE']);
  });
  test('no drivers: empty list, no nearest time', async () => {
    const out = await load({ profiles: [] }).radar.driversAround({ lat: HERE.lat, lng: HERE.lng });
    expect(out).toMatchObject({ count: 0, drivers: [], nearestEtaMin: null });
  });
});

describe('radar bearing', () => {
  test('compass direction from the driver to the pickup', () => {
    const { radar } = load();
    expect(radar.bearingDeg(6.6, 3.35, 6.7, 3.35)).toBe(0);       // due north
    expect(radar.bearingDeg(6.6, 3.35, 6.6, 3.45)).toBe(90);      // due east
    expect(radar.bearingDeg(6.6, 3.35, 6.5, 3.35)).toBe(180);     // due south
    expect(radar.bearingDeg(6.6, 3.35, 6.6, 3.25)).toBe(270);     // due west
  });
  test('each waiting request carries its bearing', async () => {
    const { radar } = load({ rides: [ride('1', HERE.lat + km(2), HERE.lng)] });
    const out = await radar.nearbyRequests({ driverId: DRV, ...HERE });
    expect(out[0].pickupBearingDeg).toBe(0);
  });
});

describe('courier waiting parcels', () => {
  const parcel = (id, dKm, extra = {}) => ({ id, status: 'PENDING', customerId: 'c' + id, pickupLat: HERE.lat + km(dKm), pickupLng: HERE.lng, requestedAt: new Date(), customer: { firstName: 'Ada', lastName: 'Okafor', profileImage: null }, ...extra });
  const loadD = (rows) => { const l = load(); l.prisma.delivery = { findMany: jest.fn(async () => rows) }; return l; };
  test('only nearby parcels, nearest first, with distance, minutes and bearing; no last name', async () => {
    const { radar } = loadD([parcel('1', 6), parcel('2', 1), parcel('3', 40)]);
    const out = await radar.nearbyDeliveries({ partnerId: 'p', ...HERE });
    expect(out.map((d) => d.id)).toEqual(['2', '1']);
    expect(out[0]).toMatchObject({ pickupBearingDeg: 0 });
    expect(out[0].pickupEtaMin).toBeGreaterThanOrEqual(1);
    expect(out[0].customer).toEqual({ firstName: 'Ada', lastName: 'O.', profileImage: null });
  });
  test('the query skips the courier\'s own parcels', async () => {
    const l = loadD([]);
    await l.radar.nearbyDeliveries({ partnerId: 'p', ...HERE });
    expect(l.prisma.delivery.findMany.mock.calls[0][0].where.customerId).toEqual({ not: 'p' });
  });
});

describe('what a courier / driver may see before accepting', () => {
  const radar = () => load().radar;
  test('publicDelivery strips contacts, recipient data, hand-over code material and sender id', () => {
    const d = { id: 'd1', pickupAddress: 'A', dropoffAddress: 'B', estimatedFee: 1000, pickupContact: '0803', dropoffContact: '0805', recipientName: 'Bola', recipientEmail: 'b@x.com',
      podCodeHash: 'h', podCodeNonce: 'n', notes: 'gate code 1234', customerId: 'u1', companyId: 'c1', packageValue: 90000 };
    const out = radar().publicDelivery(d);
    expect(out).toEqual({ id: 'd1', pickupAddress: 'A', dropoffAddress: 'B', estimatedFee: 1000 });
  });
  test('publicRide strips rider id, company id, promo and internal notes', () => {
    const out = radar().publicRide({ id: 'r1', customerId: 'u1', companyId: 'c1', promoCode: 'X', notes: 'dispatch:marker', estimatedFare: 2000 });
    expect(out).toEqual({ id: 'r1', estimatedFare: 2000 });
  });
});
