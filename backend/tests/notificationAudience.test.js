'use strict';
const { resolveAudience, pickTokenRows, audienceForType } = require('../src/utils/notificationAudience');

const db = (ride, delivery) => ({
  ride: { findUnique: jest.fn(async () => ride) },
  delivery: { findUnique: jest.fn(async () => delivery) },
});
const rows = [
  { token: 'c1', appVariant: 'customer' }, { token: 'd1', appVariant: 'driver' }, { token: 'old', appVariant: null },
];

describe('audience', () => {
  test('a ride message goes to the side the person is on', async () => {
    const prisma = db({ customerId: 'rider', driverId: 'drv' });
    expect(await resolveAudience(prisma, 'drv',   { type: 'ride_cancelled', data: { rideId: 'r' } })).toBe('driver');
    expect(await resolveAudience(prisma, 'rider', { type: 'ride_cancelled', data: { rideId: 'r' } })).toBe('customer');
  });
  test('deliveries use the courier side', async () => {
    const prisma = db(null, { customerId: 'a', partnerId: 'b' });
    expect(await resolveAudience(prisma, 'b', { type: 'delivery_assigned', data: { deliveryId: 'd' } })).toBe('driver');
  });
  test('customer-only types, and account/money messages', async () => {
    expect(audienceForType('cashback_awarded')).toBe('customer');
    expect(await resolveAudience(db(), 'u', { type: 'wallet_credited', data: {} })).toBe('both');
    expect(await resolveAudience(db(), 'u', { type: 'driver_approved', data: {} })).toBe('both');
  });
  test('lookup failure never blocks a message', async () => {
    const prisma = { ride: { findUnique: jest.fn(async () => { throw new Error('db'); }) } };
    expect(await resolveAudience(prisma, 'u', { type: 'ride_started', data: { rideId: 'r' } })).toBe('both');
  });
});

describe('pickTokenRows', () => {
  test('both apps installed: right app plus legacy tokens', () => {
    expect(pickTokenRows(rows, 'driver').map((r) => r.token)).toEqual(['d1', 'old']);
    expect(pickTokenRows(rows, 'customer').map((r) => r.token)).toEqual(['c1', 'old']);
  });
  test('one app installed, or audience both: everything is used', () => {
    const one = [{ token: 'c1', appVariant: 'customer' }];
    expect(pickTokenRows(one, 'driver')).toEqual(one);
    expect(pickTokenRows(rows, 'both')).toEqual(rows);
  });
  test('never ends up with nothing', () => {
    const two = [{ token: 'c1', appVariant: 'customer' }, { token: 'c2', appVariant: 'customer' }, { token: 'd1', appVariant: 'driver' }];
    expect(pickTokenRows(two.filter((r) => r.appVariant !== 'driver').concat([{ token: 'x', appVariant: 'other' }]), 'driver').length).toBeGreaterThan(0);
  });
});
