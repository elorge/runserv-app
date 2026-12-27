'use strict';
const prisma = require('../lib/prisma');
const { logActivity } = require('../utils/auditLog');
const notificationService = require('../services/notification.service');
const svc = require('../services/tagAlong/tagBooking.service');

const me = (req) => ({ id: req.user.id, countryCode: req.user.countryCode });
const ok = (res, data, status = 200) => res.status(status).json({ success: true, data });

exports.search = async (req, res) => ok(res, { trips: await svc.search(prisma, me(req), req.query) });
exports.detail = async (req, res) => ok(res, { trip: await svc.detail(prisma, me(req), req.params.id) });
exports.book = async (req, res) => {
  const booking = await svc.book(prisma, me(req), req.params.id, { pickupPointId: req.body?.pickupPointId, stopId: req.body?.stopId, company: req.body?.payer === 'ORGANIZATION' ? { payer: 'ORGANIZATION', purpose: req.body.purpose, purposeCategory: req.body.purposeCategory, approvalId: req.body.approvalId } : undefined }, { notify: notificationService.notify });
  await logActivity({ userId: req.user.id, action: 'tag_book', entityType: 'tagBooking', entityId: booking.id, details: { tripId: req.params.id, total: booking.total }, req });
  ok(res, { booking }, 201);
};
exports.join = async (req, res) => ok(res, await svc.joinWaitlist(prisma, me(req), req.params.id));
exports.leave = async (req, res) => ok(res, await svc.leaveWaitlist(prisma, me(req), req.params.id));
const cancelSvc = require('../services/tagAlong/tagCancel.service');
exports.cancelQuote = async (req, res) => ok(res, { quote: await cancelSvc.cancelQuote(prisma, me(req), req.params.id) });
exports.cancel = async (req, res) => {
  const r = await cancelSvc.cancelBooking(prisma, me(req), req.params.id, { notify: notificationService.notify });
  await logActivity({ userId: req.user.id, action: 'tag_cancel_booking', entityType: 'tagBooking', entityId: req.params.id, details: r, req });
  ok(res, r);
};
exports.mine = async (req, res) => ok(res, { bookings: await svc.myBookings(prisma, me(req), req.query.scope) });
exports.one = async (req, res) => ok(res, { booking: await svc.bookingDetail(prisma, me(req), req.params.id) });
