// backend/src/services/payLater/reconcile.job.js — every 2 minutes: free stale holds, finish failed confirmations.
// Disable with PAYLATER_SWEEPER_ENABLED=false.
'use strict';
const svc = require('../payLater.service');

let timer = null;
exports.start = (logger) => {
  if (String(process.env.PAYLATER_SWEEPER_ENABLED) === 'false') return false;
  const run = async () => {
    try {
      await svc.isEnabled(true);                           // also keeps the admin switch fresh across server instances
      const r = await svc.reconcile();
      if (r.released || r.confirmed) logger.info(`[payLater] reconcile: released ${r.released}, confirmed ${r.confirmed}`);
    } catch (err) { logger.warn(`[payLater] reconcile failed: ${err.message}`); }
  };
  timer = setInterval(run, 2 * 60 * 1000);
  if (timer.unref) timer.unref();
  run();
  return true;
};
exports.stop = () => { if (timer) clearInterval(timer); timer = null; };
