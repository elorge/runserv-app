'use strict';
// Staff view of Tag Along trips and bookings (read only in slice 3). Rider phone numbers are shown to staff only.
const prisma = require('../lib/prisma');
const { marketWhere } = require('../utils/marketScope');

const page = (req) => ({ page: Math.max(1, parseInt(req.query.page, 10) || 1), limit: Math.min(50, parseInt(req.query.limit, 10) || 20) });
const TRIP_STATUS = ['SCHEDULED', 'FULL', 'EN_ROUTE', 'IN_PROGRESS', 'COMPLETED', 'CANCELLED'];
const BOOK_STATUS = ['HELD', 'BOARDED', 'COMPLETED', 'CANCELLED_FREE', 'CANCELLED_LATE', 'NO_SHOW', 'REFUNDED'];
const num = (v) => (v === null || v === undefined ? null : Number(v));

const cancelSvc = require('../services/tagAlong/tagCancel.service');
const { logActivity } = require('../utils/auditLog');
const notificationService = require('../services/notification.service');
exports.cancelTrip = async (req, res) => {
  const r = await cancelSvc.adminCancelTrip(prisma, { id: req.user.id }, req.params.id, { reason: req.body?.reason, strike: req.body?.strike === true }, { notify: notificationService.notify });
  await logActivity({ userId: req.user.id, action: 'tag_admin_cancel_trip', entityType: 'tagTrip', entityId: req.params.id, details: { ...r, reason: req.body?.reason }, req });
  res.json({ success: true, data: r });
};
exports.refundBooking = async (req, res) => {
  const r = await cancelSvc.adminRefundBooking(prisma, { id: req.user.id }, req.params.id, { amount: req.body?.amount, reason: req.body?.reason }, { notify: notificationService.notify });
  await logActivity({ userId: req.user.id, action: 'tag_admin_refund_booking', entityType: 'tagBooking', entityId: req.params.id, details: { ...r, reason: req.body?.reason }, req });
  res.json({ success: true, data: r });
};
const watchSvc = require('../services/tagAlong/tagWatch.service');
exports.finance = async (req, res) => res.json({ success: true, data: { ...(await watchSvc.finance(prisma, { days: Math.min(365, Math.max(1, parseInt(req.query.days, 10) || 30)) })), stuck: await watchSvc.findStuck(prisma) } });
exports.reconcile = async (req, res) => {
  const r = await watchSvc.reconcile(prisma);
  await logActivity({ userId: req.user.id, action: 'tag_reconcile', entityType: 'tagEscrow', entityId: 'all', details: { trips: r.trips, problems: r.problems.length }, req });
  res.json({ success: true, data: r });
};
exports.forceClose = async (req, res) => {
  const r = await watchSvc.forceCloseTrip(prisma, { id: req.user.id }, req.params.id, { reason: req.body?.reason }, { notify: notificationService.notify });
  await logActivity({ userId: req.user.id, action: 'tag_force_close_trip', entityType: 'tagTrip', entityId: req.params.id, details: { ...r, reason: req.body?.reason }, req });
  res.json({ success: true, data: r });
};
exports.trips = async (req, res) => {
  const { page: pg, limit } = page(req);
  const market = marketWhere(req.user, req.query.country);
  const status = TRIP_STATUS.includes(req.query.status) ? req.query.status : undefined;
  const live = req.query.when === 'live';
  const upcomingOnly = req.query.when !== 'past';
  const where = { ...(live ? { status: { in: ['EN_ROUTE', 'IN_PROGRESS'] } } : { ...(status && { status }), departAt: upcomingOnly ? { gte: new Date(Date.now() - 6 * 3600 * 1000) } : { lt: new Date() } }), ...(market && { route: { countryCode: market.countryCode } }) };
  const [rows, total] = await Promise.all([
    prisma.tagTrip.findMany({ where, orderBy: { departAt: upcomingOnly ? 'asc' : 'desc' }, skip: (pg - 1) * limit, take: limit,
      include: { route: { select: { originLabel: true, destLabel: true, currency: true } }, host: { include: { user: { select: { firstName: true, lastName: true, publicId: true, phone: true } } } } } }),
    prisma.tagTrip.count({ where }),
  ]);
  res.status(200).json({ success: true, data: { total, page: pg, pages: Math.ceil(total / limit), trips: rows.map((t) => ({
    id: t.id, direction: t.direction, departAt: t.departAt, status: t.status, lastLocationAt: t.lastLocationAt, startedAt: t.startedAt, payoutDueAt: t.payoutDueAt, payoutDoneAt: t.payoutDoneAt, seats: t.seats, seatsTaken: t.seatsTaken, seatPrice: num(t.seatPrice), feePercent: num(t.feePercent), currency: t.currency,
    from: t.direction === 'RETURN' ? t.route.destLabel : t.route.originLabel, to: t.direction === 'RETURN' ? t.route.originLabel : t.route.destLabel,
    host: { name: `${t.host.user.firstName} ${t.host.user.lastName}`, publicId: t.host.user.publicId, phone: t.host.user.phone },
  })) } });
};

exports.bookings = async (req, res) => {
  const { page: pg, limit } = page(req);
  const market = marketWhere(req.user, req.query.country);
  const status = BOOK_STATUS.includes(req.query.status) ? req.query.status : undefined;
  const q = String(req.query.q || '').trim().slice(0, 60);
  const where = { ...(status && { status }), ...(market && { trip: { route: { countryCode: market.countryCode } } }),
    ...(q && { OR: [{ reference: { contains: q.toUpperCase() } }, { commuter: { OR: [{ publicId: { contains: q.toUpperCase() } }, { email: { contains: q.toLowerCase() } }, { phone: { contains: q } }] } }] }) };
  const [rows, total, held] = await Promise.all([
    prisma.tagBooking.findMany({ where, orderBy: { createdAt: 'desc' }, skip: (pg - 1) * limit, take: limit,
      include: { commuter: { select: { firstName: true, lastName: true, publicId: true, phone: true } }, trip: { include: { route: { select: { originLabel: true, destLabel: true } } } } } }),
    prisma.tagBooking.count({ where }),
    prisma.tagBooking.aggregate({ where: { status: { in: ['HELD', 'BOARDED'] } }, _sum: { total: true }, _count: true }),
  ]);
  res.status(200).json({ success: true, data: { total, page: pg, pages: Math.ceil(total / limit), heldTotal: num(held._sum.total) || 0, heldCount: held._count,
    bookings: rows.map((b) => ({ id: b.id, reference: b.reference, status: b.status, total: num(b.total), seatPrice: num(b.seatPrice), serviceFee: num(b.serviceFee), currency: b.currency, createdAt: b.createdAt,
      commuter: { name: `${b.commuter.firstName} ${b.commuter.lastName}`, publicId: b.commuter.publicId, phone: b.commuter.phone },
      trip: { id: b.tripId, departAt: b.trip.departAt, status: b.trip.status, from: b.trip.direction === 'RETURN' ? b.trip.route.destLabel : b.trip.route.originLabel, to: b.trip.direction === 'RETURN' ? b.trip.route.originLabel : b.trip.route.destLabel } })) } });
};
