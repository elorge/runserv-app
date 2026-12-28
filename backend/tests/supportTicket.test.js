jest.mock('../src/lib/prisma', () => ({}));
const S = require('../src/services/supportTicket.service');
const user = { id: 'u1' };
const db = { travelBooking: { findFirst: async ({ where }) => (where.id === 'tb1' && where.userId === 'u1' ? { id: 'tb1', ref: 'TR-AB12' } : null) }, tagBooking: { findFirst: async ({ where }) => (where.id === 'g1' && where.commuterId === 'u1' ? { id: 'g1', reference: 'TG-77' } : null) } };
const rej = async (p, code) => { try { await p; } catch (e) { expect(e.code).toBe(code); return; } throw new Error('expected ' + code); };

test('new categories are accepted, unknown ones are not', async () => {
  for (const c of ['tag_along', 'travel', 'company', 'safety']) expect((await S.prepare(db, user, { category: c })).category).toBe(c);
  await rej(S.prepare(db, user, { category: 'nonsense' }), 'SUPPORT_INVALID');
});
test('safety is always urgent whatever the customer picked', async () => {
  expect((await S.prepare(db, user, { category: 'safety', priority: 'low' })).priority).toBe('urgent');
  expect((await S.prepare(db, user, { category: 'travel', priority: 'high' })).priority).toBe('high');
  expect((await S.prepare(db, user, { category: 'travel', priority: 'weird' })).priority).toBe('medium');
});
test('a booking can be attached only if it is the customer\'s own', async () => {
  expect(await S.prepare(db, user, { category: 'travel', refType: 'TRAVEL_BOOKING', refId: 'tb1' })).toMatchObject({ refType: 'TRAVEL_BOOKING', refId: 'tb1', refLabel: 'TR-AB12' });
  expect(await S.prepare(db, user, { category: 'tag_along', refType: 'TAG_BOOKING', refId: 'g1' })).toMatchObject({ refLabel: 'TG-77' });
  await rej(S.prepare(db, { id: 'u2' }, { category: 'travel', refType: 'TRAVEL_BOOKING', refId: 'tb1' }), 'SUPPORT_REF_NOT_FOUND');
  await rej(S.prepare(db, user, { category: 'travel', refType: 'ADMIN', refId: 'x' }), 'SUPPORT_INVALID');
  expect(await S.prepare(db, user, { category: 'other' })).toMatchObject({ refType: null, refLabel: null });
});
test('only safety tickets raise an ops alert, with no personal details in it', async () => {
  const calls = []; const opsAlert = { raiseAndDeliver: async (a) => { calls.push(a); } };
  expect(await S.raiseSafety({ id: 't1', category: 'travel', ticketNumber: 'TKT-1' }, { opsAlert })).toBe(false);
  expect(await S.raiseSafety({ id: 't2', category: 'safety', ticketNumber: 'TKT-2', refLabel: 'TR-AB12' }, { opsAlert })).toBe(true);
  expect(calls).toHaveLength(1); expect(calls[0]).toMatchObject({ severity: 'CRITICAL', dedupeKey: 'support-safety:t2' }); expect(calls[0].message).toBe('Ticket TKT-2 (TR-AB12). Call the customer now.');
  expect(await S.raiseSafety({ id: 't3', category: 'safety', ticketNumber: 'x' }, { opsAlert: { raiseAndDeliver: async () => { throw new Error('down'); } } })).toBe(false);
});
