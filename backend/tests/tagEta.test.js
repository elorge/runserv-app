jest.mock('../src/lib/prisma', () => ({}));
const eta = require('../src/services/tagAlong/tagEta');

const VALUES = { tag_alert_first_minutes: 30, tag_alert_second_minutes: 20, tag_fallback_speed_kmh: 30, tag_eta_traffic_factor: 1.3, tag_stop_minutes: 2 };
// ~1 km of latitude = 0.009 degrees. Pickup A is the first stop, B the second, both near (6.50, 3.10).
const A = { id: 'pa', label: 'Gate', lat: 6.5, lng: 3.1, sortOrder: 0 };
const B = { id: 'pb', label: 'Mile 2', lat: 6.54, lng: 3.12, sortOrder: 1 };
const trip = { id: 't1', direction: 'OUTBOUND', route: { destLabel: 'CMS', destLat: 6.45, destLng: 3.39 } };
const at = (km) => ({ lat: 6.5 - km * 0.009, lng: 3.1 });   // a spot `km` kilometres south of the Gate

// Routing fake: 40 km/h free flow by straight line, so the traffic factor is what the test sees.
const routing = { routeBetween: jest.fn(async (f, t) => { const km = require('../src/services/tagAlong/tagRoute.service').haversineKm({ lat: f.latitude, lng: f.longitude }, { lat: t.latitude, lng: t.longitude }) * 1.3; return { distanceM: km * 1000, durationS: (km / 40) * 3600 }; }) };

const mkBookings = () => ([
  { id: 'b1', commuterId: 'u1', status: 'HELD', arrivedAt: null, alert1SentAt: null, alert2SentAt: null, lastEtaMin: null, pickupPoint: A },
  { id: 'b2', commuterId: 'u2', status: 'HELD', arrivedAt: null, alert1SentAt: null, alert2SentAt: null, lastEtaMin: null, pickupPoint: B },
]);
const fakePrisma = (bookings) => ({ tagBooking: { updateMany: jest.fn(async ({ where, data }) => {
  const b = bookings.find((x) => x.id === where.id); if (!b) return { count: 0 };
  if (where.status && b.status !== where.status) return { count: 0 };
  if ('alert1SentAt' in where && b.alert1SentAt) return { count: 0 };
  if ('alert2SentAt' in where && b.alert2SentAt) return { count: 0 };
  Object.assign(b, data); return { count: 1 };
}) } });

describe('etaToPoint', () => {
  test('uses road routing with the traffic allowance', async () => {
    const r = await eta.etaToPoint({ from: at(10), to: A, values: VALUES, routing });
    // 10 km straight -> 13 km road -> 19.5 min free flow -> x1.3 = 25.35 -> 26
    expect(r).toMatchObject({ minutes: 26, source: 'road' }); expect(r.distanceKm).toBeCloseTo(13, 0);
  });
  test('falls back to a distance estimate when routing fails or is missing', async () => {
    const bad = { routeBetween: async () => { throw new Error('down'); } };
    const a = await eta.etaToPoint({ from: at(10), to: A, values: VALUES, routing: bad });
    expect(a.source).toBe('estimate'); expect(a.minutes).toBeGreaterThanOrEqual(26); expect(a.minutes).toBeLessThanOrEqual(27);   // 13 km at 30 km/h = 26 min
    expect((await eta.etaToPoint({ from: at(10), to: A, values: VALUES })).source).toBe('estimate');
  });
  test('far away: no routing call is spent', async () => {
    routing.routeBetween.mockClear();
    const r = await eta.etaToPoint({ from: at(60), to: A, values: VALUES, routing });
    expect(routing.routeBetween).not.toHaveBeenCalled(); expect(r.source).toBe('estimate'); expect(r.minutes).toBeGreaterThan(100);
  });
});

describe('evaluateAlerts: each rider is judged on their own pickup', () => {
  const run = async (bookings, pos, extra = {}) => {
    const notify = jest.fn().mockResolvedValue();
    const sent = await eta.evaluateAlerts({ prisma: fakePrisma(bookings), trip, bookings, pos, values: VALUES, routing, notify, ...extra });
    return { sent, notify };
  };
  test('far away: nobody is alerted yet', async () => {
    const { sent } = await run(mkBookings(), at(40)); expect(sent).toEqual([]);
  });
  test('about 26 minutes from the Gate: the first stop gets the first alert, the second stop (further on) does not', async () => {
    const bookings = mkBookings();
    const { sent, notify } = await run(bookings, at(10));      // 10 km -> 13 km road -> 26 min with traffic. B is further on and one stop later (about 39 min).
    expect(sent.map((s) => `${s.bookingId}:${s.kind}`)).toEqual(['b1:first']);
    expect(notify).toHaveBeenCalledTimes(1); expect(notify.mock.calls[0][0]).toMatchObject({ userId: 'u1', type: 'TAG_ALERT' });
    expect(notify.mock.calls[0][0].message).toMatch(/about \d+ minutes from Gate/);
  });
  test('closer: the second alert fires once, and never twice', async () => {
    const bookings = mkBookings();
    await run(bookings, at(10));
    const near = await run(bookings, at(6));                   // ~16 min to A
    expect(near.sent.find((s) => s.bookingId === 'b1')).toMatchObject({ kind: 'second' });
    const again = await run(bookings, at(5));
    expect(again.sent.filter((s) => s.bookingId === 'b1')).toEqual([]);
  });
  test('already inside the second window at first sight: only the second alert, no duplicate first', async () => {
    const bookings = mkBookings();
    const { sent } = await run(bookings, at(3));
    expect(sent.filter((s) => s.bookingId === 'b1').map((s) => s.kind)).toEqual(['second']);
    expect(bookings[0].alert1SentAt).toBeTruthy();             // first is marked so it can never follow
  });
  test('the later stop is warned later, and its time includes the earlier stop', async () => {
    const bookings = mkBookings();
    const near = await run(bookings, at(9));                   // B is ~4.4 km beyond A and one stop after it
    const a = bookings[0].lastEtaMin; const b = bookings[1].lastEtaMin;
    expect(b).toBeGreaterThan(a + 2);                          // more road + a 2 minute stop
    expect(near.sent.map((s) => s.bookingId)).toContain('b1');
  });
  test('riders already at the car or boarded are skipped; two overlapping pings cannot double-send', async () => {
    const bookings = mkBookings(); bookings[0].arrivedAt = new Date(); bookings[1].status = 'BOARDED';
    expect((await run(bookings, at(3))).sent).toEqual([]);
    const fresh = mkBookings(); const p = fakePrisma(fresh); const notify = jest.fn().mockResolvedValue();
    const call = () => eta.evaluateAlerts({ prisma: p, trip, bookings: fresh.map((b) => ({ ...b })), pos: at(3), values: VALUES, routing, notify });
    const [x, y] = await Promise.all([call(), call()]);
    expect(x.length + y.length).toBe(2);                       // one alert per rider in total, not 4
  });
  test('return trips alert from the route destination', async () => {
    const rt = { id: 't2', direction: 'RETURN', route: { destLabel: 'CMS', destLat: 6.45, destLng: 3.39 } };
    const bookings = [{ id: 'r1', commuterId: 'u9', status: 'HELD', arrivedAt: null, alert1SentAt: null, alert2SentAt: null, pickupPoint: null }];
    const notify = jest.fn().mockResolvedValue();
    const sent = await eta.evaluateAlerts({ prisma: fakePrisma(bookings), trip: rt, bookings, pos: { lat: 6.45, lng: 3.39 - 0.03 }, values: VALUES, routing, notify });
    expect(sent[0]).toMatchObject({ bookingId: 'r1', kind: 'second' }); expect(notify.mock.calls[0][0].message).toMatch(/CMS/);
  });
});
