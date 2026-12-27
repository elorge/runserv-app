jest.mock('../src/lib/prisma', () => ({}));
const alerts = require('../src/services/tagAlong/tagAlert.service');
const ref = require('../src/services/tagAlong/tagReferral.service');
const page = require('../src/services/tagAlong/tagRoutePage.service');

const VALUES = { tag_alerts_enabled: true, tag_alert_radius_km: 5, tag_referral_enabled: true, tag_referral_credit_amount: 500, tag_referral_monthly_cap: 2 };
const settings = { getEffectiveSettings: async () => ({ values: VALUES, currency: 'NGN' }) };
const NOW = new Date('2026-12-28T10:00:00Z');

const alertDb = () => {
  const d = { alerts: [], hits: [] };
  return { d,
    tagRouteAlert: {
      findMany: async ({ where }) => d.alerts.filter((a) => (!where.userId || a.userId === where.userId) && (!where.countryCode || a.countryCode === where.countryCode)),
      create: async ({ data }) => { const a = { id: 'a' + (d.alerts.length + 1), createdAt: NOW, lastHitAt: null, ...data }; d.alerts.push(a); return a; },
      deleteMany: async ({ where }) => { const n = d.alerts.length; d.alerts = d.alerts.filter((a) => !(a.id === where.id && a.userId === where.userId)); return { count: n - d.alerts.length }; },
      update: async ({ where, data }) => Object.assign(d.alerts.find((a) => a.id === where.id), data),
    },
    tagRouteAlertHit: { create: async ({ data }) => { if (d.hits.find((h) => h.alertId === data.alertId && h.routeId === data.routeId)) throw new Error('dup'); d.hits.push(data); } },
  };
};
const AG = { label: 'Agbara', lat: 6.5, lng: 3.1 }; const CMS = { label: 'CMS', lat: 6.45, lng: 3.39 };

describe('route alerts', () => {
  const u = { id: 'u1', countryCode: 'NG' };
  test('saves, lists, dedupes close duplicates, limits to 5, removes', async () => {
    const p = alertDb();
    const a = await alerts.create(p, u, { origin: AG, destination: CMS }, { settings });
    expect(a.from.label).toBe('Agbara');
    await alerts.create(p, u, { origin: { ...AG, lat: 6.501 }, destination: CMS }, { settings });
    expect(p.d.alerts).toHaveLength(1);
    for (let i = 1; i < 5; i++) await alerts.create(p, u, { origin: { label: 'P' + i, lat: 7 + i, lng: 3 }, destination: { label: 'Q', lat: 9 + i, lng: 5 } }, { settings });
    await expect(alerts.create(p, u, { origin: { label: 'Z', lat: 20, lng: 20 }, destination: { label: 'Y', lat: 21, lng: 21 } }, { settings })).rejects.toMatchObject({ code: 'TAG_ALERT_LIMIT' });
    expect(await alerts.list(p, u)).toHaveLength(5);
    await alerts.remove(p, u, a.id);
    await expect(alerts.remove(p, u, a.id)).rejects.toMatchObject({ code: 'TAG_NOT_FOUND' });
  });
  test('refuses missing places and tiny trips', async () => {
    const p = alertDb();
    await expect(alerts.create(p, u, { origin: { label: '', lat: 1, lng: 1 }, destination: CMS }, { settings })).rejects.toMatchObject({ code: 'TAG_BAD_PLACE' });
    await expect(alerts.create(p, u, { origin: AG, destination: { ...AG, label: 'Near' } }, { settings })).rejects.toMatchObject({ code: 'TAG_BAD_PLACE' });
  });
  test('a new route notifies matching alerts once only', async () => {
    const p = alertDb();
    await alerts.create(p, u, { origin: AG, destination: CMS }, { settings });
    await alerts.create(p, { id: 'u2', countryCode: 'NG' }, { origin: { label: 'Ikeja', lat: 6.6, lng: 3.35 }, destination: CMS }, { settings });
    const sent = []; const notify = async (n) => { sent.push(n); };
    const route = { id: 'r1', countryCode: 'NG', originLabel: 'Agbara Gate', originLat: 6.51, originLng: 3.11, destLabel: 'CMS', destLat: 6.46, destLng: 3.38 };
    expect((await alerts.notifyForRoute(p, route, { notify, settings, now: NOW })).sent).toBe(1);
    expect((await alerts.notifyForRoute(p, route, { notify, settings, now: NOW })).sent).toBe(0);
    expect(sent).toHaveLength(1);
    expect(sent[0].userId).toBe('u1');
  });
  test('off by setting', async () => {
    const off = { getEffectiveSettings: async () => ({ values: { ...VALUES, tag_alerts_enabled: false }, currency: 'NGN' }) };
    await expect(alerts.create(alertDb(), u, { origin: AG, destination: CMS }, { settings: off })).rejects.toMatchObject({ code: 'TAG_ALERTS_OFF' });
  });
});

const refDb = () => {
  const d = { users: { a: { id: 'a', publicId: 'RS-AAAA1111', phoneVerifiedAt: NOW, countryCode: 'NG' }, b: { id: 'b', publicId: 'RS-BBBB2222', phoneVerifiedAt: NOW, countryCode: 'NG' }, c: { id: 'c', publicId: 'RS-CCCC3333', phoneVerifiedAt: null, countryCode: 'NG' } },
    refs: [], rode: 0, credits: [], wallets: { a: 'wa', b: 'wb' } };
  const api = {
    user: { findUnique: async ({ where }) => where.id ? d.users[where.id] : Object.values(d.users).find((x) => x.publicId === where.publicId) || null },
    tagBooking: { count: async () => d.rode },
    tagReferral: {
      findUnique: async ({ where }) => d.refs.find((r) => r.refereeId === where.refereeId) || null,
      findFirst: async ({ where }) => d.refs.find((r) => r.referrerId === where.referrerId && r.refereeId === where.refereeId) || null,
      findMany: async ({ where }) => d.refs.filter((r) => r.referrerId === where.referrerId),
      create: async ({ data }) => { d.refs.push({ id: 'ref' + (d.refs.length + 1), status: 'PENDING', ...data }); },
      count: async ({ where }) => d.refs.filter((r) => r.referrerId === where.referrerId && r.status === 'REWARDED').length,
      updateMany: async ({ where, data }) => { const r = d.refs.find((x) => x.id === where.id && x.status === where.status); if (!r) return { count: 0 }; Object.assign(r, data); return { count: 1 }; },
    },
    wallet: { findUnique: async ({ where }) => (d.wallets[where.userId] ? { id: d.wallets[where.userId], currency: 'NGN' } : null), create: async ({ data }) => { d.wallets[data.userId] = 'w' + data.userId; return { id: d.wallets[data.userId], currency: 'NGN' }; } },
    walletTransaction: { create: async () => {} },
  };
  api.$transaction = async (fn) => fn(api);
  return { d, ...api };
};
const walletOps = (log) => ({ creditWallet: async (tx, where, amount, meta) => { log.push({ wallet: where.id, amount, counter: meta.counter, key: meta.idempotencyKey }); } });

describe('referral', () => {
  test('apply then reward both once, from the marketing account', async () => {
    const p = refDb(); const log = [];
    await ref.apply(p, { id: 'b', countryCode: 'NG' }, 'rs-aaaa1111', { settings });
    const notes = [];
    const r1 = await ref.onTripPaid(p, 'b', { walletOps: walletOps(log), notify: async (n) => notes.push(n), settings, now: NOW });
    expect(r1).toMatchObject({ rewarded: true, amount: 500 });
    expect(log).toHaveLength(2);
    expect(log.every((l) => l.counter === 'PLATFORM:TAG_MARKETING' && l.amount === 500)).toBe(true);
    expect(notes).toHaveLength(2);
    expect((await ref.onTripPaid(p, 'b', { walletOps: walletOps(log), settings, now: NOW })).rewarded).toBe(false);
    expect(log).toHaveLength(2);
  });
  test('rules: own code, unknown code, second code, after riding, unverified phone', async () => {
    const p = refDb();
    await expect(ref.apply(p, { id: 'a', countryCode: 'NG' }, 'RS-AAAA1111', { settings })).rejects.toMatchObject({ code: 'TAG_REFERRAL_CODE' });
    await expect(ref.apply(p, { id: 'b', countryCode: 'NG' }, 'RS-NOPE0000', { settings })).rejects.toMatchObject({ code: 'TAG_REFERRAL_CODE' });
    await expect(ref.apply(p, { id: 'c', countryCode: 'NG' }, 'RS-AAAA1111', { settings })).rejects.toMatchObject({ code: 'TAG_PHONE_REQUIRED' });
    p.d.rode = 1;
    await expect(ref.apply(p, { id: 'b', countryCode: 'NG' }, 'RS-AAAA1111', { settings })).rejects.toMatchObject({ code: 'TAG_REFERRAL_LATE' });
    p.d.rode = 0;
    await ref.apply(p, { id: 'b', countryCode: 'NG' }, 'RS-AAAA1111', { settings });
    await expect(ref.apply(p, { id: 'b', countryCode: 'NG' }, 'RS-AAAA1111', { settings })).rejects.toMatchObject({ code: 'TAG_REFERRAL_USED' });
    await expect(ref.apply(p, { id: 'a', countryCode: 'NG' }, 'RS-BBBB2222', { settings })).rejects.toMatchObject({ code: 'TAG_REFERRAL_LOOP' });
  });
  test('monthly cap stops the reward', async () => {
    const p = refDb(); const log = [];
    p.d.refs.push({ id: 'x1', referrerId: 'a', refereeId: 'x', status: 'REWARDED', rewardedAt: NOW }, { id: 'x2', referrerId: 'a', refereeId: 'y', status: 'REWARDED', rewardedAt: NOW });
    await ref.apply(p, { id: 'b', countryCode: 'NG' }, 'RS-AAAA1111', { settings });
    expect(await ref.onTripPaid(p, 'b', { walletOps: walletOps(log), settings, now: NOW })).toMatchObject({ rewarded: false, capped: true });
    expect(log).toHaveLength(0);
  });
  test('switched off: nothing is paid', async () => {
    const p = refDb(); const log = [];
    await ref.apply(p, { id: 'b', countryCode: 'NG' }, 'RS-AAAA1111', { settings });
    const off = { getEffectiveSettings: async () => ({ values: { ...VALUES, tag_referral_enabled: false }, currency: 'NGN' }) };
    expect((await ref.onTripPaid(p, 'b', { walletOps: walletOps(log), settings: off, now: NOW })).rewarded).toBe(false);
  });
});

describe('route share page', () => {
  const r = { id: 'abc-12345678', status: 'ACTIVE', originLabel: 'Agbara <script>', destLabel: 'CMS', daysOfWeek: 31, outboundTime: '07:00', returnTime: '18:00', seatPrice: 2500, returnSeatPrice: 2500, currency: 'NGN', seats: 3, distanceKm: 60 };
  test('only live routes load', async () => {
    const mk = (st) => ({ tagRoute: { findUnique: async () => ({ ...r, status: st }) } });
    expect(await page.load(mk('ACTIVE'), r.id)).toBeTruthy();
    expect(await page.load(mk('PAUSED'), r.id)).toBeNull();
  });
  test('page has preview tags, escapes text, shows no driver data', () => {
    const h = page.html(r);
    expect(h).toContain('og:title');
    expect(h).toContain('Weekdays');
    expect(h).toContain('NGN 2,500');
    expect(h).not.toContain('<script>');
    expect(h).toContain('Agbara &lt;script&gt;');
    expect(h).not.toMatch(/plate|host/i);
  });
});
