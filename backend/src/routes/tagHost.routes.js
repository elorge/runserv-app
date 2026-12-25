'use strict';
// /api/tag/host: the applicant's side (mounted under tagAlong.routes, so it is live only when Tag Along is switched on).
const express = require('express');
const { body } = require('express-validator');
const controller = require('../controllers/tagHost.controller');

const router = express.Router();
router.get('/me', controller.me);
router.post('/apply', [body('licenceNumber').isString(), body('licenceExpiry').isString(), body('vehicle').isObject()], controller.apply);
module.exports = router;
