jest.mock('../src/services/walletOps', () => ({ walletRef: async () => ({ id: 'w', currency: 'NGN' }) }));
const svc = require('../src/services/travel/tripPlan.service');
const now = new Date('2027-05-01');
const good = { destination: 'Obudu', year: 2027, quarter: 4, travellers: 3, groupType: 'FAMILY', budget: 250000 };
const db = { tripPlan: { count: async () => 0, create: async ({ data }) => data, findMany: async () => [{ id: 'p', userId: 'u', ...good, currency: 'NGN', notes: 'private' }] }, user: { findMany: async () => [{ id: 'u', firstName: 'A' }] } };

test('keeps the customer’s own budget', async () => { expect((await svc.create(db, { id: 'u' }, good, now)).budget).toBe(250000); });
test('rejects a quarter that has passed', async () => { await expect(svc.create(db, { id: 'u' }, { ...good, quarter: 1 }, now)).rejects.toThrow('passed'); });
test('partners get no personal details', async () => {
  const [p] = (await svc.demand(db, {})).plans;
  expect(p.customer).toBeUndefined(); expect(p.notes).toBeUndefined(); expect(p.userId).toBeUndefined();
});

test('alerts matching planners once, and only for live trips', async () => {
  const e = { id: 'e1', status: 'PUBLISHED', countryCode: 'NG', title: 'Obudu weekend', city: 'Obudu', startAt: '2027-11-05' };
  const plan = { userId: 'u', destination: 'obudu', year: 2027, quarter: 4 };
  let seen = null;
  const p = { tripPlan: { findMany: async () => [plan, { ...plan }, { ...plan, userId: 'x', destination: 'Calabar' }, { ...plan, userId: 'y', quarter: 2 }] }, notification: { findFirst: async () => seen } };
  const notify = jest.fn();
  expect(await svc.alertPlanners(p, e, { notify }, now)).toBe(1);
  expect(notify.mock.calls[0][0]).toMatchObject({ userId: 'u', data: { eventId: 'e1', route: 'travel' } });
  seen = {}; expect(await svc.alertPlanners(p, e, { notify }, now)).toBe(0);
  expect(await svc.alertPlanners(p, { ...e, status: 'DRAFT' }, { notify }, now)).toBe(0);
});
