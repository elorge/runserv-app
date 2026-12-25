// backend/src/routes/bills.routes.js
const express = require('express');
const { body, param } = require('express-validator');
const { authenticate, authorize } = require('../middleware/auth.middleware');
const globalStaff = require('../middleware/globalStaff');
const controller = require('../controllers/bills.controller');
const { requireTxnPin } = require('../middleware/txnPin.middleware');

const router = express.Router();
router.use(authenticate);

router.get('/catalog', controller.catalog);
router.get('/catalog/:category', [param('category').isString().isLength({ min: 2, max: 20 })], controller.billers);
router.get('/catalog/:category/:billerId', [param('billerId').isString().isLength({ min: 1, max: 40 })], controller.items);

const payload = [
  body('category').isString().isLength({ min: 2, max: 20 }),
  body('itemId').isString().isLength({ min: 3, max: 90 }),
  body('customerRef').isString().isLength({ min: 4, max: 40 }),
];
router.post('/validate', payload, controller.validate);
router.post('/pay', requireTxnPin, [...payload, body('amount').optional().isFloat({ gt: 0 }), body('expectedTotal').optional().isFloat({ gt: 0 })], controller.pay);

router.get('/orders', controller.orders);
router.get('/orders/:orderId', controller.order);

router.get('/admin/settings', authorize('ADMIN', 'SUPER_ADMIN'), globalStaff, controller.adminSettings);
router.put('/admin/settings', authorize('ADMIN', 'SUPER_ADMIN'), globalStaff, controller.saveSettings);
router.get('/admin/earnings', authorize('ADMIN', 'SUPER_ADMIN'), globalStaff, controller.earnings);

module.exports = router;
