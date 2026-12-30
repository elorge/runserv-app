'use strict';
const mockDb = {
  ride:          { findUnique: jest.fn(), updateMany: jest.fn(), findMany: jest.fn(), findFirst: jest.fn() },
  promoCode:     { updateMany: jest.fn() },
  driverProfile: { findUnique: jest.fn() },
};
jest.mock('../src/lib/prisma', () => mockDb);
jest.mock('../src/services/payLater.service', () => ({ releaseForRide: jest.fn().mockResolvedValue(undefined) }));
jest.mock('../src/services/corporate.service', () => ({ cancelTrip: jest.fn().mockResolvedValue(undefined) }));
jest.mock('../src/services/fleet.service', () => ({ assertDriverDispatchable: jest.fn().mockResolvedValue(undefined) }));
jest.mock('../src/services/notification.service', () => ({ notify: jest.fn().mockResolvedValue(undefined) }));

const payLater = require('../src/services/payLater.service');
const corporate = require('../src/services/corporate.service');
const notifications = require('../src/services/notification.service');
const dispatch = require('../src/services/rideDispatch.service');
const rideCtrl = require('../src/controllers/ride.controller');
const driverCtrl = require('../src/controllers/driver.controller');

const mkIo = () => { const emit = jest.fn(); return { io: { to: jest.fn(() => ({ emit })) }, emit }; };
const ride = (over = {}) => ({ id: 'r1', status: 'REQUESTED', customerId: 'c1', notes: 'TARGETED:d1', payerType: 'SELF', promoCode: null, ...over });
const res = () => ({ status: jest.fn().mockReturnThis(), json: jest.fn() });

beforeEach(() => {
  jest.clearAllMocks();
  mockDb.ride.updateMany.mockResolvedValue({ count: 1 });
  mockDb.ride.findFirst.mockResolvedValue(null);   // the driver has no active ride
  mockDb.promoCode.updateMany.mockResolvedValue({ count: 1 });
  mockDb.driverProfile.findUnique.mockResolvedValue({ vehicleType: 'CAR' });
});

describe('target helpers', () => {
  test('targetedDriverId reads the id in every notes shape', () => {
    expect(dispatch.targetedDriverId('TARGETED:abc')).toBe('abc');
    expect(dispatch.targetedDriverId('TARGETED:abc|FLOORX:1.200000|please hurry')).toBe('abc');
    expect(dispatch.targetedDriverId('TARGETED:abc|note')).toBe('abc');
    expect(dispatch.targetedDriverId('')).toBeNull();
    expect(dispatch.targetedDriverId(null)).toBeNull();
    expect(dispatch.targetedDriverId('call me at the gate')).toBeNull();
  });
  test('isTargetedAtOther', () => {
    expect(dispatch.isTargetedAtOther('TARGETED:d1', 'd1')).toBe(false);
    expect(dispatch.isTargetedAtOther('TARGETED:d1', 'd2')).toBe(true);
    expect(dispatch.isTargetedAtOther('open request', 'd2')).toBe(false);
    expect(dispatch.isTargetedAtOther(null, 'd2')).toBe(false);
  });
});

describe('declineRide', () => {
  test('403 for a driver the ride was not sent to', async () => {
    mockDb.ride.findUnique.mockResolvedValue(ride());
    await expect(rideCtrl.declineRide({ params: { id: 'r1' }, user: { id: 'd2' }, app: { get: () => null } }, res()))
      .rejects.toMatchObject({ statusCode: 403 });
    expect(mockDb.ride.updateMany).not.toHaveBeenCalled();
  });
  test('404 when the ride does not exist', async () => {
    mockDb.ride.findUnique.mockResolvedValue(null);
    await expect(rideCtrl.declineRide({ params: { id: 'nope' }, user: { id: 'd1' }, app: { get: () => null } }, res()))
      .rejects.toMatchObject({ statusCode: 404 });
  });
  test('409 when the ride is no longer REQUESTED', async () => {
    mockDb.ride.findUnique.mockResolvedValue(ride({ status: 'ACCEPTED' }));
    await expect(rideCtrl.declineRide({ params: { id: 'r1' }, user: { id: 'd1' }, app: { get: () => null } }, res()))
      .rejects.toMatchObject({ statusCode: 409 });
  });
  test('success cancels the ride, releases the pay-later hold and tells the rider', async () => {
    mockDb.ride.findUnique.mockResolvedValue(ride());
    const { io, emit } = mkIo();
    const r = res();
    await rideCtrl.declineRide({ params: { id: 'r1' }, user: { id: 'd1' }, app: { get: () => io } }, r);
    expect(mockDb.ride.updateMany).toHaveBeenCalledWith({
      where: { id: 'r1', status: 'REQUESTED' },
      data:  expect.objectContaining({ status: 'CANCELLED', cancellationReason: 'Driver declined the request' }),
    });
    expect(payLater.releaseForRide).toHaveBeenCalledWith('r1');
    expect(io.to).toHaveBeenCalledWith('user:c1');
    expect(emit).toHaveBeenCalledWith('ride:cancelled', expect.objectContaining({ rideId: 'r1', declined: true, code: 'DRIVER_DECLINED', vehicleType: 'CAR' }));
    expect(notifications.notify).toHaveBeenCalledWith(expect.objectContaining({ userId: 'c1', type: 'ride_cancelled' }));
    expect(r.status).toHaveBeenCalledWith(200);
  });
  test('409 when a driver accepted between the check and the claim', async () => {
    mockDb.ride.findUnique.mockResolvedValue(ride());
    mockDb.ride.updateMany.mockResolvedValue({ count: 0 });
    await expect(rideCtrl.declineRide({ params: { id: 'r1' }, user: { id: 'd1' }, app: { get: () => null } }, res()))
      .rejects.toMatchObject({ statusCode: 409 });
    expect(payLater.releaseForRide).not.toHaveBeenCalled();
  });
});

describe('releaseUnansweredRide', () => {
  test('does nothing else when the conditional update loses the race', async () => {
    mockDb.ride.findUnique.mockResolvedValue(ride({ promoCode: 'SAVE10', payerType: 'ORGANIZATION' }));
    mockDb.ride.updateMany.mockResolvedValue({ count: 0 });
    const { io, emit } = mkIo();
    const out = await dispatch.releaseUnansweredRide({ rideId: 'r1', reason: 'DRIVER_TIMEOUT', io });
    expect(out.released).toBe(false);
    expect(corporate.cancelTrip).not.toHaveBeenCalled();
    expect(payLater.releaseForRide).not.toHaveBeenCalled();
    expect(mockDb.promoCode.updateMany).not.toHaveBeenCalled();
    expect(emit).not.toHaveBeenCalled();
  });
  test('company trip record is released only for ORGANIZATION rides', async () => {
    mockDb.ride.findUnique.mockResolvedValue(ride({ payerType: 'ORGANIZATION' }));
    await dispatch.releaseUnansweredRide({ rideId: 'r1', reason: 'DRIVER_TIMEOUT' });
    expect(corporate.cancelTrip).toHaveBeenCalledWith({ rideId: 'r1' });
    corporate.cancelTrip.mockClear();
    mockDb.ride.findUnique.mockResolvedValue(ride({ payerType: 'SELF' }));
    await dispatch.releaseUnansweredRide({ rideId: 'r1', reason: 'DRIVER_TIMEOUT' });
    expect(corporate.cancelTrip).not.toHaveBeenCalled();
  });
  test('promo use is given back only when the ride has a promo code (matched upper-case)', async () => {
    mockDb.ride.findUnique.mockResolvedValue(ride({ promoCode: 'save10' }));
    await dispatch.releaseUnansweredRide({ rideId: 'r1', reason: 'DRIVER_DECLINED' });
    expect(mockDb.promoCode.updateMany).toHaveBeenCalledWith(expect.objectContaining({
      where: expect.objectContaining({ code: 'SAVE10', currentUses: { gt: 0 } }),
      data:  { currentUses: { decrement: 1 } },
    }));
    mockDb.promoCode.updateMany.mockClear();
    mockDb.ride.findUnique.mockResolvedValue(ride({ promoCode: null }));
    await dispatch.releaseUnansweredRide({ rideId: 'r1', reason: 'DRIVER_DECLINED' });
    expect(mockDb.promoCode.updateMany).not.toHaveBeenCalled();
  });
  test('ignores a ride with no TARGETED note, and a ride that is no longer REQUESTED', async () => {
    mockDb.ride.findUnique.mockResolvedValue(ride({ notes: 'open request' }));
    expect((await dispatch.releaseUnansweredRide({ rideId: 'r1', reason: 'DRIVER_TIMEOUT' })).released).toBe(false);
    mockDb.ride.findUnique.mockResolvedValue(ride({ status: 'ACCEPTED' }));
    expect((await dispatch.releaseUnansweredRide({ rideId: 'r1', reason: 'DRIVER_TIMEOUT' })).released).toBe(false);
    expect(mockDb.ride.updateMany).not.toHaveBeenCalled();
  });
});

describe('acceptRide target check', () => {
  test('a driver the ride was not sent to is refused before anything else happens', async () => {
    mockDb.ride.findUnique.mockResolvedValue(ride({ status: 'REQUESTED', customerId: 'c1', notes: 'TARGETED:d1' }));
    mockDb.driverProfile.findUnique.mockResolvedValue({ isApproved: true, isOnline: true });
    await expect(rideCtrl.acceptRide({ params: { id: 'r1' }, user: { id: 'd2' }, app: { get: () => null } }, res()))
      .rejects.toMatchObject({ statusCode: 403 });
    expect(mockDb.ride.updateMany).not.toHaveBeenCalled();
  });
});

describe('getNearbyRequests', () => {
  test('hides rides sent to other drivers and marks the caller\'s own', async () => {
    mockDb.driverProfile.findUnique.mockResolvedValue({ isOnline: true, currentLat: 7.4, currentLng: 3.9 });
    mockDb.ride.findMany.mockResolvedValue([
      // drivers only see nearby requests, so each sample ride needs a pickup location
      ...[['a', 'TARGETED:d1|FLOORX:1.1'], ['b', null], ['c', 'gate code 12']].map(([id, notes]) => ({ id, notes, pickupLat: 7.4, pickupLng: 3.9, requestedAt: new Date(Date.now() - 3600000) })),
    ]);
    const r = res();
    await driverCtrl.getNearbyRequests({ user: { id: 'd1' } }, r);
    const where = mockDb.ride.findMany.mock.calls[0][0].where;
    expect(where.OR).toEqual([
      { notes: null },
      { NOT: { notes: { startsWith: 'TARGETED:' } } },
      { notes: { startsWith: 'TARGETED:d1' } },
    ]);
    const { requests } = r.json.mock.calls[0][0].data;
    expect(requests.map((x) => [x.id, x.targeted])).toEqual([['a', true], ['b', false], ['c', false]]);
  });
});
