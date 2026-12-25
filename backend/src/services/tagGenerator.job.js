'use strict';
// Keeps every active Tag Along route stocked with dated trips for the booking window. Switch off with TAG_GENERATOR_ENABLED=false.
const gen = require('./tagAlong/tagGenerator');
let timer = null; let running = false;

const runOnce = async ({ log = console, prisma = require('../lib/prisma') } = {}) => {
  if (running) return { skipped: true };
  running = true;
  try {
    const flags = require('./tagAlong/tagFlags');
    if (!flags.envOn()) return { skipped: true };
    const r = await gen.runAll(prisma);
    if (r.created) log.info?.(`[Cron] Tag Along trips: ${r.created} created for ${r.routes} routes`);
    return r;
  } catch (e) { log.error?.('[Cron] Tag Along generator error:', e.message); return { error: e.message }; }
  finally { running = false; }
};

const start = (log = console) => {
  if (timer || String(process.env.TAG_GENERATOR_ENABLED || 'true').toLowerCase() === 'false') return false;
  timer = setInterval(() => runOnce({ log }), 6 * 60 * 60 * 1000); timer.unref?.();
  setTimeout(() => runOnce({ log }), 90 * 1000).unref?.();
  return true;
};
const stop = () => { if (timer) clearInterval(timer); timer = null; };
module.exports = { start, stop, runOnce };
