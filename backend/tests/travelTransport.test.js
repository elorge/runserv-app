jest.mock('../src/lib/prisma', () => ({}));
const { makeDb } = require('./helpers/travelFake');
const B = require('../src/services/travel/travelBooking.service');
const TR = require('../src/services/travel/travelTransport.service');
const terms = require('../src/services/travel/travelTerms.service');

const DAY = 86400000;
const NOW = new Date('2027-03-01T09:00:00Z');
const at = (d) => new Date(+NOW + d * DAY);
const VALUES = { utc_offset_minutes: 60, travel_hold_minutes: 10, travel_max_seats_per_booking: 10, travel_min_part_payment: 2000, travel_pay_full_days: 7, travel_short_notice_days: 14, travel_short_notice_deposit_percent: 50, travel_short_notice_due_days: 3 };
const settings = { getEffectiveSettings: async () => ({ values: VALUES, currency: 'NGN' }) };

const setup = async () => {
  const d = makeDb(); const { prisma, T } = d;
  T.events.push({ id: 'ev1', slug: 'trip', title: 'Obudu', status: 'PUBLISHED', countryCode: 'NG', currency: 'NGN', startAt: at(20), endAt: at(22), capacity: 20, seatsTaken: 0, minParticipants: 0, price: 20000, planEnabled: false, depositPercent: 25, finalDueDaysBefore: 7, graceHours: 24, tiers: [], transferCutoffHours: 48, resaleFeePercent: 10, forfeitRunservSharePercent: 40, extras: [{ name: 'Shuttle', price: 5000, transport: true }, { name: 'Lunch', price: 2000 }] });
  for (let i = 1; i <= 3; i++) { T.users.push({ id: `u${i}`, firstName: `User${i}`, lastName: 'T', countryCode: 'NG', phoneVerifiedAt: NOW, phone: `080${i}0000000` }); T.wallets.push({ id: `w${i}`, userId: `u${i}`, balance: 100000, currency: 'NGN' }); await terms.accept(prisma, `u${i}`, { version: terms.VERSION }); }
  const sent = []; const notify = async (m) => { sent.push(m); };
  const ctx = (x = {}) => ({ settings, walletOps: d.walletOps, notify, now: NOW, ...x });
  const u = (i) => ({ id: `u${i}`, countryCode: 'NG' });
  let k = 0; const key = () => `k-${++k}-abcdefgh`;
  const book = async (i, input) => { const b = await B.hold(prisma, u(i), 'ev1', { qty: 1, ...input }, ctx()); return B.pay(prisma, u(i), b.id, { amount: b.total, idempotencyKey: key() }, ctx()); };
  return { ...d, ctx, u, book, sent };
};
const rejects = async (p, code) => { try { await p; } catch (e) { expect(e.code).toBe(code); return e; } throw new Error(`expected ${code}`); };

test('pickup points: validated, shown on the event, cannot remove one people chose', async () => {
  const s = await setup();
  await rejects(TR.setPickups(s.prisma, 'ev1', [{ name: 'x' }]), 'TRAVEL_INVALID');
  await rejects(TR.setPickups(s.prisma, 'ev1', [{ name: 'Ikeja', time: '6:30' }]), 'TRAVEL_INVALID');
  const pts = await TR.setPickups(s.prisma, 'ev1', [{ name: 'Ikeja City Mall', address: 'Obafemi Awolowo Way', time: '06:30' }, { name: 'Lekki Phase 1', time: '07:15' }]);
  expect(pts).toHaveLength(2);
  expect(require('../src/services/travel/travelEvent.service').view(s.T.events[0], { detail: true }).pickupPoints).toHaveLength(2);
  const b = await s.book(1, { extras: [{ name: 'Shuttle' }], pickupId: pts[0].id });
  expect(b.pickupPoint).toBe('Ikeja City Mall');
  await rejects(TR.setPickups(s.prisma, 'ev1', [pts[1]]), 'TRAVEL_PICKUP_IN_USE');
  expect(await TR.setPickups(s.prisma, 'ev1', [...pts, { name: 'Yaba' }])).toHaveLength(3);
});

test('a shuttle extra needs a pickup; a wrong pickup is refused; no extra means pickup is optional', async () => {
  const s = await setup();
  const pts = await TR.setPickups(s.prisma, 'ev1', [{ name: 'Ikeja' }]);
  await rejects(B.hold(s.prisma, s.u(1), 'ev1', { qty: 1, extras: [{ name: 'Shuttle' }] }, s.ctx()), 'TRAVEL_PICKUP_REQUIRED');
  await rejects(B.hold(s.prisma, s.u(1), 'ev1', { qty: 1, pickupId: 'nope' }, s.ctx()), 'TRAVEL_BAD_PICKUP');
  const h = await B.hold(s.prisma, s.u(1), 'ev1', { qty: 1, extras: [{ name: 'Lunch' }] }, s.ctx());
  expect(h.status).toBe('HELD');
  expect(pts[0].id).toBeTruthy();
});

test('manifest groups people by pickup with shuttles, paid state and boarding; CSV is safe', async () => {
  const s = await setup();
  const pts = await TR.setPickups(s.prisma, 'ev1', [{ name: 'Ikeja', time: '06:30' }, { name: 'Lekki', time: '07:15' }]);
  const b1 = await s.book(1, { extras: [{ name: 'Shuttle' }], pickupId: pts[0].id });
  await s.book(2, { extras: [{ name: 'Shuttle' }], pickupId: pts[1].id });
  await s.book(3, {});
  await rejects(TR.addShuttle(s.prisma, 'ev1', { label: 'Bus 1', driverPhone: 'abc' }), 'TRAVEL_INVALID');
  await TR.addShuttle(s.prisma, 'ev1', { label: 'Bus 1', pickupId: pts[0].id, fleetName: 'Swift Fleet', driverName: 'Musa', driverPhone: '08011112222', plate: 'abc123xy', seats: 18 });
  await TR.board(s.prisma, b1.id, true, { staffId: 'st1' });
  const m = await TR.manifest(s.prisma, 'ev1');
  expect(m.groups.map((g) => [g.pickup.name, g.seats, g.boarded])).toEqual([['Ikeja', 1, 1], ['Lekki', 1, 0], ['Own transport or not chosen', 1, 0]]);
  expect(m.groups[0].shuttles[0].plate).toBe('ABC123XY');
  s.T.users[0].firstName = '=HYPERLINK("x")';
  expect(await TR.manifestCsv(s.prisma, 'ev1')).toContain("'=HYPERLINK");
  await TR.board(s.prisma, b1.id, false, {});
  expect((await TR.manifest(s.prisma, 'ev1')).groups[0].boarded).toBe(0);
});

test('event-day updates reach everyone going, are rate limited, and show on the trip', async () => {
  const s = await setup();
  const pts = await TR.setPickups(s.prisma, 'ev1', [{ name: 'Ikeja' }]);
  const b1 = await s.book(1, { extras: [{ name: 'Shuttle' }], pickupId: pts[0].id });
  await s.book(2, {});
  const h = await B.hold(s.prisma, s.u(3), 'ev1', { qty: 1 }, s.ctx());   // only holding: not told
  await rejects(TR.postUpdate(s.prisma, 'ev1', { message: 'x' }, {}), 'TRAVEL_INVALID');
  s.sent.length = 0;
  const u = await TR.postUpdate(s.prisma, 'ev1', { message: 'Bus leaves Ikeja in 10 minutes', kind: 'URGENT' }, { actorId: 'st1', notify: s.ctx().notify, now: NOW });
  expect(u.notified).toBe(2);
  expect(s.sent.map((m) => m.userId).sort()).toEqual(['u1', 'u2']);
  expect(s.sent[0].title).toMatch(/^Important/);
  await TR.addShuttle(s.prisma, 'ev1', { label: 'Bus 1', pickupId: pts[0].id, driverName: 'Musa', driverPhone: '08011112222', plate: 'ABC123' });
  const info = await TR.tripInfo(s.prisma, s.u(1), b1.id);
  expect(info).toMatchObject({ pickup: { name: 'Ikeja' }, shuttles: [{ driverName: 'Musa' }], updates: [{ message: 'Bus leaves Ikeja in 10 minutes' }] });
  expect((await TR.tripInfo(s.prisma, s.u(3), h.id)).updates).toEqual([]);   // not booked yet: no updates, no driver details
  await rejects(TR.tripInfo(s.prisma, s.u(2), b1.id), 'TRAVEL_NOT_FOUND');   // someone else's booking
  for (let i = 0; i < 9; i++) await TR.postUpdate(s.prisma, 'ev1', { message: `Update number ${i}` }, { now: NOW });
  await rejects(TR.postUpdate(s.prisma, 'ev1', { message: 'one too many' }, { now: NOW }), 'TRAVEL_UPDATE_RATE');
});
