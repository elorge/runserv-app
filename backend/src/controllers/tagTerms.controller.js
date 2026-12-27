'use strict';
const prisma = require('../lib/prisma');
const svc = require('../services/tagAlong/tagTerms.service');
const { logActivity } = require('../utils/auditLog');
const ok = (res, data) => res.status(200).json({ success: true, data });
const roleOf = (v) => (String(v).toUpperCase() === 'HOST' ? 'HOST' : 'RIDER');

exports.get = async (req, res) => {
  const role = roleOf(req.query.role);
  ok(res, { terms: svc.view(role, req.user.countryCode), accepted: (await svc.status(prisma, req.user.id, role)).accepted });
};
exports.accept = async (req, res) => {
  const role = roleOf(req.body?.role);
  const r = await svc.accept(prisma, req.user.id, role, { version: req.body?.version, ip: req.ip });
  await logActivity({ userId: req.user.id, action: 'tag_terms_accept', entityType: 'tagTerms', entityId: `${role}:${r.version}`, details: r, req });
  ok(res, r);
};
