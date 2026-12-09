'use strict';
const mockDb = {
  user: { updateMany: jest.fn() },
  driverProfile: { findUnique: jest.fn() },
  deliveryPartnerProfile: { findUnique: jest.fn() },
};
jest.mock('../src/lib/prisma', () => mockDb);
jest.mock('../src/utils/auditLog', () => ({ logActivity: jest.fn() }));
jest.mock('../src/services/notification.service', () => ({ notify: jest.fn(async () => ({})), TYPES: {} }));
jest.mock('../src/services/otp.service', () => ({}));
jest.mock('../src/services/country.service', () => ({
  getCountryByCode: jest.fn(),
  getRegistrationCountries: jest.fn(async () => [{ code: 'NG' }, { code: 'GH' }]),
}));

const { applyToEarn, withdrawEarnerApplication } = require('../src/controllers/user.controller');

const call = async (user, role = 'DRIVER') => {
  const req = { body: { role }, headers: { 'x-app-variant': 'customer' }, user: { id: 'u1', phone: '+2348000000000', countryCode: 'NG', ...user } };
  const res = { status: jest.fn().mockReturnThis(), json: jest.fn() };
  try { await applyToEarn(req, res); return { res }; } catch (error) { return { error }; }
};

beforeEach(() => {
  jest.clearAllMocks();
  mockDb.user.updateMany.mockResolvedValue({ count: 1 });
  mockDb.driverProfile.findUnique.mockResolvedValue(null);
  mockDb.deliveryPartnerProfile.findUnique.mockResolvedValue(null);
});

describe('apply to earn with the same account', () => {
  test('a rider becomes a driver (stored role changes, conditional on the old role)', async () => {
    const { res } = await call({ role: 'CUSTOMER', accountRole: 'CUSTOMER' });
    expect(mockDb.user.updateMany).toHaveBeenCalledWith({ where: { id: 'u1', role: 'CUSTOMER' }, data: { role: 'DRIVER' } });
    expect(res.status).toHaveBeenCalledWith(200);
    expect(res.json.mock.calls[0][0].data.role).toBe('DRIVER');
  });
  test('works from the Driver app too (no narrowing in play)', async () => {
    const { res } = await call({ role: 'CUSTOMER' }, 'DELIVERY_PARTNER');
    expect(mockDb.user.updateMany).toHaveBeenCalledWith({ where: { id: 'u1', role: 'CUSTOMER' }, data: { role: 'DELIVERY_PARTNER' } });
    expect(res.status).toHaveBeenCalledWith(200);
  });
  test('applying again is harmless', async () => {
    const { res } = await call({ role: 'CUSTOMER', accountRole: 'DRIVER' });
    expect(mockDb.user.updateMany).not.toHaveBeenCalled();
    expect(res.json.mock.calls[0][0].data.alreadyApplied).toBe(true);
  });
  test('driver can switch to courier only before any profile exists', async () => {
    let r = await call({ role: 'CUSTOMER', accountRole: 'DRIVER' }, 'DELIVERY_PARTNER');
    expect(mockDb.user.updateMany).toHaveBeenCalledWith({ where: { id: 'u1', role: 'DRIVER' }, data: { role: 'DELIVERY_PARTNER' } });
    mockDb.driverProfile.findUnique.mockResolvedValue({ id: 'p1' });
    r = await call({ role: 'CUSTOMER', accountRole: 'DRIVER' }, 'DELIVERY_PARTNER');
    expect(r.error.code).toBe('EARN_ROLE_LOCKED');
  });
  test('staff cannot apply', async () => {
    const { error } = await call({ role: 'ADMIN' });
    expect(error.statusCode).toBe(403);
    expect(mockDb.user.updateMany).not.toHaveBeenCalled();
  });
  test('needs a phone number', async () => {
    const { error } = await call({ role: 'CUSTOMER', phone: null });
    expect(error.code).toBe('PHONE_REQUIRED');
  });
  test('needs a payout-capable country', async () => {
    const { error } = await call({ role: 'CUSTOMER', countryCode: 'ZZ' });
    expect(error.statusCode).toBe(400);
    expect(mockDb.user.updateMany).not.toHaveBeenCalled();
  });
  test('a lost race writes nothing and says so', async () => {
    mockDb.user.updateMany.mockResolvedValue({ count: 0 });
    const { error } = await call({ role: 'CUSTOMER' });
    expect(error.code).toBe('CONFLICT');
  });
});

describe('withdrawing an application that has not gone anywhere', () => {
  const withdraw = async (user) => {
    const req = { headers: {}, user: { id: 'u1', ...user } };
    const res = { status: jest.fn().mockReturnThis(), json: jest.fn() };
    try { await withdrawEarnerApplication(req, res); return { res }; } catch (error) { return { error }; }
  };
  test('a driver with no profile goes back to customer (conditional on the stored role)', async () => {
    const { res } = await withdraw({ role: 'CUSTOMER', accountRole: 'DRIVER' });
    expect(mockDb.user.updateMany).toHaveBeenCalledWith({ where: { id: 'u1', role: 'DRIVER' }, data: { role: 'CUSTOMER' } });
    expect(res.json.mock.calls[0][0].data.role).toBe('CUSTOMER');
  });
  test('a courier with no profile can withdraw too', async () => {
    await withdraw({ role: 'DELIVERY_PARTNER' });
    expect(mockDb.user.updateMany).toHaveBeenCalledWith({ where: { id: 'u1', role: 'DELIVERY_PARTNER' }, data: { role: 'CUSTOMER' } });
  });
  test('once a profile is on file, support must change it', async () => {
    mockDb.driverProfile.findUnique.mockResolvedValue({ id: 'p1' });
    const { error } = await withdraw({ accountRole: 'DRIVER' });
    expect(error.code).toBe('EARN_WITHDRAW_LOCKED');
    expect(mockDb.user.updateMany).not.toHaveBeenCalled();
  });
  test('a customer is left alone; staff cannot use it', async () => {
    const a = await withdraw({ accountRole: 'CUSTOMER' });
    expect(a.res.json.mock.calls[0][0].data.alreadyCustomer).toBe(true);
    const b = await withdraw({ accountRole: 'ADMIN' });
    expect(b.error.statusCode).toBe(403);
    expect(mockDb.user.updateMany).not.toHaveBeenCalled();
  });
});
