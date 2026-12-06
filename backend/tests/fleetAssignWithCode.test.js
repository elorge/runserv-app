// The fleet controller: lookup is read-only; assigning with a code uses it up and gives it back if the link is refused.
const mockLink = { preview: jest.fn(), claim: jest.fn(), release: jest.fn() };
const mockFleet = { assignDriver: jest.fn() };
jest.mock('../src/lib/prisma', () => ({}));
jest.mock('../src/utils/auditLog', () => ({ logActivity: jest.fn() }));
jest.mock('../src/services/fleetLinkCode.service', () => mockLink);
jest.mock('../src/services/fleet.service', () => mockFleet);
jest.mock('../src/services/fleetCompliance', () => ({ vehicleCompliance: jest.fn() }));
jest.mock('../src/services/fleetTeam.service', () => ({}), { virtual: true });

const c = require('../src/controllers/fleet.controller');
const mkRes = () => { const r = {}; r.status = jest.fn(() => r); r.json = jest.fn(() => r); return r; };
const req = (body, role = 'OPERATIONS') => ({ body, user: { id: 'u1' }, fleet: { fleetPartnerId: 'F1', fleetPartner: { id: 'F1' }, member: { role } } });

beforeEach(() => { jest.clearAllMocks(); });

test('lookup shows the driver and writes nothing; a viewer cannot look up', async () => {
  mockLink.preview.mockResolvedValue({ firstName: 'Ada' });
  const res = mkRes();
  await c.lookupDriver(req({ code: 'K7QM-4TXD' }), res);
  expect(res.json).toHaveBeenCalledWith({ success: true, data: { driver: { firstName: 'Ada' } } });
  expect(mockLink.claim).not.toHaveBeenCalled();
  await expect(c.lookupDriver(req({ code: 'K7QM-4TXD' }, 'VIEWER'), mkRes())).rejects.toMatchObject({ statusCode: 403 });
});

test('assign with a code: claims it for this fleet, links the driver the code belongs to', async () => {
  mockLink.claim.mockResolvedValue({ id: 'c1', userId: 'd1' });
  mockFleet.assignDriver.mockResolvedValue({ id: 'A1' });
  const res = mkRes();
  await c.assign(req({ vehicleId: 'v1', driverCode: 'K7QM-4TXD' }), res);
  expect(mockLink.claim).toHaveBeenCalledWith('K7QM-4TXD', 'F1');
  expect(mockFleet.assignDriver).toHaveBeenCalledWith(expect.objectContaining({ vehicleId: 'v1', driverUserId: 'd1' }));
  expect(res.status).toHaveBeenCalledWith(201);
  expect(mockLink.release).not.toHaveBeenCalled();
});

test('if the link is refused (e.g. vehicle not compliant) the code is given back, not wasted', async () => {
  mockLink.claim.mockResolvedValue({ id: 'c1', userId: 'd1' });
  mockLink.release.mockResolvedValue({});
  mockFleet.assignDriver.mockRejectedValue(Object.assign(new Error('Vehicle not dispatchable'), { statusCode: 409 }));
  await expect(c.assign(req({ vehicleId: 'v1', driverCode: 'K7QM-4TXD' }), mkRes())).rejects.toMatchObject({ statusCode: 409 });
  expect(mockLink.release).toHaveBeenCalledWith('c1');
});

test('a bad code never reaches assignDriver', async () => {
  mockLink.claim.mockRejectedValue(Object.assign(new Error('not found'), { statusCode: 404 }));
  await expect(c.assign(req({ vehicleId: 'v1', driverCode: 'NOPE' }), mkRes())).rejects.toMatchObject({ statusCode: 404 });
  expect(mockFleet.assignDriver).not.toHaveBeenCalled();
});
