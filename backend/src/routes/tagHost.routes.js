'use strict';
// /api/tag/host: the applicant's side (mounted under tagAlong.routes, so it is live only when Tag Along is switched on).
const express = require('express');
const { body } = require('express-validator');
const controller = require('../controllers/tagHost.controller');
const routeCtl = require('../controllers/tagRoute.controller');
const { param } = require('express-validator');

const router = express.Router();
router.get('/me', controller.me);
router.post('/apply', [body('licenceNumber').isString(), body('licenceExpiry').isString(), body('vehicle').isObject()], controller.apply);

// Routes: a host's standing offers.
const rid = param('id').isString().isLength({ min: 8, max: 64 });
router.get('/price-band', routeCtl.priceBand);
router.get('/routes', routeCtl.mine);
router.post('/routes', routeCtl.create);
router.patch('/routes/:id', rid, routeCtl.update);
router.post('/routes/:id/pause', rid, routeCtl.pause);
router.post('/routes/:id/resume', rid, routeCtl.resume);
router.post('/routes/:id/close', rid, routeCtl.close);


// The day of the trip.
const run = require('../controllers/tagTripRun.controller');
const rateLimit = require('express-rate-limit');
const pingLimit = rateLimit({ windowMs: 60 * 1000, max: 40, standardHeaders: true, legacyHeaders: false, keyGenerator: (req) => req.user?.id || req.ip, message: { success: false, code: 'TAG_RATE_LIMIT', message: 'Too many location updates.' } });
const codeLimit = rateLimit({ windowMs: 10 * 60 * 1000, max: 40, standardHeaders: true, legacyHeaders: false, keyGenerator: (req) => req.user?.id || req.ip, message: { success: false, code: 'TAG_RATE_LIMIT', message: 'Too many attempts. Please wait a few minutes.' } });
router.get('/earnings', require('../controllers/tagExtras.controller').earnings);
router.get('/trips', run.trips);
router.post('/trips/:id/start', rid, run.start);
router.post('/trips/:id/location', rid, pingLimit, run.location);
router.post('/trips/:id/arrive', rid, run.arrive);
router.post('/trips/:id/complete', rid, run.complete);
router.post('/trips/:id/cancel', rid, run.cancelTrip);
router.post('/bookings/:id/board', rid, codeLimit, run.board);
router.post('/bookings/:id/no-show', rid, run.noShow);

module.exports = router;
