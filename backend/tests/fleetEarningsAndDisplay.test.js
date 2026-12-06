// Fleet earnings routing, cash netting and the vehicle shown to riders.
jest.mock('../src/lib/prisma', () => ({}));
jest.mock('../src/utils/logger', () => ({ logger: { warn: jest.fn(), info: jest.fn(), error: jest.fn() } }));

const fleetEarnings = require('../src/services/fleetEarnings');
const display = require('../src/services/fleetVehicleDisplay');
const { summariseTrips } = require('../src/services/fleet.service');
const outbox = require('../src/services/outbox.service');

describe('routeEarnings: who is paid for a trip', () => {
  test('driver on an ACTIVE fleet assignment is paid via the fleet, not their wallet', async () => {
    const db = { fleetDriverAssignment: { findFirst: jest.fn().mockResolvedValue({ id: 'A1', fleetPartnerId: 'F1', vehicleId: 'V1' }) } };
    expect(await fleetEarnings.routeEarnings(db, 'D1')).toEqual({ toFleet: true, fleetAssignmentId: 'A1', fleetPartnerId: 'F1' });
    expect(db.fleetDriverAssignment.findFirst.mock.calls[0][0].where).toEqual({ driverUserId: 'D1', status: 'ACTIVE' });
  });
  test('ordinary driver is paid in their wallet as before', async () => {
    const db = { fleetDriverAssignment: { findFirst: jest.fn().mockResolvedValue(null) } };
    expect((await fleetEarnings.routeEarnings(db, 'D1')).toFleet).toBe(false);
  });
  test('isFleetTrip: FleetTrip row, or the decision recorded in the outbox payload', async () => {
    const mk = (ft, ev) => ({ fleetTrip: { findFirst: jest.fn().mockResolvedValue(ft) }, outboxEvent: { findUnique: jest.fn().mockResolvedValue(ev) } });
    expect(await fleetEarnings.isFleetTrip(mk({ id: 1 }, null), { rideId: 'R' })).toBe(true);
    expect(await fleetEarnings.isFleetTrip(mk(null, { payload: { fleetAssignmentId: 'A1' } }), { rideId: 'R' })).toBe(true);
    expect(await fleetEarnings.isFleetTrip(mk(null, { payload: {} }), { rideId: 'R' })).toBe(false);
    expect(await fleetEarnings.isFleetTrip(mk(null, null), {})).toBe(false);
  });
  test('the completion decision is carried in the outbox payload', () => {
    const p = outbox.tripCompletedPayload({ serviceType: 'RIDE', rideId: 'R', driverUserId: 'D', fare: 1000, currency: 'NGN', completedAt: new Date(), fleetAssignmentId: 'A1' });
    expect(p.fleetAssignmentId).toBe('A1');
    expect(outbox.tripCompletedPayload({ serviceType: 'RIDE', rideId: 'R', driverUserId: 'D', fare: 1, currency: 'NGN', completedAt: new Date() }).fleetAssignmentId).toBeUndefined();
  });
});

describe('summariseTrips: cash is netted so Runserv gets its share', () => {
  const t = (fare, fee, cash) => ({ fareAmount: fare, platformFeeAmount: fee, collectedInCash: cash });
  test('non-cash trip: fare - fee', () => {
    expect(summariseTrips([t('1000.00', '100.00', false)]).netMinor).toBe(90000);
  });
  test('cash trip contributes minus the fee (fleet already holds the fare)', () => {
    const s = summariseTrips([t('1000.00', '100.00', true)]);
    expect(s.netMinor).toBe(-10000); expect(s.cashMinor).toBe(100000);
  });
  test('mixed period nets cash commission against other earnings', () => {
    const s = summariseTrips([t('1000.00', '100.00', false), t('2000.00', '200.00', true)], 0);
    expect(s.grossMinor).toBe(300000); expect(s.feeMinor).toBe(30000);
    expect(s.netMinor).toBe(90000 - 20000);
  });
});

describe('vehicle shown to riders', () => {
  const vehicle = { vehicleType: 'CAR', subType: null, make: 'Toyota', model: 'Corolla', modelYear: 2019, colour: 'Silver', registrationNumber: 'ABC-123XY', seatingCapacity: 4 };
  const profile = { vehicleType: 'CAR', vehicleMake: 'Honda', vehicleModel: 'Civic', vehicleColor: 'Red', vehiclePlate: 'OWN-999ZZ', vehiclePhotoExteriorUrl: 'https://x/own.jpg' };
  test('fleet vehicle replaces the profile car and own-car photo is dropped', () => {
    const o = display.overlayProfile(profile, vehicle);
    expect(o).toMatchObject({ vehicleMake: 'Toyota', vehicleModel: 'Corolla', vehicleColor: 'Silver', vehiclePlate: 'ABC-123XY', vehiclePhotoExteriorUrl: null });
    expect(profile.vehiclePlate).toBe('OWN-999ZZ'); // original untouched
  });
  test('only fields the public select already carries are replaced', () => {
    expect(display.overlayProfile({ vehiclePlate: 'OWN' }, vehicle)).toEqual({ vehiclePlate: 'ABC-123XY' });
  });
  test('no fleet vehicle: profile unchanged', () => {
    expect(display.overlayProfile(profile, null)).toBe(profile);
  });
  test('live trip uses the active assignment; finished trip prefers the FleetTrip vehicle', async () => {
    const db = {
      fleetDriverAssignment: { findMany: jest.fn().mockResolvedValue([{ driverUserId: 'D', startsAt: new Date('2026-01-01'), vehicle }]) },
      fleetTrip: { findMany: jest.fn().mockResolvedValue([]) },
    };
    expect((await display.vehicleForTrip(db, { driverUserId: 'D', rideId: 'R', live: true })).registrationNumber).toBe('ABC-123XY');
    // finished, not yet recorded, assignment began AFTER the trip: do not show the fleet car
    expect(await display.vehicleForTrip(db, { driverUserId: 'D', rideId: 'R', tripAt: new Date('2025-06-01') })).toBeNull();
    expect((await display.vehicleForTrip(db, { driverUserId: 'D', rideId: 'R', tripAt: new Date('2026-02-01') })).registrationNumber).toBe('ABC-123XY');
  });
});
