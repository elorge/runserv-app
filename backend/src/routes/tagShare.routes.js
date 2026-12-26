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
router.get('/:token/page', ctl.sharedPage);
router.get('/:token', ctl.sharedJson);
module.exports = router;
