jest.mock('../src/lib/prisma', () => ({}));
const svc = require('../src/services/tagAlong/tagHost.service');

const good = () => ({
  licenceNumber: 'abc12345', licenceExpiry: '2030-01-01',
  idDocUrl: 'cldp:image:jpg:runserv/tag/ids/a1', selfieUrl: 'cldp:image:jpg:runserv/tag/selfies/a2', licenceDocUrl: 'cldp:image:jpg:runserv/tag/licence/a3',
  vehicle: { plate: 'abc 123 de', make: 'Toyota', model: 'Corolla', colour: 'Silver', year: 2016, seatsOffered: 3, photoUrls: ['https://res.cloudinary.com/x/car.jpg'] },
});
const NOW = new Date('2026-12-24T10:00:00Z');

describe('validateApplication', () => {
  test('accepts a complete application and cleans it', () => {
    const r = svc.validateApplication(good(), { maxSeats: 4, now: NOW });
    expect(r.ok).toBe(true);
    expect(r.value.vehicle.plate).toBe('ABC123DE');
    expect(r.value.licenceNumber).toBe('ABC12345');
  });
  test('rejects an expired licence, a public document link and too many seats', () => {
    const a = good(); a.licenceExpiry = '2026-12-01'; a.idDocUrl = 'https://example.com/id.jpg'; a.vehicle.seatsOffered = 6;
    const r = svc.validateApplication(a, { maxSeats: 4, now: NOW });
    expect(r.ok).toBe(false);
    expect(Object.keys(r.errors)).toEqual(expect.arrayContaining(['licenceExpiry', 'idDocUrl', 'vehicle.seatsOffered']));
  });
  test('needs 1 to 4 https car photos and a sensible plate', () => {
    const a = good(); a.vehicle.photoUrls = []; a.vehicle.plate = '12';
    const r = svc.validateApplication(a, { maxSeats: 4, now: NOW });
    expect(r.errors['vehicle.photoUrls']).toBeTruthy(); expect(r.errors['vehicle.plate']).toBeTruthy();
  });
});

const fakePrisma = () => {
  const db = { hosts: [], vehicles: [] };
  return { db,
    tagHost: {
      findUnique: async ({ where, include }) => { const h = db.hosts.find((x) => (where.userId ? x.userId === where.userId : x.id === where.id)); return h ? { ...h, ...(include?.vehicles ? { vehicles: db.vehicles.filter((v) => v.hostId === h.id) } : {}) } : null; },
      create: async ({ data }) => { const h = { id: `h${db.hosts.length + 1}`, strikes: 0, ratingAvg: 0, ratingCount: 0, completedTrips: 0, ...data }; db.hosts.push(h); return h; },
      update: async ({ where, data }) => Object.assign(db.hosts.find((x) => x.id === where.id), data),
      updateMany: async ({ where, data }) => { const h = db.hosts.find((x) => x.id === where.id && x.status === where.status); if (!h) return { count: 0 }; Object.assign(h, data); return { count: 1 }; },
    },
    tagVehicle: {
      findUnique: async ({ where }) => db.vehicles.find((v) => v.plate === where.plate) || null,
      create: async ({ data }) => { db.vehicles.push({ id: `v${db.vehicles.length + 1}`, ...data }); },
      update: async ({ where, data }) => Object.assign(db.vehicles.find((v) => v.id === where.id), data),
    } };
};
const settings = { getEffectiveSettings: async () => ({ values: { tag_max_seats_per_car: 4, tag_terms_required: false } }) };
const user = { id: 'u1', phoneVerifiedAt: new Date(), countryCode: 'NG' };
const future = () => { const a = good(); a.licenceExpiry = new Date(Date.now() + 365 * 864e5).toISOString().slice(0, 10); return a; };

describe('apply and decide', () => {
  test('needs a verified phone', async () => {
    await expect(svc.apply(fakePrisma(), { ...user, phoneVerifiedAt: null }, future(), { settings })).rejects.toMatchObject({ code: 'TAG_PHONE_NOT_VERIFIED' });
  });
  test('creates a pending host with a car, and a plate cannot be shared', async () => {
    const p = fakePrisma();
    const r = await svc.apply(p, user, future(), { settings });
    expect(r.status).toBe('PENDING'); expect(r.vehicles[0].plate).toBe('ABC123DE');
    await expect(svc.apply(p, { ...user, id: 'u2' }, future(), { settings })).rejects.toMatchObject({ code: 'TAG_PLATE_TAKEN' });
  });
  test('reject needs a reason; approve works once; the host can re-apply after a rejection', async () => {
    const p = fakePrisma(); const notes = []; const audits = [];
    await svc.apply(p, user, future(), { settings });
    const base = { hostId: 'h1', admin: { id: 'a1' }, notify: async (n) => notes.push(n), audit: async (a) => audits.push(a) };
    await expect(svc.decide(p, { ...base, action: 'reject', reason: '' })).rejects.toMatchObject({ code: 'TAG_REASON_REQUIRED' });
    await svc.decide(p, { ...base, action: 'reject', reason: 'Licence photo is blurry.' });
    expect(p.db.hosts[0].status).toBe('REJECTED'); expect(notes[0].message).toContain('blurry');
    await svc.apply(p, user, future(), { settings });
    expect(p.db.hosts[0].status).toBe('PENDING'); expect(p.db.hosts[0].rejectionReason).toBeNull();
    await svc.decide(p, { ...base, action: 'approve' });
    expect(p.db.hosts[0].status).toBe('APPROVED'); expect(p.db.hosts[0].approvedBy).toBe('a1');
    await expect(svc.decide(p, { ...base, action: 'approve' })).rejects.toMatchObject({ code: 'TAG_BAD_STATE' });
    await expect(svc.apply(p, user, future(), { settings })).rejects.toMatchObject({ code: 'TAG_ALREADY_HOST' });
    expect(audits.map((a) => a.action)).toEqual(['tag_host_reject', 'tag_host_approve']);
  });
  test('suspend and reinstate', async () => {
    const p = fakePrisma(); await svc.apply(p, user, future(), { settings });
    const base = { hostId: 'h1', admin: { id: 'a1' } };
    await svc.decide(p, { ...base, action: 'approve' });
    await svc.decide(p, { ...base, action: 'suspend', reason: 'Asked a rider for cash.' });
    expect(p.db.hosts[0].status).toBe('SUSPENDED');
    await expect(svc.apply(p, user, future(), { settings })).rejects.toMatchObject({ code: 'TAG_HOST_SUSPENDED' });
    await svc.decide(p, { ...base, action: 'reinstate' });
    expect(p.db.hosts[0].status).toBe('APPROVED');
  });
});
