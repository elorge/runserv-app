'use strict';
// Bell alerts for work waiting on Runserv staff. Fire-and-forget: it never delays or breaks the action that caused it.
// These pages are closed to country-limited staff, so the 'ZZ' market leaves them out.
const recent = new Map();   // stops one item ringing again and again (per server process)
const QUIET_MS = 30 * 60 * 1000;

const staffAlert = ({ type, title, message, path, key, exceptUserId }) => {
  try {
    if (key) {
      const k = `${type}:${key}`;
      if (Date.now() - (recent.get(k) || 0) < QUIET_MS) return;
      recent.set(k, Date.now());
    }
    Promise.resolve(require('./staffNotify').notifyStaff({ type, title, message, exceptUserId, countryCode: 'ZZ', data: { adminPath: path } })).catch(() => {});
  } catch (e) { console.error('[staffAlert] failed:', e.message); }
};
module.exports = { staffAlert };
