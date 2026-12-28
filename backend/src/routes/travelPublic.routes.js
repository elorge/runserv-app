'use strict';
// GET /api/public/travel-events: the website's list of upcoming trips. No sign-in. Only fields already shown on the public share page.
// Off (404) unless TRAVEL_ENABLED=true and Nigeria's travel switch is on. Never throws to the browser: an error returns an empty list.
const express = require('express');
const rateLimit = require('express-rate-limit');
const flags = require('../services/travel/travelFlags');
const page = require('../services/travel/travelPage.service');
const router = express.Router();
router.use(rateLimit({ windowMs: 60 * 1000, max: 60, standardHeaders: true, legacyHeaders: false, message: { success: false, message: 'Too many requests.' } }));

const shape = (e) => ({ slug: e.slug, title: e.title, summary: e.summary || null, coverUrl: e.coverUrl && /^https:\/\//.test(e.coverUrl) ? e.coverUrl : null, city: e.city || null, category: e.category || null, startAt: e.startAt, price: Number(e.price), currency: e.currency, seatsLeft: Math.max(0, e.capacity - e.seatsTaken), url: page.shareUrl(e.slug) });

const listUpcoming = async (prisma, now = new Date()) => {
  const rows = await prisma.travelEvent.findMany({ where: { status: 'PUBLISHED', startAt: { gt: now } }, orderBy: { startAt: 'asc' }, take: 24, select: { slug: true, title: true, summary: true, coverUrl: true, city: true, category: true, startAt: true, price: true, currency: true, capacity: true, seatsTaken: true } });
  return rows.map(shape);
};

router.get('/', async (req, res) => {
  if (!(await flags.isEnabled('NG'))) return res.status(404).json({ success: false, message: 'Not available.' });
  let events = [];
  try { events = await listUpcoming(require('../lib/prisma')); } catch { events = []; }
  res.set('Cache-Control', 'public, max-age=120');
  res.json({ success: true, data: { events } });
});

module.exports = router;
module.exports.listUpcoming = listUpcoming;
