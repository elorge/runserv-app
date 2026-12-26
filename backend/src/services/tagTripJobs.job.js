'use strict';
// Tag Along background work, every minute: pay hosts for completed trips whose payout is due, and (once a day) delete old location points.
// Only runs when TAG_ALONG_ENABLED=true. Switch off on its own with TAG_TRIP_JOBS_ENABLED=false.
let timer = null; let running = false; let lastPurge = 0; let lastWatch = 0; let lastReconcile = 0;

const runOnce = async ({ log = console, prisma = require('../lib/prisma'), now = new Date() } = {}) => {
  if (running) return { skipped: true };
  running = true;
  try {
    if (!require('./tagAlong/tagFlags').envOn()) return { skipped: true };
    const payout = require('./tagAlong/tagPayout.service');
    const r = await payout.runDue(prisma, { notify: require('./notification.service').notify, log, now });
    if (r.released) log.info?.(`[Cron] Tag Along: paid ${r.released} trip(s)`);
    const cancel = require('./tagAlong/tagCancel.service'); const notify = require('./notification.service').notify;
    const refunded = await cancel.refundSweep(prisma, { notify, now }).catch((e) => { log.error?.('[Cron] Tag Along refund sweep:', e.message); return 0; });
    const offered = await cancel.waitlistSweep(prisma, { notify, now }).catch((e) => { log.error?.('[Cron] Tag Along waitlist sweep:', e.message); return 0; });
    if (refunded) log.info?.(`[Cron] Tag Along: refunded ${refunded} rider(s) of cancelled trips`);
    const watchSvc = require('./tagAlong/tagWatch.service');
    const expired = await watchSvc.expireUnstarted(prisma, { notify, now, log }).catch((e) => { log.error?.('[Cron] Tag Along expire trips:', e.message); return 0; });
    if (expired) log.info?.(`[Cron] Tag Along: cancelled ${expired} trip(s) the host never started`);
    const rec = await watchSvc.autoRecover(prisma, { notify, now, log }).catch((e) => { log.error?.('[Cron] Tag Along auto-recover:', e.message); return { warned: 0, closed: 0 }; });
    if (rec.closed) log.info?.(`[Cron] Tag Along: closed ${rec.closed} trip(s) after lost contact`);
    if (now.getTime() - lastWatch > 10 * 60000) { lastWatch = now.getTime(); await watchSvc.watch(prisma, { now }).catch((e) => log.error?.('[Cron] Tag Along watcher:', e.message)); }
    if (now.getTime() - lastReconcile > 24 * 3600 * 1000) {
      lastReconcile = now.getTime();
      const rec = await watchSvc.reconcile(prisma).catch((e) => { log.error?.('[Cron] Tag Along reconcile:', e.message); return null; });
      if (rec) log.info?.(`[Cron] Tag Along escrow check: ${rec.trips} trip(s), ${rec.problems.length} problem(s)`);
    }
    let purged = 0;
    if (now.getTime() - lastPurge > 24 * 3600 * 1000) {
      lastPurge = now.getTime();
      const { values } = await require('./countrySettings.service').getEffectiveSettings('NG');
      const days = Math.max(1, Number(values.tag_location_retention_days) || 90);
      purged = (await prisma.tagTripLocation.deleteMany({ where: { at: { lt: new Date(now.getTime() - days * 86400000) } } })).count;
      if (purged) log.info?.(`[Cron] Tag Along: removed ${purged} old location points`);
    }
    return { ...r, purged, refunded, offered, expired };
  } catch (e) { log.error?.('[Cron] Tag Along jobs error:', e.message); return { error: e.message }; }
  finally { running = false; }
};

const start = (log = console) => {
  if (timer || String(process.env.TAG_TRIP_JOBS_ENABLED || 'true').toLowerCase() === 'false') return false;
  timer = setInterval(() => runOnce({ log }), 60 * 1000); timer.unref?.();
  return true;
};
const stop = () => { if (timer) clearInterval(timer); timer = null; };
module.exports = { start, stop, runOnce };
