// backend/src/controllers/pin.controller.js
'use strict';
const prisma = require('../lib/prisma');
const pinService = require('../services/pin.service');
const { AppError } = require('../middleware/errorHandler');
const { logActivity } = require('../utils/auditLog');

const kindParam = (req) => { if (!pinService.KINDS[req.params.kind]) throw new AppError('Unknown PIN type.', 400); return req.params.kind; };
const freshUser = async (id) => {
  const u = await prisma.user.findUnique({ where: { id }, select: { id: true, email: true, phone: true, password: true, authProvider: true, firstName: true } });
  if (!u) throw new AppError('Account not found.', 404);
  return u;
};
const proofOf = (b = {}) => ({ currentPin: b.currentPin, password: b.password, otp: b.otp });

exports.status = async (req, res) => res.json({ success: true, data: await pinService.status(req.user.id) });

/** Email a code that approves setting or resetting a PIN (for Google accounts, and for "I forgot my PIN"). */
exports.requestOtp = async (req, res) => {
  const user = await freshUser(req.user.id);
  const { tempToken } = await pinService.requestOtp(user);
  res.json({ success: true, message: 'We sent a code to your email.', data: { tempToken } });
};

/** POST /pin/:kind/set  { pin, currentPin | password | otp:{tempToken,code} } */
exports.set = async (req, res) => {
  const kind = kindParam(req);
  const user = await freshUser(req.user.id);
  const st = await pinService.setPin(user, kind, req.body?.pin, proofOf(req.body));
  logActivity({ userId: user.id, action: `pin_${kind}_set`, entityType: 'User', entityId: user.id, details: {}, req });
  res.json({ success: true, message: kind === 'login' ? 'Login PIN saved.' : 'Transaction PIN saved.', data: st });
};

/** POST /pin/:kind/remove  { currentPin | password | otp } */
exports.remove = async (req, res) => {
  const kind = kindParam(req);
  const user = await freshUser(req.user.id);
  const st = await pinService.removePin(user, kind, proofOf(req.body));
  logActivity({ userId: user.id, action: `pin_${kind}_removed`, entityType: 'User', entityId: user.id, details: {}, req });
  res.json({ success: true, message: 'PIN removed.', data: st });
};

/** POST /pin/login/verify  { pin }: the app-lock screen asks this while the session is still signed in. */
exports.verifyLogin = async (req, res) => {
  await pinService.verify(req.user.id, 'login', req.body?.pin);
  res.json({ success: true });
};
