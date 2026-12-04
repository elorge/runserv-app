'use strict';
process.env.JWT_SECRET = 'test-secret';
const jwt = require('jsonwebtoken');

const mockUser = { current: null };
jest.mock('../src/lib/prisma', () => ({ user: { findUnique: jest.fn(async () => mockUser.current) } }));
jest.mock('../src/utils/auditLog', () => ({ logActivity: jest.fn() }));
jest.mock('../src/services/tokenRevocation.service', () => ({ issuedBeforeRevocation: () => false, isRevoked: async () => false }));

const { authenticate, authorize } = require('../src/middleware/auth.middleware');

const run = async (role, variant) => {
  mockUser.current = { id: 'u1', role, isActive: true, isSuspended: false, authProvider: 'LOCAL', mfaEnabled: false };
  const token = jwt.sign({ userId: 'u1' }, process.env.JWT_SECRET, { algorithm: 'HS256' });
  const req = { headers: { authorization: `Bearer ${token}`, ...(variant && { 'x-app-variant': variant }) } };
  const res = { status: jest.fn().mockReturnThis(), json: jest.fn() };
  const next = jest.fn();
  await authenticate(req, res, next);
  return { req, res, next };
};

describe('one account, two apps', () => {
  test('driver in the customer app: acts as CUSTOMER, stored role kept as accountRole', async () => {
    const { req, next } = await run('DRIVER', 'customer');
    expect(next).toHaveBeenCalled();
    expect(req.user).toMatchObject({ id: 'u1', role: 'CUSTOMER', accountRole: 'DRIVER' });
    const ok = jest.fn(); authorize('CUSTOMER')(req, {}, ok); expect(ok).toHaveBeenCalled();
    const res = { status: jest.fn().mockReturnThis(), json: jest.fn() };
    authorize('DRIVER')(req, res, jest.fn()); expect(res.status).toHaveBeenCalledWith(403);   // driver-only routes stay closed from the customer app
  });
  test('driver in the Driver app: unchanged, can still use every driver route', async () => {
    const { req } = await run('DRIVER', 'driver');
    expect(req.user).toMatchObject({ role: 'DRIVER', accountRole: 'DRIVER' });
    const ok = jest.fn(); authorize('DRIVER')(req, {}, ok); expect(ok).toHaveBeenCalled();
  });
  test('courier without the header behaves as before (old builds keep working)', async () => {
    const { req } = await run('DELIVERY_PARTNER');
    expect(req.user.role).toBe('DELIVERY_PARTNER');
  });
  test('a rider who spoofs the driver variant gains nothing', async () => {
    const { req } = await run('CUSTOMER', 'driver');
    expect(req.user.role).toBe('CUSTOMER');
  });
});
