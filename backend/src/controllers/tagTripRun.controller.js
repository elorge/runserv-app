'use strict';
const prisma = require('../lib/prisma');
const { logActivity } = require('../utils/auditLog');
const notificationService = require('../services/notification.service');
const svc = require('../services/tagAlong/tagTripRun.service');

const me = (req) => ({ id: req.user.id, countryCode: req.user.countryCode });
const ok = (res, data, status = 200) => res.status(status).json({ success: true, data });
const notify = notificationService.notify;

exports.trips = async (req, res) => ok(res, { trips: await svc.hostTrips(prisma, me(req)) });
exports.start = async (req, res) => { const r = await svc.startTrip(prisma, me(req), req.params.id, { notify }); await logActivity({ userId: req.user.id, action: 'tag_trip_start', entityType: 'tagTrip', entityId: req.params.id, req }); ok(res, r); };
exports.location = async (req, res) => ok(res, await svc.pushLocation(prisma, me(req), req.params.id, req.body || {}, { notify }));
exports.arrive = async (req, res) => ok(res, await svc.arrive(prisma, me(req), req.params.id, { pickupPointId: req.body?.pickupPointId || null }, { notify }));
exports.board = async (req, res) => { const r = await svc.board(prisma, me(req), req.params.id, req.body?.code, { notify }); ok(res, r); };
exports.noShow = async (req, res) => { const r = await svc.markNoShow(prisma, me(req), req.params.id, { notify }); await logActivity({ userId: req.user.id, action: 'tag_no_show', entityType: 'tagBooking', entityId: req.params.id, req }); ok(res, r); };
exports.complete = async (req, res) => { const r = await svc.completeTrip(prisma, me(req), req.params.id, { notify }); await logActivity({ userId: req.user.id, action: 'tag_trip_complete', entityType: 'tagTrip', entityId: req.params.id, details: { riders: r.riders }, req }); ok(res, r); };
exports.cancelTrip = async (req, res) => {
  const r = await require('../services/tagAlong/tagCancel.service').hostCancelTrip(prisma, me(req), req.params.id, { reason: req.body?.reason }, { notify });
  await logActivity({ userId: req.user.id, action: 'tag_host_cancel_trip', entityType: 'tagTrip', entityId: req.params.id, details: r, req });
  ok(res, r);
};
exports.track = async (req, res) => ok(res, await svc.track(prisma, me(req), req.params.id));
