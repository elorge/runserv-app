'use strict';
const mockDb = { user: { findMany: jest.fn(), count: jest.fn() }, fleetDriverAssignment: { findMany: jest.fn().mockResolvedValue([]) } };   // staff list also labels fleet drivers
jest.mock('../src/lib/prisma', () => mockDb);
jest.mock('../src/utils/auditLog', () => ({ logActivity: jest.fn() }));

const { getUsers } = require('../src/controllers/admin.controller');

const call = async (query = {}, user = { id: 'a1', role: 'SUPER_ADMIN' }) => {
  const res = { status: jest.fn().mockReturnThis(), json: jest.fn() };
  await getUsers({ query, user }, res);
  return res.json.mock.calls[0][0].data;
};
const row = (over) => ({ id: 'u', role: 'CUSTOMER', driverProfile: null, deliveryProfile: null, ...over });

beforeEach(() => {
  jest.clearAllMocks();
  mockDb.user.count.mockResolvedValue(0);
  mockDb.user.findMany.mockResolvedValue([]);
});

describe('admin users: pending applicants', () => {
  test('?applicant=pending asks for unapproved, unrejected earners (and not deleted accounts)', async () => {
    await call({ applicant: 'pending' });
    const where = mockDb.user.findMany.mock.calls[0][0].where;
    expect(where.isDeleted).toBe(false);
    expect(where.AND[0].OR).toEqual([
      { role: 'DRIVER',           OR: [{ driverProfile: null },   { driverProfile:   { isApproved: false, isRejected: false } }] },
      { role: 'DELIVERY_PARTNER', OR: [{ deliveryProfile: null }, { deliveryProfile: { isApproved: false, isRejected: false } }] },
    ]);
  });
  test('the filter does not collide with search (search keeps its own OR)', async () => {
    await call({ applicant: 'pending', search: 'ada' });
    const where = mockDb.user.findMany.mock.calls[0][0].where;
    expect(where.OR).toHaveLength(4);
    expect(where.AND).toHaveLength(1);
  });
  test('department scoping matches Incomplete Applications', async () => {
    const rolesOf = () => mockDb.user.findMany.mock.calls.at(-1)[0].where.AND.find((c) => c.OR).OR.map((c) => c.role);
    await call({ applicant: 'pending' }, { id: 'a2', role: 'ADMIN', adminDepartment: 'RIDES' });
    expect(rolesOf()).toEqual(['DRIVER']);
    await call({ applicant: 'pending' }, { id: 'a3', role: 'ADMIN', adminDepartment: 'DELIVERIES' });
    expect(rolesOf()).toEqual(['DELIVERY_PARTNER']);
    await call({ applicant: 'pending' }, { id: 'a4', role: 'ADMIN', adminDepartment: 'SUPPORT' });
    expect(rolesOf()).toEqual(['DRIVER', 'DELIVERY_PARTNER']);
    await call({ applicant: 'pending' }, { id: 'a5', role: 'ADMIN', adminDepartment: null });
    expect(rolesOf()).toEqual(['DRIVER', 'DELIVERY_PARTNER']);
  });
  test('the normal list hides the earner role the department does not handle', async () => {
    const andOf = () => mockDb.user.findMany.mock.calls.at(-1)[0].where.AND;
    await call({}, { id: 'a2', role: 'ADMIN', adminDepartment: 'RIDES' });
    expect(andOf()).toEqual([{ role: { notIn: ['DELIVERY_PARTNER'] } }]);
    await call({}, { id: 'a3', role: 'ADMIN', adminDepartment: 'DELIVERIES' });
    expect(andOf()).toEqual([{ role: { notIn: ['DRIVER'] } }]);
    await call({ role: 'DELIVERY_PARTNER' }, { id: 'a2', role: 'ADMIN', adminDepartment: 'RIDES' });
    expect(andOf()).toEqual([{ role: { notIn: ['DELIVERY_PARTNER'] } }]);   // explicit ?role= cannot override it
    await call({}, { id: 'a1', role: 'SUPER_ADMIN' });
    expect(mockDb.user.findMany.mock.calls.at(-1)[0].where.AND).toBeUndefined();
  });
  test('without the param nothing changes', async () => {
    await call({});
    const where = mockDb.user.findMany.mock.calls[0][0].where;
    expect(where.AND).toBeUndefined();
    expect(where.isDeleted).toBeUndefined();
  });
  test('rows carry applicationStatus and no raw profile rows', async () => {
    mockDb.user.findMany.mockResolvedValue([
      row({ id: '1', role: 'CUSTOMER' }),
      row({ id: '2', role: 'DRIVER' }),
      row({ id: '3', role: 'DRIVER', driverProfile: { isApproved: false, isRejected: false, documentsUploadedAt: null } }),
      row({ id: '4', role: 'DRIVER', driverProfile: { isApproved: false, isRejected: false, documentsUploadedAt: new Date() } }),
      row({ id: '5', role: 'DRIVER', driverProfile: { isApproved: true,  isRejected: false, documentsUploadedAt: new Date() } }),
      row({ id: '6', role: 'DELIVERY_PARTNER', deliveryProfile: { isApproved: false, isRejected: true, documentsUploadedAt: new Date() } }),
    ]);
    const { users } = await call();
    expect(users.map((u) => u.applicationStatus)).toEqual([null, 'NOT_STARTED', 'DOCS_PENDING', 'IN_REVIEW', 'APPROVED', 'REJECTED']);
    expect(users[0]).not.toHaveProperty('driverProfile');
    expect(users[0]).not.toHaveProperty('deliveryProfile');
  });
});
