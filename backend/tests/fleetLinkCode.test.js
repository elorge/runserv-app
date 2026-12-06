// Driver "fleet code": a short single-use code the driver gives a fleet owner so the owner can link them without typing an email.
const mockDb = {
  fleetLinkCode: { updateMany: jest.fn(), create: jest.fn(), findFirst: jest.fn() },
  fleetDriverAssignment: { findFirst: jest.fn() },
  user: { findUnique: jest.fn() },
};
jest.mock('../src/lib/prisma', () => mockDb);
jest.mock('../src/utils/logger', () => ({ logger: { warn: jest.fn(), info: jest.fn(), error: jest.fn() } }));
const mockFleet = { assertDriverApproved: jest.fn() };
jest.mock('../src/services/fleet.service', () => mockFleet);

const svc = require('../src/services/fleetLinkCode.service');
const NOW = new Date('2026-12-05T10:00:00Z');

beforeEach(() => {
  jest.clearAllMocks();
  mockFleet.assertDriverApproved.mockResolvedValue({});
  mockDb.fleetDriverAssignment.findFirst.mockResolvedValue(null);
  mockDb.fleetLinkCode.updateMany.mockResolvedValue({ count: 0 });
  mockDb.fleetLinkCode.create.mockResolvedValue({});
});

describe('code format', () => {
  test('generated codes use only the unambiguous alphabet and are 8 long', () => {
    for (let i = 0; i < 200; i += 1) {
      const c = svc.generate();
      expect(c).toHaveLength(8);
      expect([...c].every((ch) => svc.ALPHABET.includes(ch))).toBe(true);
    }
    expect(svc.ALPHABET).not.toMatch(/[01OIL]/);
  });
  test('normalise accepts any case, spaces and dashes; rejects anything that cannot be a code', () => {
    expect(svc.normalise('k7qm-4txd')).toBe('K7QM4TXD');
    expect(svc.normalise(' K7QM 4TXD ')).toBe('K7QM4TXD');
    expect(svc.normalise('K7QM4TX')).toBeNull();        // too short
    expect(svc.normalise('K7QM4TX0')).toBeNull();       // 0 is not in the alphabet
    expect(svc.normalise(undefined)).toBeNull();
    expect(svc.format('K7QM4TXD')).toBe('K7QM-4TXD');
  });
  test('only a keyed hash is stored, never the code', () => {
    expect(svc.hashOf('K7QM4TXD')).toMatch(/^[0-9a-f]{64}$/);
    expect(svc.hashOf('K7QM4TXD')).not.toContain('K7QM');
  });
});

describe('issue (driver side)', () => {
  test('creates a code valid for 48 hours and cancels the older unused one', async () => {
    const out = await svc.issue('d1', NOW);
    expect(out.code).toMatch(/^[A-Z2-9]{4}-[A-Z2-9]{4}$/);
    expect(out.expiresAt).toEqual(new Date(NOW.getTime() + 48 * 3600 * 1000));
    expect(mockDb.fleetLinkCode.updateMany.mock.calls[0][0]).toMatchObject({ where: { userId: 'd1', usedAt: null }, data: { expiresAt: NOW } });
    const stored = mockDb.fleetLinkCode.create.mock.calls[0][0].data;
    expect(stored.codeHash).toBe(svc.hashOf(svc.normalise(out.code)));
    expect(JSON.stringify(stored)).not.toContain(svc.normalise(out.code));
  });
  test('refused for a driver who is not approved (the fleet linking rules still apply)', async () => {
    mockFleet.assertDriverApproved.mockRejectedValue(Object.assign(new Error('not approved'), { statusCode: 403 }));
    await expect(svc.issue('d1', NOW)).rejects.toMatchObject({ statusCode: 403 });
    expect(mockDb.fleetLinkCode.create).not.toHaveBeenCalled();
  });
  test('refused for a driver already on a fleet vehicle', async () => {
    mockDb.fleetDriverAssignment.findFirst.mockResolvedValue({ id: 'a1' });
    await expect(svc.issue('d1', NOW)).rejects.toMatchObject({ statusCode: 409 });
  });
  test('draws again on the rare duplicate hash', async () => {
    mockDb.fleetLinkCode.create.mockRejectedValueOnce(Object.assign(new Error('dup'), { code: 'P2002' })).mockResolvedValueOnce({});
    await expect(svc.issue('d1', NOW)).resolves.toHaveProperty('code');
    expect(mockDb.fleetLinkCode.create).toHaveBeenCalledTimes(2);
  });
});

describe('preview (fleet side, step 1)', () => {
  const live = { userId: 'd1', expiresAt: new Date('2026-12-07') };
  const user = { firstName: 'Ada', lastName: 'Obi', profileImage: 'https://x/ada.jpg', phone: '+2348012345678', isActive: true, driverProfile: { isApproved: true, vehicleType: 'CAR' } };
  test('shows name, photo and last 3 phone digits; never email, full phone or user id', async () => {
    mockDb.fleetLinkCode.findFirst.mockResolvedValue(live); mockDb.user.findUnique.mockResolvedValue(user);
    const out = await svc.preview('k7qm-4txd', NOW);
    expect(out).toEqual({ kind: 'DRIVER', firstName: 'Ada', lastName: 'Obi', photoUrl: 'https://x/ada.jpg', phoneEnding: '678', driverVehicleType: 'CAR', expiresAt: live.expiresAt });
    expect(JSON.stringify(out)).not.toMatch(/d1|08012345678|@/);
    expect(mockDb.fleetLinkCode.findFirst.mock.calls[0][0].where).toMatchObject({ usedAt: null, expiresAt: { gt: NOW } });
  });
  test.each([['malformed', 'zzz'], ['unknown / expired / used', 'K7QM4TXD']])('%s code gives the same generic 404', async (_n, input) => {
    mockDb.fleetLinkCode.findFirst.mockResolvedValue(null);
    await expect(svc.preview(input, NOW)).rejects.toMatchObject({ statusCode: 404 });
  });
  test('a driver who has since been suspended or un-approved is not revealed', async () => {
    mockDb.fleetLinkCode.findFirst.mockResolvedValue(live);
    mockDb.user.findUnique.mockResolvedValue({ ...user, driverProfile: { isApproved: false } });
    await expect(svc.preview('K7QM4TXD', NOW)).rejects.toMatchObject({ statusCode: 404 });
  });
});

describe('couriers', () => {
  const live = { userId: 'c1', expiresAt: new Date('2026-12-07') };
  test('a courier code previews as a COURIER with their name and vehicle type', async () => {
    mockDb.fleetLinkCode.findFirst.mockResolvedValue(live);
    mockDb.user.findUnique.mockResolvedValue({ firstName: 'Tunde', lastName: 'Ade', profileImage: null, phone: '+2348099999111', isActive: true, driverProfile: null, deliveryProfile: { isApproved: true, vehicleType: 'BIKE' } });
    expect(await svc.preview('K7QM4TXD', NOW)).toMatchObject({ kind: 'COURIER', firstName: 'Tunde', phoneEnding: '111', driverVehicleType: 'BIKE' });
  });
  test('an un-approved courier is not revealed', async () => {
    mockDb.fleetLinkCode.findFirst.mockResolvedValue(live);
    mockDb.user.findUnique.mockResolvedValue({ firstName: 'T', lastName: 'A', phone: null, isActive: true, driverProfile: null, deliveryProfile: { isApproved: false, vehicleType: 'BIKE' } });
    await expect(svc.preview('K7QM4TXD', NOW)).rejects.toMatchObject({ statusCode: 404 });
  });
  test('a driver code still previews as a DRIVER', async () => {
    mockDb.fleetLinkCode.findFirst.mockResolvedValue({ userId: 'd1', expiresAt: new Date('2026-12-07') });
    mockDb.user.findUnique.mockResolvedValue({ firstName: 'Ada', lastName: 'Obi', phone: null, isActive: true, driverProfile: { isApproved: true, vehicleType: 'CAR' }, deliveryProfile: null });
    expect((await svc.preview('K7QM4TXD', NOW)).kind).toBe('DRIVER');
  });
});

describe('claim / release (fleet side, step 2)', () => {
  test('uses the code atomically and records which fleet used it', async () => {
    mockDb.fleetLinkCode.updateMany.mockResolvedValueOnce({ count: 1 });
    mockDb.fleetLinkCode.findFirst.mockResolvedValue({ id: 'c1', userId: 'd1' });
    expect(await svc.claim('K7QM-4TXD', 'fleetA', NOW)).toEqual({ id: 'c1', userId: 'd1' });
    expect(mockDb.fleetLinkCode.updateMany.mock.calls[0][0]).toMatchObject({ where: { usedAt: null, expiresAt: { gt: NOW } }, data: { usedAt: NOW, usedByFleetId: 'fleetA' } });
  });
  test('a second fleet using the same code loses the race and gets a 404', async () => {
    mockDb.fleetLinkCode.updateMany.mockResolvedValueOnce({ count: 0 });
    await expect(svc.claim('K7QM4TXD', 'fleetB', NOW)).rejects.toMatchObject({ statusCode: 404 });
  });
  test('release gives the code back', async () => {
    await svc.release('c1');
    expect(mockDb.fleetLinkCode.updateMany).toHaveBeenCalledWith({ where: { id: 'c1' }, data: { usedAt: null, usedByFleetId: null } });
  });
});
