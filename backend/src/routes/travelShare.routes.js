'use strict';
// /e/:slug: public event page for sharing. No sign-in. Live only while Travel is switched on at the server.
const express = require('express');
const rateLimit = require('express-rate-limit');
const flags = require('../services/travel/travelFlags');
const page = require('../services/travel/travelPage.service');
const router = express.Router();
router.use((req, res, next) => (flags.envOn() ? next() : res.status(404).json({ success: false, message: 'Not found.' })));
router.use(rateLimit({ windowMs: 60 * 1000, max: 60, standardHeaders: true, legacyHeaders: false, message: { success: false, code: 'TRAVEL_RATE_LIMIT', message: 'Too many requests.' } }));
router.get('/:slug', async (req, res) => {
  const row = /^[a-z0-9-]{3,80}$/.test(req.params.slug) ? await page.load(require('../lib/prisma'), req.params.slug).catch(() => null) : null;
  res.set({ 'Content-Type': 'text/html; charset=utf-8', 'Cache-Control': 'public, max-age=300', 'Referrer-Policy': 'no-referrer', 'Content-Security-Policy': "default-src 'none'; style-src 'unsafe-inline'; img-src https:; base-uri 'none'; form-action 'none'" });
  res.status(row ? 200 : 404).send(row ? page.html(row, { group: /^[A-Za-z0-9]{4,12}$/.test(String(req.query.g || '')) ? String(req.query.g).toUpperCase() : null }) : '<!doctype html><title>Runserv</title><p>This event is not available.</p>');
});
module.exports = router;
