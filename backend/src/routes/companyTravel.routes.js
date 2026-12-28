'use strict';
// /api/corporate/travel: a company buys Travel seats for its staff, hands back unused ones, and asks for team outing quotes.
// Needs an organisation portal role. Buying and handing back need ORG_ADMIN or FINANCE; everything is scoped to the signed-in company.
const express = require('express');
const rateLimit = require('express-rate-limit');
const { authenticate } = require('../middleware/auth.middleware');
const corporate = require('../controllers/corporate.controller');
const flags = require('../services/travel/travelFlags');
const ctl = require('../controllers/travel.controller');
const router = express.Router();
router.use(authenticate);
router.use(corporate.loadMember);
router.use(flags.requireEnabled);
router.use(rateLimit({ windowMs: 10 * 60 * 1000, max: 200, standardHeaders: true, legacyHeaders: false, keyGenerator: (req) => req.user?.id || req.ip, message: { success: false, code: 'TRAVEL_RATE_LIMIT', message: 'Too many requests. Please slow down.' } }));
router.get('/events', corporate.need('seeCompanyCost'), ctl.companyEvents);
router.get('/purchases', corporate.need('seeCompanyCost'), ctl.companyList);
router.post('/purchases', corporate.need('buyTravel'), ctl.companyBuy);
router.post('/purchases/:id/return', corporate.need('buyTravel'), ctl.companyReturn);
router.get('/purchases/:id/receipt', corporate.need('seeCompanyCost'), ctl.companyReceipt);
router.get('/quotes', corporate.need('seeCompanyCost'), ctl.companyQuotes);
router.post('/quotes', corporate.need('buyTravel'), ctl.companyQuoteCreate);
module.exports = router;
