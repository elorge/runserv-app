// Staff fleet label.
jest.mock('../src/lib/prisma', () => ({}));
jest.mock('../src/utils/logger', () => ({ logger: { warn: jest.fn(), info: jest.fn(), error: jest.fn() } }));

const { attachFleet, affiliationMap } = require('../src/services/fleetAffiliation');

describe('staff fleet label', () => {
  const assignment = { id: 'A1', driverUserId: 'D1', fleetPartnerId: 'F1', startsAt: new Date('2026-10-01'),
    fleetPartner: { legalName: 'Acme Logistics Ltd', tradingName: 'Acme', status: 'ACTIVE', verificationStatus: 'VERIFIED' },
    vehicle: { id: 'V1', registrationNumber: 'ABC-123XY', make: 'Toyota', model: 'Corolla', colour: 'Silver' } };
  test('one batched query; fleet drivers are labelled, independent drivers get null', async () => {
    const db = { fleetDriverAssignment: { findMany: jest.fn().mockResolvedValue([assignment]) } };
    const rows = await attachFleet(db, [{ id: 'p1', userId: 'D1' }, { id: 'p2', userId: 'D2' }], (r) => r.userId);
    expect(db.fleetDriverAssignment.findMany).toHaveBeenCalledTimes(1);
    expect(db.fleetDriverAssignment.findMany.mock.calls[0][0].where).toEqual({ driverUserId: { in: ['D1', 'D2'] }, status: 'ACTIVE' });
    expect(rows[0].fleetAffiliation).toMatchObject({ fleetPartnerId: 'F1', fleetName: 'Acme', fleetStatus: 'ACTIVE', fleetVerified: true, vehicle: { registrationNumber: 'ABC-123XY' } });
    expect(rows[1].fleetAffiliation).toBeNull();
  });
  test('no ids (e.g. a page of customers) means no query at all', async () => {
    const db = { fleetDriverAssignment: { findMany: jest.fn() } };
    expect((await affiliationMap(db, [null, undefined])).size).toBe(0);
    expect(db.fleetDriverAssignment.findMany).not.toHaveBeenCalled();
  });
});
