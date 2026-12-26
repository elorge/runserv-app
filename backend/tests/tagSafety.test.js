jest.mock('../src/lib/prisma', () => ({}));
const safety = require('../src/services/tagAlong/tagSafety.service');

const T0 = new Date('2026-12-28T06:00:00Z');
const VALUES = { tag_emergency_number: '112', tag_sos_phone: '0800-RUNSERV', tag_rating_window_days: 7, tag_rating_min_count: 3, tag_min_host_rating: 3.5 };
const settings = { getEffectiveSettings: async () => ({ values: VALUES }) };

const match = (row, where = {}) => Object.entries(where).every(([k, v]) => {
  if (v === undefined) return true; const x = row[k];
  if (v && typeof v === 'object' && !(v instanceof Date)) { if ('in' in v) return v.in.includes(x); if ('gte' in v) return x >= v.gte; return true; }
  return v === null ? (x === null || x === undefined) : x === v;
});
const mk = () => {
  const hostUser = { id: 'hu', firstName: 'Ade', lastName: 'Driver', phone: '0801' };
  const host = { id: 'h1', userId: 'hu', user: hostUser, status: 'APPROVED', ratingAvg: 0, ratingCount: 0 };
  const route = { countryCode: 'NG', originLabel: 'Agbara', destLabel: 'CMS', vehicle: { plate: 'ABC-123', colour: 'Blue', make: 'Toyota', model: 'Corolla' } };
  const trip = { id: 't1', hostId: 'h1', host, route, direction: 'OUTBOUND', status: 'IN_PROGRESS', departAt: T0, completedAt: null, lastLat: 6.5, lastLng: 3.1, lastLocationAt: new Date(T0.getTime() - 60000) };
  const db = { trip, bookings: [{ id: 'booking-0001', tripId: 't1', commuterId: 'c1', status: 'BOARDED', commuter: { id: 'c1', firstName: 'Tola', lastName: 'R', phone: '0802' }, ratingByCommuter: null, ratingByHost: null, trip }], reports: [], events: [], host };
  const upd = (rows, data) => rows.forEach((r) => Object.assign(r, data));
  const prisma = { db,
    tagTrip: { findUnique: async ({ where }) => (where.id === 't1' ? trip : null) },
    tagBooking: { findUnique: async ({ where }) => db.bookings.find((b) => b.id === where.id) || null, findFirst: async ({ where }) => db.bookings.find((b) => b.tripId === where.tripId && b.commuterId === where.commuterId && (!where.status || where.status.in.includes(b.status))) || null,
      updateMany: async ({ where, data }) => { const bs = db.bookings.filter((b) => match(b, where)); upd(bs, data); return { count: bs.length }; } },
    tagHost: { findUnique: async () => host, update: async ({ data }) => upd([host], data), updateMany: async ({ where, data }) => { const ok = host.status === where.status; if (ok) upd([host], data); return { count: ok ? 1 : 0 }; } },
    tagReport: { findFirst: async ({ where }) => db.reports.find((r) => r.tripId === where.tripId && r.reporterId === where.reporterId && r.kind === where.kind && r.status === where.status) || null,
      create: async ({ data }) => { const r = { id: `r${db.reports.length + 1}`, status: 'OPEN', createdAt: new Date(), ...data }; db.reports.push(r); return r; },
      count: async ({ where }) => db.reports.filter((r) => r.reporterId === where.reporterId).length,
      findMany: async () => db.reports.map((r) => ({ ...r, trip })), updateMany: async ({ where, data }) => { const rs = db.reports.filter((r) => r.id === where.id && r.status === where.status); upd(rs, data); return { count: rs.length }; },
      findUnique: async ({ where }) => { const r = db.reports.find((x) => x.id === where.id); return r ? { ...r, trip } : null; } },
    user: { findMany: async () => [{ id: 'c1', firstName: 'Tola', lastName: 'R', phone: '0802', publicId: 'RS-1' }] },
    tagTripEvent: { create: async ({ data }) => { db.events.push(data); } },
  };
  return prisma;
};

describe('share my trip', () => {
  test('token round-trips, tampering is refused', () => {
    const t = safety.shareToken('booking-12345678'); expect(safety.parseToken(t)).toBe('booking-12345678');
    expect(safety.parseToken(t.slice(0, -1) + (t.endsWith('a') ? 'b' : 'a'))).toBeNull(); expect(safety.parseToken('nonsense')).toBeNull();
    expect(safety.parseToken(`other-id-123456.${t.split('.')[1]}`)).toBeNull();
  });
  test('only the rider gets a link; the public view has no phone numbers and shows the car while moving', async () => {
    const p = mk();
    await expect(safety.shareLink(p, { id: 'zzz' }, 'booking-0001')).rejects.toMatchObject({ code: 'TAG_NOT_FOUND' });
    const { token, url } = await safety.shareLink(p, { id: 'c1' }, 'booking-0001'); expect(url).toContain(`/api/tag/share/${token}/page`);
    const v = await safety.sharedView(p, token, { now: T0 });
    expect(v).toMatchObject({ state: 'moving', boarded: true, riderName: 'Tola', driverName: 'Ade', vehicle: { plate: 'ABC-123' } }); expect(v.location).toMatchObject({ lat: 6.5 });
    expect(JSON.stringify(v)).not.toMatch(/0801|0802/);
  });
  test('link stops working two hours after the trip ends; cancelled trips say so', async () => {
    const p = mk(); const { token } = await safety.shareLink(p, { id: 'c1' }, 'booking-0001');
    Object.assign(p.db.trip, { status: 'COMPLETED', completedAt: T0 });
    expect((await safety.sharedView(p, token, { now: new Date(T0.getTime() + 3600000) })).state).toBe('done');
    expect((await safety.sharedView(p, token, { now: new Date(T0.getTime() + 3 * 3600000) })).state).toBe('expired');
    p.db.trip.status = 'CANCELLED'; expect((await safety.sharedView(p, token, { now: T0 })).state).toBe('cancelled');
  });
  test('the page puts only the validated token into the HTML', () => {
    const html = safety.sharePage('abc-1234567.deadbeef'); expect(html).toContain('"abc-1234567.deadbeef"'); expect(html).not.toContain('<script src');
  });
});

describe('SOS', () => {
  const opsAlert = () => ({ raiseAndDeliver: jest.fn().mockResolvedValue({ created: true }) });
  test('rider SOS saves a report with the locations, alerts staff critically and returns 112 first', async () => {
    const p = mk(); const o = opsAlert();
    const r = await safety.sos(p, { id: 'c1' }, { tripId: 't1', lat: 6.51, lng: 3.12 }, { settings, opsAlert: o });
    expect(r).toMatchObject({ emergencyNumber: '112', staffPhone: '0800-RUNSERV', repeated: false });
    const rep = p.db.reports[0]; expect(rep).toMatchObject({ kind: 'SOS', reporterId: 'c1', againstUserId: 'hu' }); expect(JSON.parse(rep.details)).toMatchObject({ role: 'RIDER', phoneLocation: { lat: 6.51 }, carLocation: { lat: 6.5 } });
    expect(o.raiseAndDeliver).toHaveBeenCalledWith(expect.objectContaining({ severity: 'CRITICAL', kind: 'TAG_SOS' }));
    expect(o.raiseAndDeliver.mock.calls[0][0].message).toContain('ABC-123');
  });
  test('a second tap returns the same report; the host can press it too; strangers cannot', async () => {
    const p = mk(); const o = opsAlert();
    const a = await safety.sos(p, { id: 'c1' }, { tripId: 't1' }, { settings, opsAlert: o }); const b = await safety.sos(p, { id: 'c1' }, { tripId: 't1' }, { settings, opsAlert: o });
    expect(b).toMatchObject({ repeated: true, reportId: a.reportId }); expect(o.raiseAndDeliver).toHaveBeenCalledTimes(1);
    expect((await safety.sos(p, { id: 'hu' }, { tripId: 't1' }, { settings, opsAlert: o })).repeated).toBe(false);
    await expect(safety.sos(p, { id: 'nobody' }, { tripId: 't1' }, { settings, opsAlert: o })).rejects.toMatchObject({ code: 'TAG_NOT_ALLOWED' });
  });
  test('the report is saved even if staff alert delivery breaks', async () => {
    const p = mk(); const o = { raiseAndDeliver: jest.fn().mockRejectedValue(new Error('boom')) };
    expect((await safety.sos(p, { id: 'c1' }, { tripId: 't1' }, { settings, opsAlert: o })).reportId).toBeTruthy();
  });
});

describe('reports', () => {
  test('validates the kind, needs a description for OTHER, limits per day, and only trip members can report', async () => {
    const p = mk();
    await expect(safety.report(p, { id: 'c1' }, { tripId: 't1', kind: 'NOPE' })).rejects.toMatchObject({ code: 'TAG_BAD_REPORT' });
    await expect(safety.report(p, { id: 'c1' }, { tripId: 't1', kind: 'OTHER', details: 'x' })).rejects.toMatchObject({ code: 'TAG_BAD_REPORT' });
    await expect(safety.report(p, { id: 'zzz' }, { tripId: 't1', kind: 'BEHAVIOUR' })).rejects.toMatchObject({ code: 'TAG_NOT_ALLOWED' });
    for (let i = 0; i < 5; i += 1) await safety.report(p, { id: 'c1' }, { tripId: 't1', kind: 'UNSAFE_DRIVING' });
    await expect(safety.report(p, { id: 'c1' }, { tripId: 't1', kind: 'UNSAFE_DRIVING' })).rejects.toMatchObject({ code: 'TAG_RATE_LIMIT' });
    expect(p.db.reports[0]).toMatchObject({ againstUserId: 'hu' });
  });
});

describe('ratings', () => {
  const done = (p) => { Object.assign(p.db.trip, { status: 'COMPLETED', completedAt: T0 }); p.db.bookings[0].status = 'COMPLETED'; };
  const o = () => ({ raiseAndDeliver: jest.fn().mockResolvedValue({}) });
  test('only after completion, 1 to 5, once, inside the window', async () => {
    const p = mk();
    await expect(safety.rate(p, { id: 'c1' }, 'booking-0001', { stars: 5 }, { settings, opsAlert: o() })).rejects.toMatchObject({ code: 'TAG_BAD_STATE' });
    done(p);
    await expect(safety.rate(p, { id: 'c1' }, 'booking-0001', { stars: 6 }, { settings })).rejects.toMatchObject({ code: 'TAG_BAD_RATING' });
    expect((await safety.rate(p, { id: 'c1' }, 'booking-0001', { stars: 4 }, { settings, opsAlert: o(), now: new Date(T0.getTime() + 3600000) })).hostAverage).toBe(4);
    await expect(safety.rate(p, { id: 'c1' }, 'booking-0001', { stars: 5 }, { settings, opsAlert: o(), now: new Date(T0.getTime() + 3600000) })).rejects.toMatchObject({ code: 'TAG_ALREADY_RATED' });
    const q = mk(); done(q);
    await expect(safety.rate(q, { id: 'c1' }, 'booking-0001', { stars: 5 }, { settings, now: new Date(T0.getTime() + 9 * 86400000) })).rejects.toMatchObject({ code: 'TAG_RATING_CLOSED' });
  });
  test('the host rates the rider, which does not touch the host average', async () => {
    const p = mk(); done(p);
    expect(await safety.rate(p, { id: 'hu' }, 'booking-0001', { stars: 2 }, { settings, now: T0 })).toEqual({ rated: true });
    expect(p.db.bookings[0].ratingByHost).toBe(2); expect(p.db.host.ratingCount).toBe(0);
  });
  test('running average, and a host under the minimum after enough ratings is paused', async () => {
    const p = mk(); const ops = o(); const n = jest.fn().mockResolvedValue();
    for (let i = 0; i < 3; i += 1) { done(p); p.db.bookings[0].ratingByCommuter = null; await safety.rate(p, { id: 'c1' }, 'booking-0001', { stars: i === 2 ? 1 : 3 }, { settings, opsAlert: ops, notify: n, now: T0 }); if (i < 2) expect(p.db.host.status).toBe('APPROVED'); }
    expect(p.db.host).toMatchObject({ ratingCount: 3, status: 'SUSPENDED' }); expect(p.db.host.ratingAvg).toBeCloseTo(2.33, 2);
    expect(ops.raiseAndDeliver).toHaveBeenCalled(); expect(n).toHaveBeenCalled();
  });
});

describe('staff reports', () => {
  test('list shows reporter and against; resolve needs a note, closes once, can suspend the host', async () => {
    const p = mk(); await safety.report(p, { id: 'c1' }, { tripId: 't1', kind: 'BEHAVIOUR', details: 'rude' });
    const list = await safety.adminReports(p, { status: 'OPEN' }); expect(list.reports[0]).toMatchObject({ kind: 'BEHAVIOUR', reporter: { name: 'Tola R' } });
    await expect(safety.resolveReport(p, { id: 'a1' }, 'r1', { resolution: 'ok' })).rejects.toMatchObject({ code: 'TAG_REASON_REQUIRED' });
    expect(await safety.resolveReport(p, { id: 'a1' }, 'r1', { resolution: 'Spoke to the host', suspendHost: true })).toMatchObject({ status: 'RESOLVED', suspended: true });
    await expect(safety.resolveReport(p, { id: 'a1' }, 'r1', { resolution: 'Again please' })).rejects.toMatchObject({ code: 'TAG_BAD_STATE' });
  });
});
