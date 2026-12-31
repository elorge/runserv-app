'use strict';
// /api/partner/travel: the limited portal for a travel partner's people. Only their own events; decisions need OWNER or APPROVER.
const express = require('express');
const { authenticate } = require('../middleware/auth.middleware');
const partners = require('../services/travel/travelPartner.service');
const ctl = require('../controllers/travel.controller');
const prisma = require('../lib/prisma');
const router = express.Router();
router.use(authenticate);
router.use(async (req, res, next) => {
  try {
    const m = await partners.membership(prisma, req.user.id);
    if (!m) return res.status(403).json({ success: false, code: 'TRAVEL_NOT_PARTNER', message: 'This account is not a travel partner account.' });
    req.travelPartner = m; next();
  } catch (e) { next(e); }
});
const canDecide = (req, res, next) => (['OWNER', 'APPROVER'].includes(req.travelPartner.role) ? next() : res.status(403).json({ success: false, code: 'TRAVEL_VIEW_ONLY', message: 'Your account can view but not approve.' }));
const planner = require('../services/travel/tripPlan.service');
const planSend = (fn) => async (req, res, next) => { try { res.json({ success: true, data: await fn(req) }); } catch (e) { next(e); } };
router.get('/plans', planSend((req) => planner.demand(prisma, { countries: [req.user.countryCode || 'NG'] })));
router.get('/me', ctl.partnerMe);
router.post('/image', canDecide, ...require('../services/upload.service').uploadTravelImage(), (req, res) => res.status(200).json({ success: true, data: { url: req.adImage.url } }));
router.post('/events', canDecide, ctl.partnerPost);
router.put('/events/:id', canDecide, ctl.partnerPost);
router.get('/events', ctl.partnerEvents);
router.get('/events/:id', ctl.partnerEvent);
router.get('/events/:id/bookings', ctl.partnerBookings);
router.get('/settlements', ctl.partnerSettlements);
router.get('/events/:id/manifest', ctl.partnerManifest);
router.get('/events/:id/travellers/progress', ctl.partnerTravellerProgress);
router.post('/events/:id/travellers/reveal', ctl.partnerTravellerReveal);
router.post('/travellers/:id/docs/:key/review', ctl.partnerDocReview);
router.post('/travellers/:id/docs/:key/link', ctl.partnerDocLink);
router.post('/events/:id/updates', ctl.partnerUpdatePost);
router.post('/bookings/:id/board', ctl.partnerBoard(true));
router.post('/bookings/:id/unboard', ctl.partnerBoard(false));
router.post('/events/:id/approve', canDecide, ctl.partnerApprove);
router.post('/events/:id/reject', canDecide, ctl.partnerReject);
module.exports = router;
