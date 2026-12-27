'use strict';
// Travel background work, every minute: release expired holds, lapse unpaid bookings, automatic balance payments, reminders,
// go/no-go decisions, resale refunds, finish ended events; once a day check that event money adds up.
// Runs only when TRAVEL_ENABLED=true. Switch off on its own with TRAVEL_JOBS_ENABLED=false.
let timer = null; let running = false; let lastReconcile = 0;

const runOnce = async ({ log = console, prisma = require('../lib/prisma'), now = new Date() } = {}) => {
  if (running) return { skipped: true };
  running = true;
  try {
    if (!require('./travel/travelFlags').envOn()) return { skipped: true };
    const jobs = require('./travel/travelJobs.service');
    const r = await jobs.runAll(prisma, { notify: require('./notification.service').notify, now, log });
    const brief = Object.entries(r).filter(([, v]) => v).map(([k, v]) => `${k}=${v}`).join(' ');
    if (brief) log.info?.(`[Cron] Travel: ${brief}`);
    if (now.getTime() - lastReconcile > 24 * 3600 * 1000) {
      lastReconcile = now.getTime();
      const rec = await jobs.reconcile(prisma).catch((e) => { log.error?.('[Cron] Travel reconcile:', e.message); return null; });
      if (rec) log.info?.(`[Cron] Travel escrow check: ${rec.events} event(s), ${rec.problems.length} problem(s)`);
    }
    return r;
  } catch (e) { log.error?.('[Cron] Travel jobs error:', e.message); return { error: e.message }; }
  finally { running = false; }
};
const start = (log = console) => {
  if (timer || String(process.env.TRAVEL_JOBS_ENABLED || 'true').toLowerCase() === 'false') return false;
  timer = setInterval(() => runOnce({ log }), 60 * 1000); timer.unref?.();
  return true;
};
const stop = () => { if (timer) clearInterval(timer); timer = null; };
module.exports = { start, stop, runOnce };
