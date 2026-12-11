// backend/src/services/staffNotify.js — one place to tell the admin team that something needs them.
//
// Staff see these in the admin bell and on the Notifications page. Pass `data.adminPath` (an in-app path such as
// "/fleets/<id>") and a click on the notification opens exactly that page. It never throws: an alert that cannot be
// delivered must never break the action that caused it (an application, an upload, a request).
'use strict';
const prisma = require('../lib/prisma');
const { staffMarkets } = require('../utils/marketScope');

const DEFAULT_ROLES = ['ADMIN', 'SUPER_ADMIN'];
const up = (v) => String(v ?? '').trim().toUpperCase();

/** Staff limited to certain countries only hear about their own; unrestricted staff hear about everything. */
const pickRecipients = (staff, countryCode) => {
  const cc = up(countryCode);
  return staff.filter((u) => {
    const markets = staffMarkets(u);
    return !cc || markets.length === 0 || markets.includes(cc);
  });
};

/** A path is accepted only if it stays inside the admin app (starts with a single "/"). */
const safePath = (p) => (typeof p === 'string' && /^\/(?!\/)[\w\-./?=&%:#]*$/.test(p) ? p : undefined);

/**
 * @param {object} o
 * @param {string} o.title, o.message, o.type
 * @param {object} [o.data]          extra payload (ids). `adminPath` is where a click should take the staff member.
 * @param {string} [o.countryCode]   only staff covering this market (or unrestricted staff) are told
 * @param {string[]} [o.roles]       default ADMIN + SUPER_ADMIN; add 'SUPPORT' or 'MODERATOR' where they handle it
 * @param {string} [o.exceptUserId]  do not notify the person who did the thing
 * @returns {Promise<number>} how many staff were notified
 */
const notifyStaff = async ({ title, message, type, data = {}, countryCode, roles = DEFAULT_ROLES, exceptUserId } = {}) => {
  try {
    const staff = await prisma.user.findMany({
      where: { role: { in: roles }, isActive: true, isSuspended: false, isDeleted: false },
      select: { id: true, role: true, supportCountries: true },
    });
    const recipients = pickRecipients(staff, countryCode).filter((u) => u.id !== exceptUserId);
    if (!recipients.length) return 0;
    const notifications = require('./notification.service');
    const payload = { ...data, ...(safePath(data.adminPath) ? {} : { adminPath: undefined }) };
    if (payload.adminPath === undefined) delete payload.adminPath;
    const results = await Promise.allSettled(recipients.map((u) => notifications.notify({ userId: u.id, title, message, type, data: payload })));
    results.filter((r) => r.status === 'rejected').forEach((r) => console.error('[staffNotify] failed:', r.reason?.message));
    return results.filter((r) => r.status === 'fulfilled').length;
  } catch (e) {
    console.error('[staffNotify] failed:', e.message);
    return 0;
  }
};

module.exports = { notifyStaff, pickRecipients, safePath };
