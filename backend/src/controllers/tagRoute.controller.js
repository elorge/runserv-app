'use strict';
const prisma = require('../lib/prisma');
const { AppError } = require('../middleware/errorHandler');
const { logActivity } = require('../utils/auditLog');
const notificationService = require('../services/notification.service');
const { marketWhere, canActInMarket } = require('../utils/marketScope');
const routes = require('../services/tagAlong/tagRoute.service');

const userCtx = async (req) => prisma.user.findUnique({ where: { id: req.user.id }, select: { id: true, countryCode: true } });
const num = (v) => Number(v);

// ── Host ─────────────────────────────────────────────────────────────────────
exports.priceBand = async (req, res) => {
  const q = req.query;
  const origin = { lat: num(q.originLat), lng: num(q.originLng) }; const destination = { lat: num(q.destLat), lng: num(q.destLng) };
  if (![origin.lat, origin.lng, destination.lat, destination.lng].every(Number.isFinite)) throw new AppError('Choose a start and an end first.', 400);
  res.status(200).json({ success: true, data: await routes.quoteBand(prisma, await userCtx(req), { origin, destination }) });
};
exports.create = async (req, res) => {
  const route = await routes.createRoute(prisma, await userCtx(req), req.body || {});
  await logActivity({ userId: req.user.id, action: 'tag_route_create', entityType: 'tagRoute', entityId: route.id, details: { status: route.status }, req });
  res.status(201).json({ success: true, data: { route } });
};
exports.mine = async (req, res) => res.status(200).json({ success: true, data: { routes: await routes.myRoutes(prisma, req.user.id) } });
exports.update = async (req, res) => {
  const route = await routes.updateRoute(prisma, await userCtx(req), req.params.id, req.body || {});
  res.status(200).json({ success: true, data: { route } });
};
const hostAction = (action) => async (req, res) => res.status(200).json({ success: true, data: await routes.hostChange(prisma, await userCtx(req), req.params.id, action, { notify: notificationService.notify }) });
exports.pause = hostAction('pause'); exports.resume = hostAction('resume'); exports.close = hostAction('close');

// ── Staff ────────────────────────────────────────────────────────────────────
const USER_SELECT = { id: true, publicId: true, firstName: true, lastName: true, phone: true, countryCode: true };
exports.adminList = async (req, res) => {
  const status = ['PENDING_REVIEW', 'ACTIVE', 'PAUSED', 'REJECTED', 'CLOSED'].includes(req.query.status) ? req.query.status : undefined;
  const market = marketWhere(req.user, req.query.country);
  const where = { ...(status && { status }), ...(market && { countryCode: market.countryCode }) };
  const page = Math.max(1, parseInt(req.query.page, 10) || 1); const limit = Math.min(50, parseInt(req.query.limit, 10) || 20);
  const [rows, total, counts] = await Promise.all([
    prisma.tagRoute.findMany({ where, orderBy: { createdAt: 'desc' }, skip: (page - 1) * limit, take: limit, include: { pickupPoints: true, vehicle: true, host: { include: { user: { select: USER_SELECT } } } } }),
    prisma.tagRoute.count({ where }),
    prisma.tagRoute.groupBy({ by: ['status'], _count: { _all: true } }),
  ]);
  const { getEffectiveSettings } = require('../services/countrySettings.service');
  const pricing = require('../services/tagAlong/tagPricing');
  const cache = {};
  const out = [];
  for (const r of rows) {
    cache[r.countryCode] = cache[r.countryCode] || await getEffectiveSettings(r.countryCode);
    const { values, currency } = cache[r.countryCode];
    out.push({ ...routes.routeView(r), host: { id: r.hostId, userId: r.host.userId, status: r.host.status, completedTrips: r.host.completedTrips, strikes: r.host.strikes, user: r.host.user },
      band: pricing.priceBand({ distanceKm: r.distanceKm, values, currency, capOverride: r.priceCapOverride, floorOverride: r.priceFloorOverride }),
      defaultFeePercent: Number(values.tag_service_fee_percent) });
  }
  res.status(200).json({ success: true, data: { routes: out, total, page, pages: Math.ceil(total / limit), counts: Object.fromEntries(counts.map((c) => [c.status, c._count._all])) } });
};

const guard = async (req) => {
  const r = await prisma.tagRoute.findUnique({ where: { id: req.params.id }, include: { pickupPoints: true } });
  if (!r) throw new AppError('Route not found.', 404);
  if (!canActInMarket(req.user, r.countryCode)) throw new AppError('This route is outside your assigned countries.', 403);
  return r;
};
const audit = (req) => (a) => logActivity({ ...a, req });
const reviewAction = (action) => async (req, res) => {
  await guard(req);
  res.status(200).json({ success: true, data: await routes.review(prisma, { routeId: req.params.id, action, admin: req.user, note: req.body?.note, notify: notificationService.notify, audit: audit(req) }) });
};
exports.approve = reviewAction('approve'); exports.reject = reviewAction('reject');
const adminStatus = (action) => async (req, res) => {
  const route = await guard(req);
  const out = await routes.changeStatus(prisma, { route, action, admin: req.user, notify: notificationService.notify, cancelBooked: req.body?.cancelBooked === true });
  await logActivity({ userId: req.user.id, action: `tag_route_${action}`, entityType: 'tagRoute', entityId: route.id, details: { note: String(req.body?.note || '').slice(0, 200) || null, cancelledTrips: out.cancelledTrips }, req });
  if (req.body?.note) notificationService.notify({ userId: (await prisma.tagHost.findUnique({ where: { id: route.hostId } })).userId, title: 'Route update', message: String(req.body.note).slice(0, 300), type: 'TAG_ROUTE', data: { routeId: route.id } }).catch(() => {});
  res.status(200).json({ success: true, data: out });
};
exports.adminPause = adminStatus('pause'); exports.adminResume = adminStatus('resume'); exports.adminClose = adminStatus('close');
exports.overrides = async (req, res) => { await guard(req); res.status(200).json({ success: true, data: await routes.setOverrides(prisma, { routeId: req.params.id, admin: req.user, body: req.body || {}, audit: audit(req) }) }); };
