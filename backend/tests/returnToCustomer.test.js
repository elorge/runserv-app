'use strict';
const mk = () => ({
  user: { findUnique: jest.fn(), updateMany: jest.fn() },
  driverProfile: { findUnique: jest.fn(), deleteMany: jest.fn() },
  deliveryPartnerProfile: { findUnique: jest.fn(), deleteMany: jest.fn() },
  ride: { count: jest.fn() }, delivery: { count: jest.fn() }, commissionLedger: { count: jest.fn() }, fleetTrip: { count: jest.fn() },
  wallet: { findUnique: jest.fn() }, payout: { count: jest.fn() }, fleetDriverAssignment: { count: jest.fn() }, fleetShift: { count: jest.fn() }, fleetPartnerUser: { count: jest.fn() },
});
const mockDb = mk();
mockDb.$transaction = jest.fn(async (fn) => fn(mockDb));
jest.mock('../src/lib/prisma', () => mockDb);
jest.mock('../src/utils/auditLog', () => ({ logActivity: jest.fn(async () => ({})) }));
jest.mock('../src/services/notification.service', () => ({ notify: jest.fn(async () => ({})), TYPES: {} }));

const { logActivity } = require('../src/utils/auditLog');
const notification = require('../src/services/notification.service');
const rtc = require('../src/services/returnToCustomer');

const base = { user: { id: 'u1', role: 'DRIVER', isSuspended: false }, profile: { isApproved: false, approvedAt: null }, rides: 0, deliveries: 0, commissionRows: 0, fleetTrips: 0, walletBalance: 0, openPayouts: 0, activeAssignments: 0, scheduledShifts: 0, fleetMemberships: 0 };
const codes = (f) => rtc.blockers(f).map((b) => b.code);

describe('who may be returned to customer', () => {
  test('a never-approved driver with nothing attached is allowed', () => expect(codes(base)).toEqual([]));
  test('a driver with no profile yet is allowed', () => expect(codes({ ...base, profile: null })).toEqual([]));
  test.each([
    ['approved now', { profile: { isApproved: true } }, 'EVER_APPROVED'],
    ['approved before', { profile: { isApproved: false, approvedAt: new Date() } }, 'EVER_APPROVED'],
    ['suspended', { user: { ...base.user, isSuspended: true } }, 'SUSPENDED'],
    ['has rides', { rides: 1 }, 'HAS_TRIPS'],
    ['has deliveries', { deliveries: 2 }, 'HAS_TRIPS'],
    ['has earnings', { commissionRows: 1 }, 'HAS_EARNINGS'],
    ['has fleet trips', { fleetTrips: 1 }, 'HAS_EARNINGS'],
    ['wallet balance', { walletBalance: '150.00' }, 'HAS_BALANCE'],
    ['negative balance', { walletBalance: -20 }, 'HAS_BALANCE'],
    ['open payout', { openPayouts: 1 }, 'OPEN_PAYOUT'],
    ['active assignment', { activeAssignments: 1 }, 'FLEET_LINK'],
    ['scheduled shift', { scheduledShifts: 1 }, 'FLEET_LINK'],
    ['fleet member', { fleetMemberships: 1 }, 'FLEET_MEMBER'],
    ['staff account', { user: { ...base.user, role: 'ADMIN' } }, 'NOT_EARNER'],
    ['customer account', { user: { ...base.user, role: 'CUSTOMER' } }, 'NOT_EARNER'],
  ])('blocked: %s', (_n, patch, code) => expect(codes({ ...base, ...patch })).toContain(code));
  test('unknown account', () => expect(codes({ user: null })).toEqual(['NOT_FOUND']));
});

describe('returning an account', () => {
  const profile = { id: 'p1', userId: 'u1', licenseNumber: 'L1', isApproved: false, approvedAt: null, licenseImageUrl: 'https://x/l.jpg' };
  beforeEach(() => {
    jest.clearAllMocks();
    mockDb.$transaction.mockImplementation(async (fn) => fn(mockDb));
    mockDb.user.findUnique.mockResolvedValue({ id: 'u1', role: 'DRIVER', isSuspended: false, countryCode: 'NG' });
    mockDb.driverProfile.findUnique.mockResolvedValue(profile);
    mockDb.deliveryPartnerProfile.findUnique.mockResolvedValue(null);
    for (const k of ['ride', 'delivery', 'commissionLedger', 'fleetTrip', 'payout', 'fleetDriverAssignment', 'fleetShift', 'fleetPartnerUser']) mockDb[k].count.mockResolvedValue(0);
    mockDb.wallet.findUnique.mockResolvedValue({ balance: 0 });
    mockDb.user.updateMany.mockResolvedValue({ count: 1 });
  });
  const run = () => rtc.returnToCustomer({ userId: 'u1', actor: { id: 'a1' }, reason: 'Applied by mistake', req: {} });

  test('deletes the profile, flips the role conditionally, saves a snapshot and tells the person', async () => {
    const out = await run();
    expect(out).toEqual({ role: 'CUSTOMER', from: 'DRIVER' });
    expect(mockDb.driverProfile.deleteMany).toHaveBeenCalledWith({ where: { userId: 'u1' } });
    expect(mockDb.user.updateMany).toHaveBeenCalledWith({ where: { id: 'u1', role: 'DRIVER' }, data: { role: 'CUSTOMER' } });
    const log = logActivity.mock.calls[0][0];
    expect(log.action).toBe('application_returned_to_customer');
    expect(log.details.snapshot.licenseNumber).toBe('L1');
    expect(log.details.reason).toBe('Applied by mistake');
    expect(notification.notify).toHaveBeenCalled();
  });
  test('a courier is handled through its own profile', async () => {
    mockDb.user.findUnique.mockResolvedValue({ id: 'u1', role: 'DELIVERY_PARTNER', isSuspended: false });
    mockDb.driverProfile.findUnique.mockResolvedValue(null);
    mockDb.deliveryPartnerProfile.findUnique.mockResolvedValue({ id: 'c1', isApproved: false });
    await run();
    expect(mockDb.deliveryPartnerProfile.deleteMany).toHaveBeenCalled();
    expect(mockDb.driverProfile.deleteMany).not.toHaveBeenCalled();
  });
  test('blocked accounts change nothing', async () => {
    mockDb.ride.count.mockResolvedValue(3);
    await expect(run()).rejects.toMatchObject({ code: 'RETURN_BLOCKED', statusCode: 409 });
    expect(mockDb.driverProfile.deleteMany).not.toHaveBeenCalled();
    expect(mockDb.user.updateMany).not.toHaveBeenCalled();
    expect(logActivity).not.toHaveBeenCalled();
  });
  test('if the role changed under us, the whole change is rolled back and nothing is logged', async () => {
    mockDb.user.updateMany.mockResolvedValue({ count: 0 });
    await expect(run()).rejects.toMatchObject({ code: 'CONFLICT' });
    expect(logActivity).not.toHaveBeenCalled();
  });
  test('a failed notification does not undo the change', async () => {
    notification.notify.mockRejectedValueOnce(new Error('down'));
    await expect(run()).resolves.toMatchObject({ role: 'CUSTOMER' });
  });
});
