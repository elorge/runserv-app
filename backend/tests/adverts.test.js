'use strict';
// Home-screen ads: serving rules, link safety, click/impression counting, admin rules and role checks. No database.
const mockDb = {
  advert: { findMany: jest.fn(), findUnique: jest.fn(), create: jest.fn(), update: jest.fn(), delete: jest.fn() },
  adClick: { findFirst: jest.fn(), create: jest.fn() },
  adDailyStat: { upsert: jest.fn().mockResolvedValue({}), groupBy: jest.fn().mockResolvedValue([]), findMany: jest.fn().mockResolvedValue([]) },
  activityLog: { create: jest.fn().mockResolvedValue({}) },
};
jest.mock('../src/lib/prisma', () => mockDb);
jest.mock('../src/services/upload.service', () => ({
  // Real middleware talks to Cloudinary; here it just stands in so the route can be exercised.
  uploadAdImage: () => [(req, _res, next) => { req.adImage = { url: 'https://res.cloudinary.com/x/image/upload/ads/a.jpg' }; next(); }],
}));
jest.mock('../src/middleware/auth.middleware', () => ({
  authenticate: (req, res, next) => { if (!req.headers['x-user']) return res.status(401).json({ success: false }); req.user = { id: req.headers['x-user'], role: req.headers['x-role'], countryCode: req.headers['x-country'] || 'NG', supportCountries: req.headers['x-scoped'] ? ['GH'] : [] }; next(); },
  authorize: (...roles) => (req, res, next) => (roles.includes(req.headers['x-role']) ? next() : res.status(403).json({ success: false })),
}));

const request = require('supertest');
const express = require('express');
require('express-async-errors');
const { errorHandler } = require('../src/middleware/errorHandler');
const svc = require('../src/services/adverts.service');

const NOW = new Date('2026-12-04T12:00:00Z');
const ID = '11111111-1111-4111-8111-111111111111';
const ad = (o = {}) => ({ id: ID, title: 'Fresh bread', advertiserName: 'Bakery Co', subtitle: null, imageUrl: 'https://img.example.com/a.jpg', destinationUrl: 'https://bakery.example.com/promo?x=1', ctaLabel: null, status: 'ACTIVE', countryCode: null, startsAt: null, endsAt: null, displayOrder: 0, createdAt: NOW, ...o });

beforeEach(() => {
  jest.clearAllMocks();
  mockDb.adDailyStat.upsert.mockResolvedValue({});
  mockDb.adDailyStat.groupBy.mockResolvedValue([]);
  mockDb.adClick.findFirst.mockResolvedValue(null);
});

describe('link safety', () => {
  test.each([
    ['https://shop.example.com/a?b=1', true],
    ['http://shop.example.com', false],                 // not https
    ['javascript:alert(1)', false],
    ['https://user:pass@shop.example.com', false],      // embedded credentials
    ['https://localhost/x', false],                     // no real host
    ['ftp://shop.example.com', false],
    ['not a url', false], ['', false], [null, false], [42, false],
  ])('%s → %s', (u, want) => expect(Boolean(svc.safeHttpsUrl(u))).toBe(want));

  test('outbound link adds only non-personal tracking parameters and keeps the advertiser’s own', () => {
    const out = new URL(svc.buildOutboundUrl('https://bakery.example.com/promo?x=1', ID));
    expect(out.searchParams.get('x')).toBe('1');
    expect(out.searchParams.get('utm_source')).toBe('runserv');
    expect(out.searchParams.get('utm_medium')).toBe('app_ad');
    expect(out.searchParams.get('utm_campaign')).toBe('ad-11111111');
    expect([...out.searchParams.keys()].sort()).toEqual(['utm_campaign', 'utm_medium', 'utm_source', 'x']);
  });
  test('an unsafe destination is never turned into an outbound link', () => {
    expect(() => svc.buildOutboundUrl('http://bad.example.com', ID)).toThrow(/valid destination/);
  });
});

describe('serving rules — only live ads for this market', () => {
  const S = (o, c = {}) => svc.isServable(ad(o), { now: NOW, countryCode: 'NG', ...c });
  test('a clean active ad is served', () => expect(S().ok).toBe(true));
  test.each([
    ['draft', { status: 'DRAFT' }, 'NOT_ACTIVE'],
    ['paused', { status: 'PAUSED' }, 'NOT_ACTIVE'],
    ['not started', { startsAt: '2026-12-05T00:00:00Z' }, 'NOT_STARTED'],
    ['ended', { endsAt: '2026-12-04T12:00:00Z' }, 'ENDED'],
    ['other market', { countryCode: 'GH' }, 'OTHER_MARKET'],
    ['broken link', { destinationUrl: 'http://x.example.com' }, 'BAD_LINK'],
    ['broken image', { imageUrl: '' }, 'BAD_LINK'],
  ])('%s → hidden (%s)', (_n, o, reason) => { const r = S(o); expect(r.ok).toBe(false); expect(r.reason).toBe(reason); });
  test('an ad for every market is served anywhere; a market ad only at home', () => {
    expect(S({ countryCode: null }, { countryCode: 'GH' }).ok).toBe(true);
    expect(S({ countryCode: 'ng' }, { countryCode: 'NG' }).ok).toBe(true);
  });
  test('the customer view carries no internal fields — and never the advertiser’s link', () => {
    const v = svc.toCustomerAd(ad({ createdById: 'staff1', status: 'ACTIVE' }));
    expect(Object.keys(v).sort()).toEqual(['advertiserName', 'ctaLabel', 'id', 'imageUrl', 'subtitle', 'title']);
    expect(JSON.stringify(v)).not.toMatch(/bakery\.example\.com\/promo|staff1|status|createdBy/);
  });
  test('rotation is clamped to a readable range', () => {
    expect(svc.rotationSeconds({})).toBe(5);
    expect(svc.rotationSeconds({ ADS_ROTATION_SECONDS: '1' })).toBe(3);
    expect(svc.rotationSeconds({ ADS_ROTATION_SECONDS: '999' })).toBe(30);
    expect(svc.rotationSeconds({ ADS_ROTATION_SECONDS: 'abc' })).toBe(5);
  });
});

describe('listing for customers', () => {
  test('filters in the query AND again in code, orders and caps the carousel', async () => {
    mockDb.advert.findMany.mockResolvedValue([ad({ id: 'a' }), ad({ id: 'b', destinationUrl: 'http://bad.example.com' }), ad({ id: 'c' })]);
    const out = await svc.listForCustomer({ countryCode: 'NG', now: NOW });
    expect(out.map((a) => a.id)).toEqual(['a', 'c']);                      // the one with a bad link never reaches a phone
    const q = mockDb.advert.findMany.mock.calls[0][0];
    expect(q.where.status).toBe('ACTIVE');
    expect(q.orderBy).toEqual([{ displayOrder: 'desc' }, { createdAt: 'asc' }]);
  });
  test('never more than the carousel limit', async () => {
    mockDb.advert.findMany.mockResolvedValue(Array.from({ length: 20 }, (_, i) => ad({ id: `a${i}` })));
    expect((await svc.listForCustomer({ now: NOW })).length).toBe(svc.MAX_SERVED);
  });
});

describe('impressions', () => {
  test('count once per customer per ad per hour, and only for servable ads', async () => {
    mockDb.advert.findUnique.mockImplementation(async ({ where }) => (where.id === 'live' ? ad({ id: 'live' }) : ad({ id: where.id, status: 'PAUSED' })));
    const n1 = await svc.recordImpressions(['live', 'paused'], { userId: 'u-imp', now: NOW });
    const n2 = await svc.recordImpressions(['live'], { userId: 'u-imp', now: NOW });                       // a refresh loop
    const n3 = await svc.recordImpressions(['live'], { userId: 'u-imp', now: new Date(NOW.getTime() + 3600000) }); // an hour later
    expect([n1, n2, n3]).toEqual([1, 0, 1]);
    expect(mockDb.adDailyStat.upsert).toHaveBeenCalledTimes(2);
  });
});

describe('click tracking — recorded on our server before the customer leaves', () => {
  test('a tap is counted, and the advertiser link is returned with tracking parameters only', async () => {
    mockDb.advert.findUnique.mockResolvedValue(ad());
    const r = await svc.trackClick({ userId: 'u1', adId: ID, countryCode: 'NG', now: NOW });
    expect(r.counted).toBe(true);
    expect(new URL(r.url).hostname).toBe('bakery.example.com');
    expect(r.url).not.toMatch(/u1/);                                                   // nothing about the customer goes to the advertiser
    expect(mockDb.adClick.create).toHaveBeenCalledWith({ data: { adId: ID, userId: 'u1' } });
    const bump = mockDb.adDailyStat.upsert.mock.calls[0][0];
    expect(bump.update).toEqual({ clicks: { increment: 1 }, uniqueClicks: { increment: 1 } });
  });
  test('a second tap later the same day counts as a click but not as a new person', async () => {
    mockDb.advert.findUnique.mockResolvedValue(ad());
    mockDb.adClick.findFirst.mockResolvedValueOnce(null).mockResolvedValueOnce({ id: 'earlier' });
    await svc.trackClick({ userId: 'u1', adId: ID, now: NOW });
    expect(mockDb.adDailyStat.upsert.mock.calls[0][0].update).toEqual({ clicks: { increment: 1 } });
  });
  test('a double-tap within seconds returns the link without a second count', async () => {
    mockDb.advert.findUnique.mockResolvedValue(ad());
    mockDb.adClick.findFirst.mockResolvedValueOnce({ id: 'just-now' });
    const r = await svc.trackClick({ userId: 'u1', adId: ID, now: NOW });
    expect(r.counted).toBe(false); expect(r.url).toBeTruthy();
    expect(mockDb.adClick.create).not.toHaveBeenCalled();
    expect(mockDb.adDailyStat.upsert).not.toHaveBeenCalled();
  });
  test.each([['unknown', null], ['paused', ad({ status: 'PAUSED' })], ['ended', ad({ endsAt: '2026-12-01T00:00:00Z' })], ['other market', ad({ countryCode: 'GH' })]])(
    'a %s ad gives the same 404 and counts nothing', async (_n, row) => {
      mockDb.advert.findUnique.mockResolvedValue(row);
      await expect(svc.trackClick({ userId: 'u1', adId: ID, countryCode: 'NG', now: NOW })).rejects.toMatchObject({ statusCode: 404 });
      expect(mockDb.adClick.create).not.toHaveBeenCalled();
    });
});

describe('admin rules', () => {
  const good = { title: ' Fresh bread ', advertiserName: 'Bakery Co', imageUrl: 'https://img.example.com/a.jpg', destinationUrl: 'https://bakery.example.com' };
  test('input is trimmed and validated', () => {
    expect(svc.validateAdInput(good).title).toBe('Fresh bread');
    expect(() => svc.validateAdInput({ ...good, destinationUrl: 'http://x.example.com' })).toThrow(/https/);
    expect(() => svc.validateAdInput({ ...good, imageUrl: 'data:image/png;base64,AAA' })).toThrow(/image/);
    expect(() => svc.validateAdInput({ ...good, title: '   ' })).toThrow(/title/);
    expect(() => svc.validateAdInput({ ...good, countryCode: 'NGA' })).toThrow(/two-letter/);
    expect(() => svc.validateAdInput({ ...good, startsAt: '2026-12-10', endsAt: '2026-12-01' })).toThrow(/after the start/);
    expect(svc.validateAdInput({ ...good, countryCode: 'ng' }).countryCode).toBe('NG');
    expect(svc.validateAdInput({ ...good, countryCode: '' }).countryCode).toBeNull();
  });
  test('an ad cannot go live without image, link, or with an end date in the past', async () => {
    mockDb.advert.findUnique.mockResolvedValue(ad({ status: 'DRAFT', imageUrl: '' }));
    await expect(svc.setStatus({ id: ID, status: 'ACTIVE', actor: 's1' })).rejects.toThrow(/image/);
    mockDb.advert.findUnique.mockResolvedValue(ad({ status: 'DRAFT', endsAt: '2020-01-01T00:00:00Z' }));
    await expect(svc.setStatus({ id: ID, status: 'ACTIVE', actor: 's1' })).rejects.toThrow(/end date/);
    expect(mockDb.advert.update).not.toHaveBeenCalled();
  });
  test('activating a complete ad works and is audited', async () => {
    mockDb.advert.findUnique.mockResolvedValue(ad({ status: 'DRAFT' }));
    mockDb.advert.update.mockResolvedValue(ad());
    await svc.setStatus({ id: ID, status: 'ACTIVE', actor: 's1' });
    expect(mockDb.advert.update).toHaveBeenCalledWith({ where: { id: ID }, data: { status: 'ACTIVE', updatedById: 's1' } });
    expect(mockDb.activityLog.create.mock.calls[0][0].data.action).toBe('ad_active');
  });
  test('an edit cannot break a live ad; a live ad must be paused before deletion', async () => {
    mockDb.advert.findUnique.mockResolvedValue(ad());
    await expect(svc.updateAd({ id: ID, input: { destinationUrl: 'https://' }, actor: 's1' })).rejects.toThrow();
    await expect(svc.deleteAd({ id: ID, actor: 's1' })).rejects.toThrow(/Pause/);
    expect(mockDb.advert.delete).not.toHaveBeenCalled();
  });
  test('click-through rate is a percentage with two decimals, and never divides by zero', () => {
    expect(svc.ctr(0, 0)).toBe(0); expect(svc.ctr(1000, 37)).toBe(3.7); expect(svc.ctr(3, 1)).toBe(33.33);
  });
  test('the dashboard list adds totals, state and click-through rate per ad', async () => {
    mockDb.advert.findMany.mockResolvedValue([ad({ id: 'a' }), ad({ id: 'b', status: 'PAUSED' })]);
    mockDb.adDailyStat.groupBy.mockResolvedValue([{ adId: 'a', _sum: { impressions: 200, clicks: 10, uniqueClicks: 8 } }]);
    const r = await svc.listAdmin({ now: NOW });
    expect(r.ads[0]).toMatchObject({ id: 'a', liveState: 'LIVE', stats: { impressions: 200, clicks: 10, uniqueClicks: 8, ctr: 5 } });
    expect(r.ads[1]).toMatchObject({ liveState: 'PAUSED', stats: { impressions: 0, clicks: 0, ctr: 0 } });
    expect(r.summary).toMatchObject({ total: 2, live: 1, impressions: 200, clicks: 10, ctr: 5 });
  });
});

describe('HTTP: who can do what', () => {
  const app = express();
  app.use(express.json());
  const routes = require('../src/routes/adverts.routes');
  app.use('/api/ads', routes.customer);
  app.use('/api/admin/ads', require('../src/middleware/auth.middleware').authenticate, routes.admin);
  app.use(errorHandler);
  const as = (role, extra = {}) => ({ 'x-user': 'u1', 'x-role': role, ...extra });

  test('customer endpoints need a signed-in user', async () => {
    expect((await request(app).get('/api/ads')).status).toBe(401);
    expect((await request(app).post(`/api/ads/${ID}/click`)).status).toBe(401);
  });
  test('GET /api/ads returns only the customer view plus the rotation time', async () => {
    mockDb.advert.findMany.mockResolvedValue([ad()]);
    const r = await request(app).get('/api/ads').set(as('CUSTOMER'));
    expect(r.status).toBe(200);
    expect(r.body.data.rotationSeconds).toBe(5);
    expect(r.body.data.ads[0]).not.toHaveProperty('destinationUrl');
  });
  test('POST click returns the link; a bad id is refused before touching the database', async () => {
    mockDb.advert.findUnique.mockResolvedValue(ad());
    const ok = await request(app).post(`/api/ads/${ID}/click`).set(as('CUSTOMER'));
    expect(ok.status).toBe(200); expect(ok.body.data.url).toMatch(/^https:\/\/bakery\.example\.com/);
    mockDb.advert.findUnique.mockClear();
    expect((await request(app).post('/api/ads/not-a-uuid/click').set(as('CUSTOMER'))).status).toBe(400);
    expect(mockDb.advert.findUnique).not.toHaveBeenCalled();
  });
  test('drivers and couriers use the same ads endpoints as riders (the driver and courier home show the same ads)', async () => {
    mockDb.advert.findMany.mockResolvedValue([ad()]); mockDb.advert.findUnique.mockResolvedValue(ad());
    for (const role of ['DRIVER', 'DELIVERY_PARTNER']) {
      const list = await request(app).get('/api/ads').set(as(role));
      expect(list.status).toBe(200); expect(list.body.data.ads).toHaveLength(1);
      const imp = await request(app).post('/api/ads/impressions').set(as(role)).send({ adIds: [ID] });
      expect(imp.status).toBe(200);
      const click = await request(app).post(`/api/ads/${ID}/click`).set(as(role));
      expect(click.status).toBe(200); expect(click.body.data.url).toMatch(/^https:\/\/bakery\.example\.com/);
    }
  });
  test('one person using both apps is one viewer: the same ad is counted once per hour, not once per app', async () => {
    mockDb.advert.findUnique.mockResolvedValue(ad());
    const t = NOW.getTime() + 3 * 3600 * 1000;       // a fresh hour, so earlier tests do not interfere
    const a = await svc.recordImpressions([ID], { userId: 'both-apps', countryCode: 'NG', now: new Date(t) });   // seen in the customer app
    const b = await svc.recordImpressions([ID], { userId: 'both-apps', countryCode: 'NG', now: new Date(t + 60 * 1000) }); // then in the driver app
    expect(a).toBe(1); expect(b).toBe(0);
  });
  test('impressions need 1–8 UUIDs', async () => {
    expect((await request(app).post('/api/ads/impressions').set(as('CUSTOMER')).send({ adIds: [] })).status).toBe(400);
    expect((await request(app).post('/api/ads/impressions').set(as('CUSTOMER')).send({ adIds: ['x'] })).status).toBe(400);
  });
  test('only ADMIN / SUPER_ADMIN can change ads; support can read', async () => {
    mockDb.advert.findMany.mockResolvedValue([]);
    const body = { title: 'T', advertiserName: 'A', imageUrl: 'https://i.example.com/a.jpg', destinationUrl: 'https://d.example.com' };
    expect((await request(app).post('/api/admin/ads').set(as('SUPPORT')).send(body)).status).toBe(403);
    expect((await request(app).post(`/api/admin/ads/${ID}/status`).set(as('MODERATOR')).send({ status: 'ACTIVE' })).status).toBe(403);
    expect((await request(app).delete(`/api/admin/ads/${ID}`).set(as('SUPPORT'))).status).toBe(403);
    expect((await request(app).post('/api/admin/ads/image').set(as('SUPPORT'))).status).toBe(403);
    expect((await request(app).get('/api/admin/ads').set(as('SUPPORT'))).status).toBe(200);
    mockDb.advert.create.mockResolvedValue(ad({ status: 'DRAFT' }));
    expect((await request(app).post('/api/admin/ads').set(as('ADMIN')).send(body)).status).toBe(201);
    expect(mockDb.advert.create.mock.calls[0][0].data.status).toBe('DRAFT');     // a new ad is never live until staff activate it
  });
  test('an http link is refused at the API', async () => {
    const r = await request(app).post('/api/admin/ads').set(as('ADMIN')).send({ title: 'T', advertiserName: 'A', imageUrl: 'https://i.example.com/a.jpg', destinationUrl: 'http://d.example.com' });
    expect(r.status).toBe(400); expect(mockDb.advert.create).not.toHaveBeenCalled();
  });
  test('country-limited staff are shut out of ads; unrestricted and Super Admins are not', async () => {
    mockDb.advert.findMany.mockResolvedValue([]);
    expect((await request(app).get('/api/admin/ads').set(as('ADMIN', { 'x-scoped': '1' }))).status).toBe(403);
    expect((await request(app).post('/api/admin/ads/image').set(as('ADMIN', { 'x-scoped': '1' }))).status).toBe(403);
    expect((await request(app).get('/api/admin/ads').set(as('ADMIN'))).status).toBe(200);
    expect((await request(app).get('/api/admin/ads').set(as('SUPER_ADMIN', { 'x-scoped': '1' }))).status).toBe(200);
  });
  test('the image endpoint returns a URL for ADMIN', async () => {
    const r = await request(app).post('/api/admin/ads/image').set(as('ADMIN'));
    expect(r.status).toBe(200); expect(r.body.data.url).toMatch(/^https:/);
  });
});
