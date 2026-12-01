// backend/src/controllers/payLater.controller.js — customer side of "ride now, pay later" (mounted at /api/pay-later)
'use strict';
const svc = require('../services/payLater.service');

const ok = (res, data, status = 200) => res.status(status).json({ success: true, data });

exports.offers = async (req, res) => ok(res, await svc.listOffers(req.user));
exports.check  = async (req, res) => ok(res, { offer: await svc.checkEligibility(req.user, req.params.offerId, { accountNumber: req.body.accountNumber }) });
exports.verify = async (req, res) => ok(res, { offer: await svc.verifyCode(req.user, req.params.offerId, req.body.code) });
exports.lines  = async (req, res) => ok(res, { enabled: await svc.isEnabled(), lines: await svc.myLines(req.user) });

// The response box: a bank posts signed messages here (eligibility decisions, revocations, "we paid" notices).
// Same signing as the referral callbacks: X-Runserv-Timestamp + X-Runserv-Signature (HMAC-SHA256) with the bank's own secret.
exports.callback = async (req, res) => {
  const prisma = require('../lib/prisma');
  const receipts = require('../services/bankReceipts.service');
  const bankSvc = require('../services/bankOffers.service');
  const bank = await prisma.bankPartner.findUnique({ where: { id: req.params.bankPartnerId }, select: { id: true, status: true, payLaterAdapter: true } });
  // One answer for an unknown bank, a bad signature or a stopped bank: never reveal which bank ids exist.
  if (!bank || bank.status === 'TERMINATED' || !bank.payLaterAdapter) return res.status(401).json({ success: false, message: 'Invalid signature.' });
  const secret = await receipts.resolveBankSecret(bank.id);
  const raw = Buffer.isBuffer(req.body) ? req.body.toString('utf8') : String(req.body ?? '');
  const okSig = bankSvc.verifyCallbackSignature({ secret, timestamp: req.headers['x-runserv-timestamp'], signature: req.headers['x-runserv-signature'], rawBody: raw });
  if (!okSig) return res.status(401).json({ success: false, message: 'Invalid signature.' });
  let body; try { body = JSON.parse(raw); } catch { return res.status(400).json({ success: false, message: 'Invalid JSON.' }); }
  return ok(res, await svc.applyBankEvent({ bankPartnerId: bank.id, body }));
};
