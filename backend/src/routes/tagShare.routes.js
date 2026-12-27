'use strict';
// /api/tag/share/:token: the link a rider shares with family. No sign-in; the token is a signed booking id. Live only while Tag Along is on.
const express = require('express');
const rateLimit = require('express-rate-limit');
const flags = require('../services/tagAlong/tagFlags');
const ctl = require('../controllers/tagSafety.controller');

const router = express.Router();
const limit = rateLimit({ windowMs: 60 * 1000, max: 60, standardHeaders: true, legacyHeaders: false, message: { success: false, code: 'TAG_RATE_LIMIT', message: 'Too many requests.' } });
router.use((req, res, next) => (flags.envOn() ? next() : res.status(404).json({ success: false, message: 'Not found.' })));
router.use(limit);
router.get('/route/:id', async (req, res) => {
  const page = require('../services/tagAlong/tagRoutePage.service');
  const row = /^[A-Za-z0-9-]{8,64}$/.test(req.params.id) ? await page.load(require('../lib/prisma'), req.params.id).catch(() => null) : null;
  res.set({ 'Content-Type': 'text/html; charset=utf-8', 'Cache-Control': 'public, max-age=300', 'Referrer-Policy': 'no-referrer', 'Content-Security-Policy': "default-src 'none'; style-src 'unsafe-inline'; img-src https:; base-uri 'none'; form-action 'none'" });
  res.status(row ? 200 : 404).send(row ? page.html(row) : '<!doctype html><title>Runserv</title><p>This route is not available.</p>');
});
router.get('/:token/page', ctl.sharedPage);
router.get('/:token', ctl.sharedJson);
module.exports = router;
