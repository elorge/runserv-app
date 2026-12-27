jest.mock('../src/lib/prisma', () => ({}));
const svc = require('../src/services/tagAlong/tagEarnings.service');
const NOW = new Date('2026-12-30T10:00:00Z');
const trip = (id, st = 'COMPLETED', dir = 'OUTBOUND') => ({ id, direction: dir, departAt: new Date('2026-12-28T06:00:00Z'), completedAt: new Date('2026-12-28T08:00:00Z'), status: st, route: { originLabel: 'Agbara', destLabel: 'CMS' } });
const mkp = (rows, host = { id: 'h1', status: 'APPROVED', completedTrips: 3, ratingAvg: 4.5, ratingCount: 2, strikes: 0 }) => ({ tagHost: { findUnique: async () => host }, tagBooking: { findMany: async () => rows } });
test('splits paid, waiting and upcoming', async () => {
  const rows = [
    { status: 'COMPLETED', seatPrice: 2000, hostCommission: 0, hostPayout: 2000, trip: trip('a') },
    { status: 'COMPLETED', seatPrice: 2000, hostCommission: 0, hostPayout: 2000, trip: trip('a') },
    { status: 'COMPLETED', seatPrice: 2000, hostCommission: 200, hostPayout: null, trip: trip('b') },
    { status: 'HELD', seatPrice: 2000, hostCommission: 0, hostPayout: null, trip: trip('c', 'SCHEDULED') },
  ];
  const r = await svc.earnings(mkp(rows), { id: 'u1' }, { now: NOW });
  expect(r.paid).toEqual({ amount: 4000, seats: 2, trips: 1 });
  expect(r.waiting).toEqual({ amount: 1800, seats: 1 });
  expect(r.upcoming).toEqual({ amount: 2000, seats: 1 });
  expect(r.weekly).toHaveLength(8);
  expect(r.weekly.reduce((n, w) => n + w.amount, 0)).toBe(4000);
  expect(r.recent[0]).toMatchObject({ tripId: 'a', seats: 2, amount: 4000 });
});
test('non hosts are refused', async () => {
  await expect(svc.earnings(mkp([], null), { id: 'u1' }, { now: NOW })).rejects.toMatchObject({ code: 'TAG_NOT_HOST' });
});
