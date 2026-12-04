// backend/src/routes/adverts.routes.js
//   customer → mounted at /api/ads          (any signed-in customer)
//   admin    → mounted at /api/admin/ads    (inside admin.routes.js; ADMIN / SUPER_ADMIN change, SUPPORT can read)
'use strict';
const express = require('express');
const rateLimit = require('express-rate-limit');
const { body, param, query } = require('express-validator');
const { authenticate, authorize } = require('../middleware/auth.middleware');
const validate = require('../middleware/validate');
const globalStaff = require('../middleware/globalStaff');
const uploadService = require('../services/upload.service');
const c = require('../controllers/adverts.controller');

const limiter = (max) => rateLimit({ windowMs: 60 * 1000, max, standardHeaders: true, legacyHeaders: false, message: { success: false, message: 'Too many requests, please try again shortly.' } });
const id = param('id').isUUID();

// ── Customers ──
const customer = express.Router();
customer.use(authenticate);
customer.get('/', limiter(60), c.list);
customer.post('/impressions', limiter(30), [body('adIds').isArray({ min: 1, max: 8 }), body('adIds.*').isUUID()], validate, c.impressions);
customer.post('/:id/click', limiter(10), id, validate, c.click);

// ── Staff ──
// Ads are platform-wide, so country-limited staff are shut out (same rule as fleets and bank offers).
const admin = express.Router();
admin.use(globalStaff);
const read = authorize('ADMIN', 'SUPER_ADMIN', 'SUPPORT');
const write = authorize('ADMIN', 'SUPER_ADMIN');
admin.get('/', read, [query('status').optional().isIn(['DRAFT', 'ACTIVE', 'PAUSED'])], validate, c.adminList);
admin.post('/image', write, limiter(20), ...uploadService.uploadAdImage(), c.adminImage);   // before /:id so "image" is never read as an id
admin.post('/', write, c.adminCreate);
admin.get('/:id', read, id, [query('days').optional().isInt({ min: 1, max: 90 })], validate, c.adminGet);
admin.put('/:id', write, id, validate, c.adminUpdate);
admin.post('/:id/status', write, id, [body('status').isIn(['DRAFT', 'ACTIVE', 'PAUSED'])], validate, c.adminStatus);
admin.delete('/:id', write, id, validate, c.adminDelete);

module.exports = { customer, admin };
