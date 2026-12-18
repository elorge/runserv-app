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

/**
 * Open requests (not sent to one named driver) that nobody took: cancel and tell the rider, so they are never left waiting for ever.
 * OPEN_REQUEST_EXPIRY_ENABLED=false turns this off; OPEN_REQUEST_EXPIRY_SECS overrides 180 (minimum 60).
 */
let runningOpen = false;
const expireOpenRequests = async ({ io, log = console, now = Date.now() } = {}) => {
  if (runningOpen || String(process.env.OPEN_REQUEST_EXPIRY_ENABLED || 'true').toLowerCase() === 'false') return { skipped: true };
  runningOpen = true;
  try {
    const secs = Math.max(60, Number(process.env.OPEN_REQUEST_EXPIRY_SECS) || 180);
    const open = await prisma.ride.findMany({
      where: { status: 'REQUESTED', OR: [{ notes: null }, { NOT: { notes: { startsWith: 'TARGETED:' } } }], requestedAt: { lt: new Date(now - secs * 1000) } },
      select: { id: true }, take: 50,
    });
    let expired = 0;
    for (const r of open) {
      const out = await dispatch.releaseUnansweredRide({ rideId: r.id, reason: 'NO_DRIVER_FOUND', io, log, allowOpen: true });
      if (out.released) expired += 1;
    }
    if (expired) log.info?.(`[Cron] Open ride requests expired with no driver: ${expired}`);
    return { checked: open.length, expired };
  } catch (err) {
    log.error?.('[Cron] Open request expiry error:', err.message);
    return { error: err.message };
  } finally { runningOpen = false; }
};

/** RIDE_REQUEST_TIMEOUT_ENABLED=false turns it off. RIDE_REQUEST_TIMEOUT_SECS overrides 60 (minimum 30). */
const start = (log = console, io) => {
  if (timer || String(process.env.RIDE_REQUEST_TIMEOUT_ENABLED || 'true').toLowerCase() === 'false') return false;
  timer = setInterval(() => { runOnce({ io, log }); expireOpenRequests({ io, log }); }, EVERY_MS);
  timer.unref?.();
  return true;
};
const stop = () => { if (timer) clearInterval(timer); timer = null; };

module.exports = { start, stop, runOnce, expireOpenRequests };
