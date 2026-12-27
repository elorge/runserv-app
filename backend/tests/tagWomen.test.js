jest.mock('../src/lib/prisma', () => ({}));
const women = require('../src/services/tagAlong/tagWomen.service');
const booking = require('../src/services/tagAlong/tagBooking.service');
const page = require('../src/services/tagAlong/tagRoutePage.service');

const ON = { getEffectiveSettings: async () => ({ values: { tag_women_only_enabled: true }, currency: 'NGN' }) };
const OFF = { getEffectiveSettings: async () => ({ values: { tag_women_only_enabled: false }, currency: 'NGN' }) };
const NOW = new Date('2026-12-30T10:00:00Z');
jest.mock('../src/utils/storageRef', () => ({ ...jest.requireActual('../src/utils/storageRef'), parsePrivateRef: (r) => (String(r).startsWith('private:') ? { publicId: String(r).slice(8) } : null) }));

const db = (u = {}) => {
  const d = { u: { id: 'w1', phoneVerifiedAt: NOW, womenStatus: null, ...u } };
  return { d, user: {
    findUnique: async () => ({ ...d.u }),
    update: async ({ data }) => Object.assign(d.u, data),
    updateMany: async ({ where, data }) => { if (d.u.womenStatus !== where.womenStatus) return { count: 0 }; Object.assign(d.u, data); return { count: 1 }; },
  }, tagHost: { findUnique: async () => null }, tagBooking: { findMany: async () => [] }, tagRoute: { findMany: async () => [] } };
};
const me = { id: 'w1', countryCode: 'NG' };

describe('women verification', () => {
  test('submit needs the feature on, a selfie from the selfie folder and a verified phone', async () => {
    await expect(women.submit(db(), me, { selfieUrl: 'private:runserv/tag/selfies/a', idUrl: 'private:runserv/tag/ids/i' }, { settings: OFF })).rejects.toMatchObject({ code: 'TAG_WOMEN_OFF' });
    await expect(women.submit(db(), me, { selfieUrl: 'private:runserv/tag/ids/a' }, { settings: ON })).rejects.toMatchObject({ code: 'TAG_WOMEN_SELFIE' });
    await expect(women.submit(db(), me, { selfieUrl: 'private:runserv/tag/selfies/a', idUrl: 'private:runserv/tag/selfies/x' }, { settings: ON })).rejects.toMatchObject({ code: 'TAG_WOMEN_ID' });
    await expect(women.submit(db({ phoneVerifiedAt: null }), me, { selfieUrl: 'private:runserv/tag/selfies/a', idUrl: 'private:runserv/tag/ids/i' }, { settings: ON })).rejects.toMatchObject({ code: 'TAG_PHONE_REQUIRED' });
    const p = db();
    expect(await women.submit(p, me, { selfieUrl: 'private:runserv/tag/selfies/a', idUrl: 'private:runserv/tag/ids/i' }, { settings: ON })).toEqual({ status: 'PENDING' });
    await expect(women.submit(p, me, { selfieUrl: 'private:runserv/tag/selfies/b', idUrl: 'private:runserv/tag/ids/i' }, { settings: ON })).rejects.toMatchObject({ code: 'TAG_WOMEN_PENDING' });
  });
  test('approve, reject needs a note, and only pending can be approved', async () => {
    const p = db({ womenStatus: 'PENDING' }); const notes = [];
    await expect(women.review(p, { userId: 'w1', action: 'reject', admin: { id: 'a' }, note: '' })).rejects.toMatchObject({ code: 'TAG_REASON_REQUIRED' });
    const r = await women.review(p, { userId: 'w1', action: 'approve', admin: { id: 'a' }, notify: async (n) => notes.push(n), now: NOW });
    expect(r.status).toBe('VERIFIED'); expect(p.d.u.womenVerifiedAt).toEqual(NOW); expect(notes).toHaveLength(1);
    await expect(women.review(p, { userId: 'w1', action: 'approve', admin: { id: 'a' } })).rejects.toMatchObject({ code: 'TAG_BAD_STATE' });
  });
  test('rejected woman can send a new selfie', async () => {
    const p = db({ womenStatus: 'PENDING' });
    await women.review(p, { userId: 'w1', action: 'reject', admin: { id: 'a' }, note: 'Face not visible' });
    expect(await women.submit(p, me, { selfieUrl: 'private:runserv/tag/selfies/c', idUrl: 'private:runserv/tag/ids/i' }, { settings: ON })).toEqual({ status: 'PENDING' });
  });
  test('revoke needs verified and a note; isVerified follows', async () => {
    const p = db({ womenStatus: 'VERIFIED' });
    expect(await women.isVerified(p, 'w1')).toBe(true);
    await expect(women.review(p, { userId: 'w1', action: 'revoke', admin: { id: 'a' }, note: 'x' })).rejects.toMatchObject({ code: 'TAG_REASON_REQUIRED' });
    const r = await women.review(p, { userId: 'w1', action: 'revoke', admin: { id: 'a' }, note: 'Reported by riders' });
    expect(r).toMatchObject({ status: 'REJECTED', trips: 0, bookings: 0 });
    expect(await women.isVerified(p, 'w1')).toBe(false);
  });
});

describe('women-only booking rules', () => {
  const trip = { id: 't1', routeId: 'r1', hostId: 'h1', direction: 'OUTBOUND', departAt: new Date('2026-12-31T06:00:00Z'), seats: 2, seatsTaken: 0, seatPrice: 2000, currency: 'NGN', feePercent: 12, status: 'SCHEDULED',
    route: { id: 'r1', countryCode: 'NG', status: 'ACTIVE', womenOnly: true, pickupPoints: [{ id: 'p1', label: 'Gate', lat: 6.5, lng: 3.1, sortOrder: 0, offsetMinutes: 0 }] }, host: { id: 'h1', userId: 'host1', status: 'APPROVED' } };
  const mkp = (status) => ({ user: { findUnique: async () => ({ id: 'c1', phoneVerifiedAt: NOW, isSuspended: false, countryCode: 'NG', firstName: 'Chi', womenStatus: status }) }, tagTrip: { findUnique: async () => trip } });
  const settings = { getEffectiveSettings: async () => ({ values: { tag_terms_required: false, tag_booking_cutoff_minutes: 15 }, currency: 'NGN' }) };
  test('an unverified rider cannot book a women-only trip', async () => {
    await expect(booking.prepareLeg(mkp(null), { id: 'c1' }, 't1', {}, { settings, now: NOW })).rejects.toMatchObject({ code: 'TAG_WOMEN_ONLY' });
    await expect(booking.prepareLeg(mkp('PENDING'), { id: 'c1' }, 't1', {}, { settings, now: NOW })).rejects.toMatchObject({ code: 'TAG_WOMEN_ONLY' });
  });
  test('a verified rider passes the check', async () => {
    const leg = await booking.prepareLeg(mkp('VERIFIED'), { id: 'c1' }, 't1', {}, { settings, now: NOW });
    expect(leg.trip.id).toBe('t1');
  });
  test('women-only routes are never shown on the public share page', async () => {
    const r = { id: 'abc-12345678', status: 'ACTIVE', womenOnly: true };
    expect(await page.load({ tagRoute: { findUnique: async () => r } }, r.id)).toBeNull();
  });
});
