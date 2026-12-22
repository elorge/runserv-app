'use strict';
// The website contact form: POST /api/public/demo-requests -> stored in DB, staff notified, owner emailed.
const http = require('http');
const post = (port, body) => new Promise((resolve) => {
  const data = JSON.stringify(body);
  const r = http.request({ port, path: '/', method: 'POST', headers: { 'Content-Type': 'application/json', 'Content-Length': Buffer.byteLength(data) } }, (res) => { let t = ''; res.on('data', (c) => (t += c)); res.on('end', () => resolve({ status: res.statusCode, body: t })); });
  r.write(data); r.end();
});
const setup = () => {
  jest.resetModules();
  process.env.DEMO_NOTIFY_EMAIL = 'owner@example.com';
  const create = jest.fn(async ({ data }) => ({ id: 'd1', ...data }));
  const notifyStaff = jest.fn(); const sendEmail = jest.fn(async () => ({}));
  jest.doMock('../src/lib/prisma', () => ({ demoRequest: { findFirst: async () => null, create } }), { virtual: true });
  jest.doMock('../src/services/staffNotify', () => ({ notifyStaff }), { virtual: true });
  jest.doMock('../src/services/email.service', () => ({ sendEmail }), { virtual: true });
  jest.doMock('../src/middleware/errorHandler', () => ({ AppError: class extends Error { constructor(m, s) { super(m); this.status = s; } } }), { virtual: true });
  jest.doMock('../src/middleware/validate', () => require('express-validator') && ((req, res, next) => { const { validationResult } = require('express-validator'); const e = validationResult(req); return e.isEmpty() ? next() : res.status(422).json({ success: false, message: 'Invalid' }); }), { virtual: true });
  const express = require('express'); const app = express(); app.use(express.json());
  app.use('/', require('../src/routes/demo.routes').publicRouter);
  return { app, create, notifyStaff, sendEmail };
};
test('a valid request is stored, staff are notified and the owner is emailed', async () => {
  const { app, create, notifyStaff, sendEmail } = setup();
  const srv = app.listen(0); const port = srv.address().port;
  const r = await post(port, { name: 'Ada Obi', email: 'ada@acme.ng', interest: 'CORPORATE', message: 'Hi', consent: 'on' });
  srv.close();
  expect(r.status).toBe(201);
  expect(create).toHaveBeenCalledTimes(1); expect(notifyStaff).toHaveBeenCalled();
  expect(sendEmail.mock.calls[0][0].to).toBe('owner@example.com');
});
test('a bad email is refused and nothing is stored', async () => {
  const { app, create } = setup();
  const srv = app.listen(0); const port = srv.address().port;
  const r = await post(port, { name: 'Ada', email: 'nope', interest: 'CORPORATE' });
  srv.close();
  expect(r.status).toBe(422); expect(create).not.toHaveBeenCalled();
});
test('the hidden bot field is accepted silently and stores nothing', async () => {
  const { app, create } = setup();
  const srv = app.listen(0); const port = srv.address().port;
  const r = await post(port, { name: 'Bot', email: 'b@b.com', interest: 'OTHER', website: 'spam.com' });
  srv.close();
  expect(r.status).toBe(201); expect(create).not.toHaveBeenCalled();
});
