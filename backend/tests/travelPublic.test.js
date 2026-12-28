'use strict';
jest.mock('../src/lib/prisma', () => ({}));
const { listUpcoming } = require('../src/routes/travelPublic.routes');
test('lists only upcoming published events with public fields, soonest first', async () => {
  let q;
  const prisma = { travelEvent: { findMany: async (a) => { q = a; return [{ slug: 'a-b', title: 'A', summary: null, coverUrl: 'http://x', city: 'Lagos', category: 'FESTIVAL', startAt: new Date('2027-02-01'), price: '5000', currency: 'NGN', capacity: 10, seatsTaken: 12, secret: 1 }]; } } };
  const r = await listUpcoming(prisma, new Date('2027-01-01'));
  expect(q.where.status).toBe('PUBLISHED'); expect(q.where.startAt.gt).toEqual(new Date('2027-01-01')); expect(q.orderBy).toEqual({ startAt: 'asc' });
  expect(r[0].seatsLeft).toBe(0); expect(r[0].coverUrl).toBeNull(); expect(r[0].price).toBe(5000); expect(r[0].secret).toBeUndefined(); expect(r[0].url).toMatch(/\/e\/a-b$/);
});
