// backend/src/services/bills/reconcile.job.js - every 2 minutes: settle bill orders that are still open (provider slow or unreachable
// when the customer paid). Disable with BILLS_SWEEPER_ENABLED=false. Does nothing unless BILLS_ENABLED=true.
'use strict';
const svc = require('./bills.service');

let timer = null;
exports.start = (logger) => {
  if (String(process.env.BILLS_SWEEPER_ENABLED) === 'false' || String(process.env.BILLS_ENABLED).toLowerCase() !== 'true') return false;
  const run = async () => {
    try {
      const r = await svc.reconcileOpen();
      if (r.settled) logger.info(`[bills] reconcile: checked ${r.checked}, settled ${r.settled}`);
    } catch (e) { logger.warn(`[bills] reconcile failed: ${e.message}`); }
  };
  timer = setInterval(run, 2 * 60 * 1000);
  if (timer.unref) timer.unref();
  run();
  return true;
};
exports.stop = () => { if (timer) clearInterval(timer); timer = null; };
