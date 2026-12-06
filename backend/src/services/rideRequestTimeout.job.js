'use strict';
// Releases rides that were sent to one driver and not answered. Modelled on payments/sweeper.job.js.
// The conditional update inside releaseUnansweredRide means two instances running at once cannot double-release.
const prisma = require('../lib/prisma');
const dispatch = require('./rideDispatch.service');

const DEFAULT_TIMEOUT_SECS = 60;   // the driver app counts down from 45
const EVERY_MS = 15 * 1000;
let timer = null;
let running = false;

const runOnce = async ({ io, log = console, now = Date.now() } = {}) => {
  if (running) return { skipped: true };
  running = true;
  try {
    const secs = Math.max(30, Number(process.env.RIDE_REQUEST_TIMEOUT_SECS) || DEFAULT_TIMEOUT_SECS);
    const stale = await prisma.ride.findMany({
      where: { status: 'REQUESTED', notes: { startsWith: 'TARGETED:' }, requestedAt: { lt: new Date(now - secs * 1000) } },
      select: { id: true }, take: 50,
    });
    let released = 0;
    for (const r of stale) {
      const out = await dispatch.releaseUnansweredRide({ rideId: r.id, reason: 'DRIVER_TIMEOUT', io, log });
      if (out.released) released += 1;
    }
    if (released) log.info?.(`[Cron] Unanswered driver requests released: ${released}`);
    return { checked: stale.length, released };
  } catch (err) {
    log.error?.('[Cron] Ride request timeout error:', err.message);
    return { error: err.message };
  } finally { running = false; }
};

/** RIDE_REQUEST_TIMEOUT_ENABLED=false turns it off. RIDE_REQUEST_TIMEOUT_SECS overrides 60 (minimum 30). */
const start = (log = console, io) => {
  if (timer || String(process.env.RIDE_REQUEST_TIMEOUT_ENABLED || 'true').toLowerCase() === 'false') return false;
  timer = setInterval(() => runOnce({ io, log }), EVERY_MS);
  timer.unref?.();
  return true;
};
const stop = () => { if (timer) clearInterval(timer); timer = null; };

module.exports = { start, stop, runOnce };
