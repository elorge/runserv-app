'use strict';
const svc = require('../services/phoneReminder.service');
const { AppError } = require('../middleware/errorHandler');

exports.summary = async (req, res) => res.json({ success: true, data: await svc.summary() });
exports.remind = async (req, res) => {
  const out = await svc.remindAll({ adminId: req.user.id });
  if (out.error) throw new AppError(out.error, out.status);
  res.json({ success: true, message: `Reminder sent to ${out.sent} people.`, data: out });
};
