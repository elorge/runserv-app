'use strict';
// Tag Along: customer and host API. Slice 0 only exposes /config; the rest arrives slice by slice (docs/TAG_ALONG_BUILD.md).
const express = require('express');
const { authenticate } = require('../middleware/auth.middleware');
const flags = require('../services/tagAlong/tagFlags');
const { param } = require('express-validator');
const { requireTxnPin } = require('../middleware/txnPin.middleware');
const rateLimit = require('express-rate-limit');
const ctl = require('../controllers/tagBooking.controller');

const router = express.Router();
router.use(authenticate);

// Always answers 200 so the app can decide whether to show the Tag along tile.
router.get('/config', async (req, res, next) => {
  try {
    const enabled = await flags.isEnabled(req.user?.countryCode);
    res.status(200).json({ success: true, data: { enabled, ...(enabled ? { config: await flags.publicConfig(req.user?.countryCode) } : {}) } });
  } catch (e) { next(e); }
});

// Everything below is live only when both switches are on.
router.use(flags.requireEnabled);
// One overall ceiling per person (normal use is far below it; a looping or abusive client is not).
router.use(rateLimit({ windowMs: 10 * 60 * 1000, max: 900, standardHeaders: true, legacyHeaders: false, keyGenerator: (req) => req.user?.id || req.ip, message: { success: false, code: 'TAG_RATE_LIMIT', message: 'Too many requests. Please slow down.' } }));
router.use('/host', require('./tagHost.routes'));
router.get('/terms', require('../controllers/tagTerms.controller').get);
router.post('/terms/accept', require('../controllers/tagTerms.controller').accept);

// Riders: find trips, book a seat (payment held), waitlist, my bookings.
const id = param('id').isString().isLength({ min: 8, max: 64 });
const bookLimit = rateLimit({ windowMs: 10 * 60 * 1000, max: 20, standardHeaders: true, legacyHeaders: false, keyGenerator: (req) => req.user?.id || req.ip, message: { success: false, code: 'TAG_RATE_LIMIT', message: 'Too many attempts. Please wait a few minutes.' } });
const cancelLimit = rateLimit({ windowMs: 10 * 60 * 1000, max: 20, standardHeaders: true, legacyHeaders: false, keyGenerator: (req) => req.user?.id || req.ip, message: { success: false, code: 'TAG_RATE_LIMIT', message: 'Too many tries. Please wait a few minutes.' } });
router.get('/trips', ctl.search);
router.get('/trips/:id', id, ctl.detail);
router.post('/trips/:id/book', id, bookLimit, requireTxnPin, ctl.book);
router.post('/trips/:id/waitlist', id, ctl.join);
router.delete('/trips/:id/waitlist', id, ctl.leave);
router.get('/bookings', ctl.mine);
router.get('/bookings/:id', id, ctl.one);
const safetyCtl = require('../controllers/tagSafety.controller');
const safetyLimit = rateLimit({ windowMs: 10 * 60 * 1000, max: 30, standardHeaders: true, legacyHeaders: false, keyGenerator: (req) => req.user?.id || req.ip, message: { success: false, code: 'TAG_RATE_LIMIT', message: 'Too many tries. Please wait a few minutes.' } });
router.post('/bookings/:id/share', id, safetyLimit, safetyCtl.share);
router.post('/bookings/:id/rate', id, safetyLimit, safetyCtl.rate);
router.post('/trips/:id/sos', id, safetyCtl.sos);
router.post('/trips/:id/report', id, safetyLimit, safetyCtl.report);
router.get('/bookings/:id/cancel-quote', id, ctl.cancelQuote);
router.post('/bookings/:id/cancel', id, cancelLimit, ctl.cancel);
const extras = require('../controllers/tagExtras.controller');
router.get('/trips/:id/bundle-options', id, extras.bundleOptions);
router.get('/women', extras.womenStatus);
router.post('/women/verify', extras.womenSubmit);
router.get('/alerts', extras.alerts);
router.post('/alerts', extras.createAlert);
router.delete('/alerts/:id', id, extras.deleteAlert);
router.get('/referral', extras.referral);
router.post('/referral', extras.applyReferral);
router.get('/routes/:id/link', id, extras.routeLink);
router.post('/bundles', bookLimit, requireTxnPin, extras.bookBundle);
router.get('/bookings/:id/track', id, require('../controllers/tagTripRun.controller').track);

module.exports = router;
