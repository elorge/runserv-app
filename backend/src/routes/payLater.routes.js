// backend/src/routes/payLater.routes.js — mounted at /api/pay-later (customers)
'use strict';
const express = require('express');
const rateLimit = require('express-rate-limit');
const { param, body } = require('express-validator');
const { authenticate } = require('../middleware/auth.middleware');
const validate = require('../middleware/validate');
const c = require('../controllers/payLater.controller');

const limiter = (max) => rateLimit({ windowMs: 60 * 1000, max, standardHeaders: true, legacyHeaders: false, message: { success: false, message: 'Too many requests, please try again shortly.' } });
const router = express.Router();
router.use(authenticate);
router.get('/offers', limiter(60), c.offers);
router.get('/lines', limiter(60), c.lines);
// Eligibility sends the customer's name, phone and email to the bank, so it only ever runs from an explicit tap, and is rate limited.
// The account number is sent to the bank and never stored or logged here.
router.post('/offers/:offerId/check', limiter(6), [param('offerId').isString().notEmpty(), body('accountNumber').isString().matches(/^[0-9\s-]{10,14}$/).withMessage('Enter a valid 10-digit account number.')], validate, c.check);
router.post('/offers/:offerId/verify', limiter(10), [param('offerId').isString().notEmpty(), body('code').isString().matches(/^[0-9]{4,8}$/).withMessage('Enter the code from your bank.')], validate, c.verify);
module.exports = router;
