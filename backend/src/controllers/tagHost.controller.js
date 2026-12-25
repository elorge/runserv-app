'use strict';
const prisma = require('../lib/prisma');
const { AppError } = require('../middleware/errorHandler');
const { logActivity } = require('../utils/auditLog');
const notificationService = require('../services/notification.service');
const { marketWhere, canActInMarket } = require('../utils/marketScope');
const host = require('../services/tagAlong/tagHost.service');

// ── Applicant (customer app) ─────────────────────────────────────────────────
exports.me = async (req, res) => {
  res.status(200).json({ success: true, data: { host: await host.getMine(prisma, req.user.id) } });
};

exports.apply = async (req, res) => {
  const user = await prisma.user.findUnique({ where: { id: req.user.id }, select: { id: true, phoneVerifiedAt: true, countryCode: true, firstName: true } });
  const result = await host.apply(prisma, user, req.body || {});
  await logActivity({ userId: req.user.id, action: 'tag_host_apply', entityType: 'tagHost', entityId: result.id, details: {}, req });
  res.status(200).json({ success: true, data: { host: result } });
};

// ── Staff (admin dashboard) ──────────────────────────────────────────────────
const USER_SELECT = { id: true, publicId: true, firstName: true, lastName: true, email: true, phone: true, countryCode: true, profileImage: true };

exports.adminList = async (req, res) => {
  const status = ['PENDING', 'APPROVED', 'REJECTED', 'SUSPENDED'].includes(req.query.status) ? req.query.status : undefined;
  const q = String(req.query.q || '').trim().slice(0, 60);
  const market = marketWhere(req.user, req.query.country);
  const where = {
    ...(status && { status }),
    ...((market || q) && { user: { ...(market || {}), ...(q && { OR: [
      { firstName: { contains: q, mode: 'insensitive' } }, { lastName: { contains: q, mode: 'insensitive' } },
      { email: { contains: q, mode: 'insensitive' } }, { phone: { contains: q } }, { publicId: { contains: q.toUpperCase() } } ] }) } }),
  };
  const page = Math.max(1, parseInt(req.query.page, 10) || 1);
  const limit = Math.min(50, Math.max(1, parseInt(req.query.limit, 10) || 20));
  const [rows, total, counts] = await Promise.all([
    prisma.tagHost.findMany({ where, orderBy: [{ createdAt: 'desc' }], skip: (page - 1) * limit, take: limit, include: { user: { select: USER_SELECT }, vehicles: true } }),
    prisma.tagHost.count({ where }),
    prisma.tagHost.groupBy({ by: ['status'], _count: { _all: true } }),
  ]);
  res.status(200).json({ success: true, data: {
    hosts: rows.map((h) => ({ ...host.hostView(h), userId: h.userId, user: h.user, licenceNumber: h.licenceNumber, createdAt: h.createdAt })),
    total, page, pages: Math.ceil(total / limit),
    counts: Object.fromEntries(counts.map((c) => [c.status, c._count._all])),
  } });
};

exports.adminGet = async (req, res) => {
  const h = await prisma.tagHost.findUnique({ where: { id: req.params.id }, include: { user: { select: USER_SELECT }, vehicles: true } });
  if (!h) throw new AppError('Host not found.', 404);
  if (!canActInMarket(req.user, h.user.countryCode)) throw new AppError('This account is outside your assigned countries.', 403);
  res.status(200).json({ success: true, data: { host: { ...host.hostView(h), userId: h.userId, user: h.user, licenceNumber: h.licenceNumber, createdAt: h.createdAt } } });
};

const decision = (action) => async (req, res) => {
  const h = await prisma.tagHost.findUnique({ where: { id: req.params.id }, include: { user: { select: { countryCode: true } } } });
  if (!h) throw new AppError('Host not found.', 404);
  if (!canActInMarket(req.user, h.user.countryCode)) throw new AppError('This account is outside your assigned countries.', 403);
  const out = await host.decide(prisma, { hostId: req.params.id, action, admin: req.user, reason: req.body?.reason, notify: notificationService.notify, audit: (a) => logActivity({ ...a, req }) });
  res.status(200).json({ success: true, data: out });
};
exports.approve = decision('approve');
exports.reject = decision('reject');
exports.suspend = decision('suspend');
exports.reinstate = decision('reinstate');
