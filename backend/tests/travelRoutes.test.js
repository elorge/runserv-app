jest.mock('../src/lib/prisma', () => ({}), { virtual: false });
jest.mock('../src/middleware/auth.middleware', () => ({ authenticate: (req, res, next) => { req.user = { id: 'u1', role: 'ADMIN', countryCode: 'NG' }; next(); }, authorize: () => (req, res, next) => next() }));
jest.mock('../src/utils/auditLog', () => ({ logActivity: async () => {} }));
jest.mock('../src/services/upload.service', () => ({ uploadTravelImage: () => [(req, res, next) => next()] }));
jest.mock('../src/services/countrySettings.service', () => ({ getEffectiveSettings: async () => ({ values: { travel_enabled: false }, currency: 'NGN' }) }));
const express = require('express'); const request = require('supertest');
test('routes mount and gating works', async () => {
  const app = express(); app.use(express.json());
  app.use('/api/travel', require('../src/routes/travel.routes'));
  app.use('/api/admin/travel', require('../src/routes/adminTravel.routes'));
  app.use('/api/partner/travel', require('../src/routes/partnerTravel.routes'));
  app.use('/e', require('../src/routes/travelShare.routes'));
  const c = await request(app).get('/api/travel/config'); expect(c.body.data.enabled).toBe(false);
  const e = await request(app).get('/api/travel/events'); expect(e.status).toBe(404);
  expect((await request(app).get('/e/some-slug')).status).toBe(404);
});
