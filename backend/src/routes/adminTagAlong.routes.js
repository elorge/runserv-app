'use strict';
// /api/admin/tag: staff side. Mounted by admin.routes.js, so it inherits the admin sign-in and market guard.
// Not behind the Tag Along switch, so staff can review applications while the feature is still dark.
const express = require('express');
const { param } = require('express-validator');
const { authorize } = require('../middleware/auth.middleware');
const controller = require('../controllers/tagHost.controller');
const routeCtl = require('../controllers/tagRoute.controller');
const bookCtl = require('../controllers/tagAdminBooking.controller');

const router = express.Router();
const staff = authorize('ADMIN', 'SUPER_ADMIN');
const id = param('id').isString().isLength({ min: 8, max: 64 });

router.get('/hosts', staff, controller.adminList);
router.get('/hosts/:id', id, staff, controller.adminGet);
router.post('/hosts/:id/approve', id, staff, controller.approve);
router.post('/hosts/:id/reject', id, staff, controller.reject);
router.post('/hosts/:id/suspend', id, staff, controller.suspend);
router.post('/hosts/:id/reinstate', id, staff, controller.reinstate);

const extras = require('../controllers/tagExtras.controller');
router.get('/readiness/:country', staff, async (req, res) => { const r = await require('../services/tagAlong/tagCountry.service').readiness(req.params.country); res.json({ success: true, data: r }); });
router.get('/women', staff, extras.adminWomenQueue);
router.post('/women/:id/approve', id, staff, extras.adminWomenReview('approve'));
router.post('/women/:id/reject', id, staff, extras.adminWomenReview('reject'));
router.post('/women/:id/revoke', id, staff, extras.adminWomenReview('revoke'));

router.get('/routes', staff, routeCtl.adminList);
router.post('/routes/:id/approve', id, staff, routeCtl.approve);
router.post('/routes/:id/reject', id, staff, routeCtl.reject);
router.post('/routes/:id/pause', id, staff, routeCtl.adminPause);
router.post('/routes/:id/resume', id, staff, routeCtl.adminResume);
router.post('/routes/:id/close', id, staff, routeCtl.adminClose);
router.patch('/routes/:id/overrides', id, staff, routeCtl.overrides);
router.get('/trips', staff, bookCtl.trips);
router.get('/bookings', staff, bookCtl.bookings);
router.get('/finance', staff, bookCtl.finance);
router.post('/reconcile', staff, bookCtl.reconcile);
router.post('/trips/:id/force-close', id, staff, bookCtl.forceClose);
router.get('/reports', staff, require('../controllers/tagSafety.controller').adminReports);
router.post('/reports/:id/resolve', id, staff, require('../controllers/tagSafety.controller').adminResolve);
router.post('/trips/:id/cancel', id, staff, bookCtl.cancelTrip);
router.post('/bookings/:id/refund', id, staff, bookCtl.refundBooking);
module.exports = router;
