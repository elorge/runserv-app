// backend/src/controllers/adverts.controller.js — Home-screen ads: customer side (/api/ads) and staff side (/api/admin/ads).
// All rules live in services/adverts.service.js; this file only reads the request and shapes the response.
'use strict';
const svc = require('../services/adverts.service');
const { AppError } = require('../middleware/errorHandler');

const ok = (res, data, status = 200) => res.status(status).json({ success: true, data });
/** Kill switch: ADS_ENABLED=false hides every ad from customers at once (staff can still manage them). */
const adsOn = () => String(process.env.ADS_ENABLED ?? 'true').toLowerCase() !== 'false';

// ── Customer ────────────────────────────────────────────────────────────────
exports.list = async (req, res) => {
  const ads = adsOn() ? await svc.listForCustomer({ countryCode: req.user.countryCode || null }) : [];
  return ok(res, { ads, rotationSeconds: svc.rotationSeconds() });
};

exports.impressions = async (req, res) => {
  if (!adsOn()) return ok(res, { counted: 0 });
  return ok(res, { counted: await svc.recordImpressions(req.body.adIds, { userId: req.user.id, countryCode: req.user.countryCode || null }) });
};

/** Counts the tap on our server first, then hands back the advertiser's link. The phone opens only what we return. */
exports.click = async (req, res) => {
  if (!adsOn()) throw new AppError('This ad is not available.', 404);
  const out = await svc.trackClick({ userId: req.user.id, adId: req.params.id, countryCode: req.user.countryCode || null });
  return ok(res, { url: out.url, counted: out.counted });
};

// ── Staff ───────────────────────────────────────────────────────────────────
exports.adminList = async (req, res) => ok(res, await svc.listAdmin({ status: req.query.status || null }));
exports.adminGet = async (req, res) => ok(res, await svc.getAdmin(req.params.id, { days: req.query.days }));
exports.adminCreate = async (req, res) => ok(res, { ad: await svc.createAd({ input: req.body ?? {}, actor: req.user.id, req }) }, 201);
exports.adminUpdate = async (req, res) => ok(res, { ad: await svc.updateAd({ id: req.params.id, input: req.body ?? {}, actor: req.user.id, req }) });
exports.adminStatus = async (req, res) => ok(res, { ad: await svc.setStatus({ id: req.params.id, status: req.body.status, actor: req.user.id, req }) });
exports.adminDelete = async (req, res) => ok(res, await svc.deleteAd({ id: req.params.id, actor: req.user.id, req }));
exports.adminImage = async (req, res) => {
  if (!req.adImage?.url) throw new AppError('Choose an image to upload.', 400);
  return ok(res, { url: req.adImage.url });
};
