'use strict';
// Tag Along release 2 and 3 endpoints: bundles, host earnings (later slices add alerts, referral, route pages).
const prisma = require('../lib/prisma');
const { logActivity } = require('../utils/auditLog');
const notificationService = require('../services/notification.service');
const bundleSvc = require('../services/tagAlong/tagBundle.service');
const alertSvc = require('../services/tagAlong/tagAlert.service');
const refSvc = require('../services/tagAlong/tagReferral.service');
const pageSvc = require('../services/tagAlong/tagRoutePage.service');
const womenSvc = require('../services/tagAlong/tagWomen.service');
const earningsSvc = require('../services/tagAlong/tagEarnings.service');

const me = (req) => ({ id: req.user.id, countryCode: req.user.countryCode });
const ok = (res, data, status = 200) => res.status(status).json({ success: true, data });

exports.bundleOptions = async (req, res) => ok(res, await bundleSvc.options(prisma, me(req), req.params.id, { both: req.query.both === 'true' }));
exports.bookBundle = async (req, res) => {
  const r = await bundleSvc.bookBundle(prisma, me(req), { kind: req.body?.kind, tripIds: req.body?.tripIds, pickups: req.body?.pickups || {} }, { notify: notificationService.notify });
  await logActivity({ userId: req.user.id, action: 'tag_book_bundle', entityType: 'tagBundle', entityId: r.bundleId, details: { kind: r.kind, trips: r.bookings.length, total: r.total, saving: r.saving }, req });
  ok(res, r, 201);
};
exports.earnings = async (req, res) => ok(res, await earningsSvc.earnings(prisma, me(req), { days: req.query.days }));

exports.alerts = async (req, res) => ok(res, { alerts: await alertSvc.list(prisma, me(req)) });
exports.createAlert = async (req, res) => ok(res, { alert: await alertSvc.create(prisma, me(req), { origin: req.body?.origin, destination: req.body?.destination }) }, 201);
exports.deleteAlert = async (req, res) => ok(res, await alertSvc.remove(prisma, me(req), req.params.id));
exports.referral = async (req, res) => ok(res, await refSvc.me(prisma, me(req)));
exports.applyReferral = async (req, res) => {
  const r = await refSvc.apply(prisma, me(req), req.body?.code);
  await logActivity({ userId: req.user.id, action: 'tag_referral_apply', entityType: 'tagReferral', entityId: req.user.id, details: {}, req });
  ok(res, r, 201);
};
exports.routeLink = async (req, res) => {
  const row = await pageSvc.load(prisma, req.params.id);
  if (!row) return res.status(404).json({ success: false, message: 'This route is not live.' });
  ok(res, { url: pageSvc.shareUrl(row.id), title: `${row.originLabel} to ${row.destLabel}`, message: `Share a ride on ${row.originLabel} to ${row.destLabel} with Runserv Tag along. Seats from ${row.currency} ${Number(row.seatPrice).toLocaleString('en-US')}.` });
};

exports.womenStatus = async (req, res) => ok(res, await womenSvc.status(prisma, me(req)));
exports.womenSubmit = async (req, res) => {
  const r = await womenSvc.submit(prisma, me(req), { selfieUrl: req.body?.selfieUrl, idUrl: req.body?.idUrl });
  await logActivity({ userId: req.user.id, action: 'tag_women_submit', entityType: 'user', entityId: req.user.id, details: {}, req });
  ok(res, r, 201);
};
// Staff
exports.adminWomenQueue = async (req, res) => ok(res, await womenSvc.queue(prisma, { status: req.query.status, page: Math.max(1, parseInt(req.query.page, 10) || 1) }));
exports.adminWomenReview = (action) => async (req, res) => ok(res, await womenSvc.review(prisma, { userId: req.params.id, action, admin: { id: req.user.id }, note: req.body?.note, notify: notificationService.notify, audit: (e) => logActivity({ ...e, req }) }));
