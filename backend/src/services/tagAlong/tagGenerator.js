'use strict';
// Turns a route (the host's standing offer) into dated trips. Safe to run any number of times: a trip is unique per route, date and direction.
const DAY_BITS = [1, 2, 4, 8, 16, 32, 64];          // Monday .. Sunday
const pad = (n) => String(n).padStart(2, '0');

const dayBitOf = (dateStr) => { const [y, m, d] = dateStr.split('-').map(Number); return DAY_BITS[(new Date(Date.UTC(y, m - 1, d)).getUTCDay() + 6) % 7]; };
const localDate = (now, offsetMin) => new Date(now.getTime() + offsetMin * 60000).toISOString().slice(0, 10);
const addDays = (dateStr, n) => { const [y, m, d] = dateStr.split('-').map(Number); const t = new Date(Date.UTC(y, m - 1, d + n)); return `${t.getUTCFullYear()}-${pad(t.getUTCMonth() + 1)}-${pad(t.getUTCDate())}`; };
const departUtc = (dateStr, hhmm, offsetMin) => { const [y, m, d] = dateStr.split('-').map(Number); const [h, mi] = hhmm.split(':').map(Number); return new Date(Date.UTC(y, m - 1, d, h, mi) - offsetMin * 60000); };
const dateOnly = (s) => new Date(`${s}T00:00:00.000Z`);
const ymd = (v) => (v instanceof Date ? v.toISOString().slice(0, 10) : String(v).slice(0, 10));

/** Pure: the trips a route should have in the next `windowDays` days (local dates), skipping departures already past. */
const planTrips = (route, { now = new Date(), windowDays = 14, utcOffsetMinutes = 60, feePercent }) => {
  const out = [];
  const today = localDate(now, utcOffsetMinutes);
  const starts = ymd(route.startsOn);
  const ends = route.endsOn ? ymd(route.endsOn) : null;
  for (let i = 0; i < windowDays; i += 1) {
    const day = addDays(today, i);
    if (day < starts || (ends && day > ends)) continue;
    if (!(Number(route.daysOfWeek) & dayBitOf(day))) continue;
    const legs = [['OUTBOUND', route.outboundTime, route.seatPrice]];
    if (route.returnTime) legs.push(['RETURN', route.returnTime, route.returnSeatPrice ?? route.seatPrice]);
    for (const [direction, time, price] of legs) {
      const departAt = departUtc(day, time, utcOffsetMinutes);
      if (departAt <= now) continue;
      out.push({ routeId: route.id, hostId: route.hostId, direction, tripDate: dateOnly(day), departAt, seats: route.seats, seatPrice: price, currency: route.currency, feePercent });
    }
  }
  return out;
};

const ctxFor = async (route, { settings, now }) => {
  const { values } = await settings.getEffectiveSettings(route.countryCode || 'NG');
  const { feePercentFor } = require('./tagPricing');
  return { now, windowDays: Math.min(Number(values.tag_booking_window_days) || 14, 60), utcOffsetMinutes: Number(values.utc_offset_minutes ?? 60), feePercent: feePercentFor(route, values) };
};

const generateForRoute = async (prisma, route, { settings = require('../countrySettings.service'), now = new Date() } = {}) => {
  const trips = planTrips(route, await ctxFor(route, { settings, now }));
  if (!trips.length) return 0;
  const r = await prisma.tagTrip.createMany({ data: trips, skipDuplicates: true });
  return r.count;
};

/** Remove future trips nobody has booked (used before regenerating after an edit, and when a route is paused or closed). */
const pruneFutureTrips = (prisma, routeId, now = new Date()) =>
  prisma.tagTrip.deleteMany({ where: { routeId, departAt: { gt: now }, status: 'SCHEDULED', seatsTaken: 0, bookings: { none: {} } } });

const runAll = async (prisma, { settings = require('../countrySettings.service'), now = new Date() } = {}) => {
  const routes = await prisma.tagRoute.findMany({ where: { status: 'ACTIVE', host: { status: 'APPROVED' } }, take: 2000 });
  let created = 0;
  for (const route of routes) {
    try { created += await generateForRoute(prisma, route, { settings, now }); } catch { /* one bad route must not stop the rest */ }
  }
  return { routes: routes.length, created };
};

module.exports = { planTrips, generateForRoute, pruneFutureTrips, runAll, dayBitOf, addDays, localDate, DAY_BITS };
