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

module.exports = router;
