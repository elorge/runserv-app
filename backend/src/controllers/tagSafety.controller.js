'use strict';
const prisma = require('../lib/prisma');
const { logActivity } = require('../utils/auditLog');
const notificationService = require('../services/notification.service');
const svc = require('../services/tagAlong/tagSafety.service');

const me = (req) => ({ id: req.user.id, countryCode: req.user.countryCode });
const ok = (res, data, status = 200) => res.status(status).json({ success: true, data });
const notify = notificationService.notify;

exports.share = async (req, res) => ok(res, await svc.shareLink(prisma, me(req), req.params.id));
exports.sos = async (req, res) => {
  const r = await svc.sos(prisma, me(req), { tripId: req.params.id, lat: req.body?.lat, lng: req.body?.lng }, { notify });
  await logActivity({ userId: req.user.id, action: 'tag_sos', entityType: 'tagTrip', entityId: req.params.id, details: { reportId: r.reportId }, req });
  ok(res, r, 201);
};
exports.report = async (req, res) => ok(res, await svc.report(prisma, me(req), { tripId: req.params.id, kind: req.body?.kind, details: req.body?.details }), 201);
exports.rate = async (req, res) => ok(res, await svc.rate(prisma, me(req), req.params.id, { stars: req.body?.stars }, { notify }));

// Public (no sign-in): the share link.
exports.sharedJson = async (req, res) => ok(res, { trip: await svc.sharedView(prisma, req.params.token) });
exports.sharedPage = async (req, res) => {
  const valid = !!svc.parseToken(req.params.token);
  res.set({ 'Content-Type': 'text/html; charset=utf-8', 'Cache-Control': 'no-store', 'Referrer-Policy': 'no-referrer',
    'Content-Security-Policy': "default-src 'none'; script-src 'unsafe-inline'; style-src 'unsafe-inline'; connect-src 'self'; frame-src https://www.openstreetmap.org; base-uri 'none'; form-action 'none'" });
  res.status(valid ? 200 : 404).send(valid ? svc.sharePage(req.params.token) : '<!doctype html><title>Runserv</title><p>This link is not valid.</p>');
};

// Staff
exports.adminReports = async (req, res) => ok(res, await svc.adminReports(prisma, { status: ['OPEN', 'RESOLVED'].includes(req.query.status) ? req.query.status : (req.query.status === 'ALL' ? '' : 'OPEN'), page: Math.max(1, parseInt(req.query.page, 10) || 1) }));
exports.adminResolve = async (req, res) => {
  const r = await svc.resolveReport(prisma, { id: req.user.id }, req.params.id, { resolution: req.body?.resolution, suspendHost: req.body?.suspendHost === true }, { notify });
  await logActivity({ userId: req.user.id, action: 'tag_report_resolve', entityType: 'tagReport', entityId: req.params.id, details: { ...r, resolution: req.body?.resolution }, req });
  ok(res, r);
};
