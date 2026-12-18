// backend/src/routes/chat.routes.js
const express = require('express');
const { body, param } = require('express-validator');
const { authenticate, authorize } = require('../middleware/auth.middleware');
const globalStaff = require('../middleware/globalStaff');
const controller = require('../controllers/chat.controller');

const router = express.Router();
router.use(authenticate);

const trip = [param('kind').isIn(['ride', 'delivery']), param('tripId').isString().isLength({ min: 8, max: 64 })];
router.get('/:kind/:tripId/messages', trip, controller.list);
router.post('/:kind/:tripId/messages', [...trip, body('body').optional().isString().isLength({ max: 500 }), body('quickKey').optional().isString().isLength({ max: 20 }), body('clientId').optional().isString().isLength({ max: 64 })], controller.send);
router.post('/:kind/:tripId/read', trip, controller.read);
router.post('/messages/:id/report', [param('id').isString().isLength({ min: 8, max: 64 }), body('reason').optional().isString().isLength({ max: 300 })], controller.report);

router.get('/admin/settings', authorize('ADMIN', 'SUPER_ADMIN'), globalStaff, controller.adminSettings);
router.put('/admin/settings', authorize('ADMIN', 'SUPER_ADMIN'), globalStaff, controller.saveSettings);
router.get('/admin/reports', authorize('ADMIN', 'SUPER_ADMIN'), globalStaff, controller.adminReports);

module.exports = router;
