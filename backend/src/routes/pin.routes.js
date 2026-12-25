// backend/src/routes/pin.routes.js — login PIN + transaction PIN (see services/pin.service.js)
'use strict';
const express = require('express');
const rateLimit = require('express-rate-limit');
const { authenticate } = require('../middleware/auth.middleware');
const ctrl = require('../controllers/pin.controller');

const limiter = rateLimit({ windowMs: 15 * 60 * 1000, max: 40, standardHeaders: true, legacyHeaders: false, message: { success: false, message: 'Too many attempts, please try again later.' } });
const otpLimiter = rateLimit({ windowMs: 10 * 60 * 1000, max: 5, standardHeaders: true, legacyHeaders: false, message: { success: false, message: 'Too many code requests, please try again later.' } });

const router = express.Router();
router.use(authenticate);
router.get('/status', ctrl.status);
router.post('/otp', otpLimiter, ctrl.requestOtp);
router.post('/login/verify', limiter, ctrl.verifyLogin);
router.post('/:kind/set', limiter, ctrl.set);
router.post('/:kind/remove', limiter, ctrl.remove);
module.exports = router;
