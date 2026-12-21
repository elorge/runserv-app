'use strict';
// "Verify your phone number" reminders. Only meaningful when SMS is on (the check sends an SMS code).
const prisma = require('../lib/prisma');
const featureSettings = require('./featureSettings');
const notificationService = require('./notification.service');

const KEY = 'phoneReminder.state';
const COOLDOWN_MS = 24 * 60 * 60 * 1000;
const ROLES = ['CUSTOMER', 'DRIVER', 'DELIVERY_PARTNER'];

exports.smsOn = () => String(process.env.ENABLE_SMS_DELIVERY).toLowerCase() === 'true';
const where = () => ({ role: { in: ROLES }, isActive: true, isDeleted: false, isSuspended: false, phoneVerifiedAt: null });

exports.summary = async () => {
  const st = await featureSettings.read(KEY);
  const unverified = await prisma.user.count({ where: where() });
  const withPhone = await prisma.user.count({ where: { ...where(), phone: { not: null } } });
  return { smsOn: exports.smsOn(), unverified, withPhone, withoutPhone: unverified - withPhone, lastSentAt: st.lastSentAt || null, lastCount: st.lastCount || 0,
           nextAllowedAt: st.lastSentAt ? new Date(new Date(st.lastSentAt).getTime() + COOLDOWN_MS).toISOString() : null };
};

/** Notify (in-app + push) every active user whose phone is not verified. Once per 24 h. Returns how many were notified. */
exports.remindAll = async ({ adminId, now = new Date() }) => {
  if (!exports.smsOn()) return { error: 'SMS is not switched on, so a phone code cannot be sent yet. Turn SMS on first.', status: 400 };
  const st = await featureSettings.read(KEY);
  if (st.lastSentAt && now - new Date(st.lastSentAt) < COOLDOWN_MS) return { error: 'A reminder was already sent in the last 24 hours.', status: 429 };
  // Claim the slot first so two admins clicking together cannot both send.
  await featureSettings.write(KEY, adminId, { lastSentAt: now.toISOString(), lastCount: 0 }, { category: 'general', description: 'Last admin "verify your phone" reminder' });
  let sent = 0, cursor;
  for (;;) {
    const rows = await prisma.user.findMany({ where: where(), select: { id: true }, orderBy: { id: 'asc' }, take: 200, ...(cursor ? { skip: 1, cursor: { id: cursor } } : {}) });
    if (!rows.length) break;
    for (const r of rows) {
      try {
        await notificationService.notify({ userId: r.id, title: 'Verify your phone number', message: 'Please verify your phone number so drivers and riders can reach you. It takes a minute.', type: 'verify_phone', data: { screen: 'VerifyPhone' } });
        sent += 1;
      } catch (e) { console.error('[phone-reminder] notify failed:', e.message); }
    }
    cursor = rows[rows.length - 1].id;
  }
  await featureSettings.write(KEY, adminId, { lastCount: sent }, { category: 'general', description: 'Last admin "verify your phone" reminder' });
  return { sent };
};
