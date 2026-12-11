'use strict';
jest.mock('../src/lib/prisma', () => ({ user: { findMany: jest.fn() } }));
jest.mock('../src/services/notification.service', () => ({ notify: jest.fn(async () => ({})) }));
const prisma = require('../src/lib/prisma');
const notifications = require('../src/services/notification.service');
const { notifyStaff, pickRecipients, safePath } = require('../src/services/staffNotify');

beforeEach(() => { jest.clearAllMocks(); });
const staff = [
  { id: 'a', role: 'ADMIN', supportCountries: [] },
  { id: 'b', role: 'SUPER_ADMIN', supportCountries: [] },
  { id: 'c', role: 'ADMIN', supportCountries: ['GH'] },
];

describe('notifyStaff', () => {
  test('tells every active admin and keeps the page to open in the payload', async () => {
    prisma.user.findMany.mockResolvedValue(staff);
    const n = await notifyStaff({ title: 'T', message: 'M', type: 'fleet_application', data: { fleetPartnerId: 'f1', adminPath: '/fleets/f1' } });
    expect(n).toBe(3);
    expect(notifications.notify).toHaveBeenCalledTimes(3);
    expect(notifications.notify.mock.calls[0][0]).toMatchObject({ userId: 'a', type: 'fleet_application', data: { fleetPartnerId: 'f1', adminPath: '/fleets/f1' } });
    expect(prisma.user.findMany.mock.calls[0][0].where).toMatchObject({ role: { in: ['ADMIN', 'SUPER_ADMIN'] }, isActive: true, isSuspended: false });
  });
  test('country-limited staff only hear about their own market', async () => {
    prisma.user.findMany.mockResolvedValue(staff);
    await notifyStaff({ title: 'T', message: 'M', type: 't', countryCode: 'NG' });
    expect(notifications.notify.mock.calls.map((c) => c[0].userId)).toEqual(['a', 'b']);
    notifications.notify.mockClear();
    await notifyStaff({ title: 'T', message: 'M', type: 't', countryCode: 'gh' });
    expect(notifications.notify.mock.calls.map((c) => c[0].userId)).toEqual(['a', 'b', 'c']);
  });
  test('skips the person who did it, and extra roles can be added', async () => {
    prisma.user.findMany.mockResolvedValue(staff);
    await notifyStaff({ title: 'T', message: 'M', type: 't', exceptUserId: 'a', roles: ['ADMIN', 'SUPER_ADMIN', 'SUPPORT'] });
    expect(notifications.notify.mock.calls.map((c) => c[0].userId)).toEqual(['b', 'c']);
    expect(prisma.user.findMany.mock.calls[0][0].where.role.in).toContain('SUPPORT');
  });
  test('a path that leaves the admin app is dropped', async () => {
    prisma.user.findMany.mockResolvedValue([staff[0]]);
    await notifyStaff({ title: 'T', message: 'M', type: 't', data: { adminPath: '//evil.example/x', id: '1' } });
    expect(notifications.notify.mock.calls[0][0].data).toEqual({ id: '1' });
    expect(safePath('https://x.test')).toBeUndefined();
    expect(safePath('/demo-requests')).toBe('/demo-requests');
  });
  test('never throws, even if the database or a delivery fails', async () => {
    prisma.user.findMany.mockRejectedValueOnce(new Error('db down'));
    await expect(notifyStaff({ title: 'T', message: 'M', type: 't' })).resolves.toBe(0);
    prisma.user.findMany.mockResolvedValue(staff);
    notifications.notify.mockRejectedValueOnce(new Error('boom'));
    await expect(notifyStaff({ title: 'T', message: 'M', type: 't' })).resolves.toBe(2);
  });
  test('nobody to tell is fine', async () => {
    prisma.user.findMany.mockResolvedValue([]);
    await expect(notifyStaff({ title: 'T', message: 'M', type: 't' })).resolves.toBe(0);
    expect(pickRecipients([], 'NG')).toEqual([]);
  });
});
