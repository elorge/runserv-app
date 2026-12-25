'use strict';
// /api/admin/tag: staff side. Mounted by admin.routes.js, so it inherits the admin sign-in and market guard.
// Not behind the Tag Along switch, so staff can review applications while the feature is still dark.
const express = require('express');
const { param } = require('express-validator');
const { authorize } = require('../middleware/auth.middleware');
const controller = require('../controllers/tagHost.controller');

const router = express.Router();
const staff = authorize('ADMIN', 'SUPER_ADMIN');
const id = param('id').isString().isLength({ min: 8, max: 64 });

router.get('/hosts', staff, controller.adminList);
router.get('/hosts/:id', id, staff, controller.adminGet);
router.post('/hosts/:id/approve', id, staff, controller.approve);
router.post('/hosts/:id/reject', id, staff, controller.reject);
router.post('/hosts/:id/suspend', id, staff, controller.suspend);
router.post('/hosts/:id/reinstate', id, staff, controller.reinstate);
module.exports = router;
