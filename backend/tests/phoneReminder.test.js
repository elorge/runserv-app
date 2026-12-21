'use strict';
const load = ({ sms = 'true', state = {}, users = [{ id: 'a' }, { id: 'b' }] } = {}) => {
  jest.resetModules();
  process.env.ENABLE_SMS_DELIVERY = sms;
  const prisma = { user: { count: jest.fn(async () => users.length), findMany: jest.fn(async ({ cursor }) => (cursor ? [] : users)) } };
  const notify = jest.fn(async () => ({}));
  const write = jest.fn(async () => ({}));
  jest.doMock('../src/lib/prisma', () => prisma, { virtual: true });
  jest.doMock('../src/services/featureSettings', () => ({ read: async () => state, write }), { virtual: true });
  jest.doMock('../src/services/notification.service', () => ({ notify }), { virtual: true });
  return { svc: require('../src/services/phoneReminder.service'), notify, prisma, write };
};

describe('verify-your-phone reminder', () => {
  test('refuses while SMS is off', async () => {
    const { svc, notify } = load({ sms: '' });
    const out = await svc.remindAll({ adminId: 'x' });
    expect(out.status).toBe(400); expect(notify).not.toHaveBeenCalled();
  });
  test('notifies everyone unverified when SMS is on', async () => {
    const { svc, notify } = load();
    expect(await svc.remindAll({ adminId: 'x' })).toEqual({ sent: 2 });
    expect(notify).toHaveBeenCalledTimes(2);
    expect(notify.mock.calls[0][0]).toMatchObject({ userId: 'a', type: 'verify_phone' });
  });
  test('only once per 24 hours', async () => {
    const { svc, notify } = load({ state: { lastSentAt: new Date(Date.now() - 3600e3).toISOString() } });
    const out = await svc.remindAll({ adminId: 'x' });
    expect(out.status).toBe(429); expect(notify).not.toHaveBeenCalled();
  });
  test('only active, unsuspended, unverified customers/drivers/partners are counted', async () => {
    const { svc, prisma } = load();
    await svc.summary();
    expect(prisma.user.count.mock.calls[0][0].where).toMatchObject({ phoneVerifiedAt: null, isActive: true, isDeleted: false, isSuspended: false });
  });
});
