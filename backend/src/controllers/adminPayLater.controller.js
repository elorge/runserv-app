// backend/src/controllers/adminPayLater.controller.js — admin switch, Test Bank, exposure and settlement for pay later
'use strict';
const svc = require('../services/payLater.service');

const ok = (res, data, status = 200) => res.status(status).json({ success: true, data });

exports.getSettings = async (req, res) => ok(res, { enabled: await svc.isEnabled(true), testBank: await svc.testBankStatus() });
exports.putSettings = async (req, res) => ok(res, { enabled: await svc.setEnabled(req.body.enabled === true, req.user.id) });
exports.testBank    = async (req, res) => ok(res, { testBank: await svc.ensureTestBank({ actorId: req.user.id, active: req.body.active === true }) });
exports.exposure    = async (req, res) => ok(res, { banks: await svc.exposure() });
exports.settle      = async (req, res) => ok(res, await svc.settle({ bankPartnerId: req.body.bankPartnerId, reference: req.body.reference, amount: req.body.amount, upTo: req.body.upTo, actorId: req.user.id }));
exports.setLimits   = async (req, res) => ok(res, await svc.setBankLimits({ bankPartnerId: req.params.id, exposureCap: req.body.exposureCap, maxPerTrip: req.body.maxPerTrip, settlementDays: req.body.settlementDays, verification: req.body.verification, nubanBankCode: req.body.nubanBankCode }));
