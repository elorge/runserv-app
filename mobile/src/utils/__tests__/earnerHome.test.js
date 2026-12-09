const h = require('../earnerHome');
const { markOnlineNow, markOffline, readOnlineSince } = require('../../services/onlineSince');

describe('greeting', () => {
  it('follows the hour', () => {
    const at = (hr) => h.greetingKey(new Date(2026, 11, 7, hr, 0));
    expect([at(0), at(11), at(12), at(16), at(17), at(23)]).toEqual(['morning', 'morning', 'afternoon', 'afternoon', 'evening', 'evening']);
  });
});

describe("today's earnings, and fleet trips that are NOT the driver's money", () => {
  const ride = (o) => ({ id: Math.random().toString(), grossFare: 3000, paidToFleet: false, ...o });
  it('own trips: show net earnings', () => {
    const s = h.summarizeToday({ netEarnings: '28500.00', totalRides: 6, fleetTrips: 0, rides: [ride(), ride()] }, h.ROLE_DRIVER);
    expect(s).toMatchObject({ mode: 'own', trips: 6, ownEarnings: 28500, fleetTrips: 0 });
  });
  it('every trip on a fleet vehicle: say "paid to your fleet" with the gross, never ₦0 earnings', () => {
    const s = h.summarizeToday({ netEarnings: '0.00', totalRides: 2, fleetTrips: 2, rides: [ride({ paidToFleet: true, grossFare: 4000 }), ride({ paidToFleet: true, grossFare: 2500 })] }, h.ROLE_DRIVER);
    expect(s).toMatchObject({ mode: 'fleet', trips: 2, fleetTrips: 2, fleetGross: 6500, ownEarnings: 0 });
  });
  it('some of each: earnings plus a fleet note', () => {
    const s = h.summarizeToday({ netEarnings: '1800.00', totalRides: 3, fleetTrips: 1, rides: [ride(), ride(), ride({ paidToFleet: true })] }, h.ROLE_DRIVER);
    expect(s).toMatchObject({ mode: 'mixed', trips: 3, fleetTrips: 1, ownEarnings: 1800 });
  });
  it('couriers use the delivery fields', () => {
    const s = h.summarizeToday({ netEarnings: '0', totalDeliveries: 1, fleetDeliveries: 1, deliveries: [{ paidToFleet: true, grossFee: '1500' }] }, h.ROLE_COURIER);
    expect(s).toMatchObject({ mode: 'fleet', trips: 1, fleetGross: 1500 });
  });
  it('no data yet is a calm zero', () => {
    expect(h.summarizeToday(undefined, h.ROLE_DRIVER)).toMatchObject({ mode: 'own', trips: 0, ownEarnings: 0 });
    expect(h.summarizeToday({ netEarnings: 'oops' }, h.ROLE_COURIER)).toMatchObject({ ownEarnings: 0, trips: 0 });
  });
});

describe('request cards', () => {
  it('reads a ride or delivery, from a socket payload or a database row', () => {
    expect(h.normalizeRequest('ride', { rideId: 'r1', pickupAddress: 'Ikeja City Mall', dropoffAddress: 'Maryland', distance: 4.2, estimatedFare: 3800, targeted: true }))
      .toEqual({ id: 'r1', kind: 'ride', pickup: 'Ikeja City Mall', dropoff: 'Maryland', distanceKm: 4.2, amount: 3800, targeted: true });
    expect(h.normalizeRequest('delivery', { id: 'd1', estimatedFee: '1200', distance: 0 }))
      .toMatchObject({ id: 'd1', kind: 'delivery', pickup: '—', distanceKm: null, amount: 1200, targeted: false });
  });
  it('drops anything without an id', () => {
    expect(h.normalizeRequest('ride', {})).toBeNull(); expect(h.normalizeRequest('ride', null)).toBeNull();
  });
  it('merging never duplicates, puts new first, and caps the list', () => {
    const a = { id: 'a' }, b = { id: 'b' }, c = { id: 'c' };
    expect(h.mergeRequests([a, b], [c, a]).map((r) => r.id)).toEqual(['c', 'a', 'b']);
    expect(h.mergeRequests([], Array.from({ length: 30 }, (_, i) => ({ id: String(i) }))).length).toBe(10);
  });
});

describe('numbers shown on the home', () => {
  it('formats rating and acceptance, with a dash when there is nothing real to show', () => {
    expect(h.formatRating('4.90')).toBe('4.9'); expect(h.formatRating(0)).toBe('—'); expect(h.formatRating(undefined)).toBe('—');
    expect(h.formatPercent('92.00')).toBe('92%'); expect(h.formatPercent('92.46')).toBe('92.5%'); expect(h.formatPercent(null)).toBe('—'); expect(h.formatPercent(140)).toBe('100%');
  });
  it('a clock time for "Online since"', () => {
    expect(h.formatClock(new Date(2026, 11, 7, 14, 10).getTime(), 'en-US')).toMatch(/2:10/);
    expect(h.formatClock('nonsense')).toBeNull();
  });
});

describe('Online since', () => {
  const now = new Date(2026, 11, 7, 18, 0).getTime();
  it('only trusts a recent time from this phone', () => {
    expect(h.validOnlineSince(now - 3600e3, now)).toBe(now - 3600e3);
    expect(h.validOnlineSince(now - 25 * 3600e3, now)).toBeNull();
    expect(h.validOnlineSince(now + 10 * 3600e3, now)).toBeNull();
    expect(h.validOnlineSince('abc', now)).toBeNull(); expect(h.validOnlineSince(null, now)).toBeNull();
  });
  it('is remembered per person and cleared when they go offline', async () => {
    const t = Date.now() - 1000;
    await markOnlineNow('u1', t);
    expect(await readOnlineSince('u1')).toBe(t);
    expect(await readOnlineSince('u2')).toBeNull();
    await markOffline('u1');
    expect(await readOnlineSince('u1')).toBeNull();
  });
});
