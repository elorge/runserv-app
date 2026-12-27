'use strict';
// Tag Along, the day of the trip: the host starts the trip, shares their location, marks arrival, checks each rider's boarding
// code, marks no-shows, completes. Riders can follow the car. Alerts come from tagEta.js. Paying the host is tagPayout.service.js.
const crypto = require('crypto');
const { AppError } = require('../../middleware/errorHandler');
const { evaluateAlerts, etaToPoint, pickupOf, stopsBefore, factorFor, learnedFactor } = require('./tagEta');
const { haversineKm } = require('./tagRoute.service');
const { codeHash } = require('./tagBooking.service');

const err = (msg, status, code, details) => Object.assign(new AppError(msg, status), { code, ...(details && { details }) });
const RUNNING = ['EN_ROUTE', 'IN_PROGRESS'];
const MAX_CODE_TRIES = 5;
const LOCATION_MIN_GAP_MS = 3000;      // pings closer together than this are ignored
const HISTORY_GAP_MS = 15000;          // one stored point per 15 s keeps the table small
const EVAL_GAP_MS = 10000;             // alerts are re-worked-out at most every 10 s per trip
const STALE_LOCATION_MS = 10 * 60000;  // a location older than this is not shown to riders
const START_LATE_MS = 3 * 3600000;     // a trip can still be started up to 3 h after its time

const lastHistory = new Map(); const lastEval = new Map(); const trackCache = new Map();
const _resetMemory = () => { lastHistory.clear(); lastEval.clear(); trackCache.clear(); };

const FRESH_FIX_MS = 3 * 60000;        // arriving / no-show need a host location this recent

/** The host must really be at the pickup (within tag_arrive_radius_m) to tap "arrived" or "no-show". 0 = check off. */
const assertAtPickup = (trip, point, values, now) => {
  const radius = Number(values.tag_arrive_radius_m ?? 400);
  if (!(radius > 0) || !point) return;
  if (!trip.lastLocationAt || trip.lastLat == null || now.getTime() - new Date(trip.lastLocationAt).getTime() > FRESH_FIX_MS) throw err('We cannot see where you are. Keep the app open with location on, then try again.', 409, 'TAG_LOCATION_STALE');
  const m = haversineKm({ lat: trip.lastLat, lng: trip.lastLng }, { lat: point.lat, lng: point.lng }) * 1000;
  const slack = Math.min(Number(trip.lastAccuracyM) || 0, 150);
  if (m > radius + slack) throw err(`You are about ${Math.round(m / 10) * 10} m from the pickup point. Go to the pickup point first.`, 409, 'TAG_NOT_AT_PICKUP', { distanceM: Math.round(m), radiusM: radius });
};

/** Teach the route from a real arrival: compare how long the road ETA said with how long it really took. */
const learnFromArrival = async (prisma, trip, waiting, now) => {
  try {
    const w = waiting.find((x) => x.etaPredMin >= 8 && x.etaPredAt);
    if (!w) return;
    const route = trip.route; const current = factorFor(route, {});
    const actual = (now.getTime() - new Date(w.etaPredAt).getTime()) / 60000;
    const next = learnedFactor({ current, predictedMin: w.etaPredMin, actualMin: actual });
    if (next == null) return;
    await prisma.tagRoute.update({ where: { id: route.id }, data: { etaFactor: next, etaSamples: { increment: 1 } } });
    await ev(prisma, trip.id, 'ETA_SAMPLE', null, { predictedMin: w.etaPredMin, actualMin: Math.round(actual * 10) / 10, from: current, to: next }, w.id);
  } catch (_) { /* learning must never block an arrival */ }
};

const BOOKING_INCLUDE = { pickupPoint: true, stop: true, commuter: { select: { id: true, firstName: true, lastName: true } } };
const TRIP_INCLUDE = { route: { include: { pickupPoints: true, vehicle: true } }, host: true };

const loadHostTrip = async (prisma, user, tripId) => {
  const trip = await prisma.tagTrip.findUnique({ where: { id: tripId }, include: TRIP_INCLUDE });
  if (!trip || trip.host.userId !== user.id) throw err('Trip not found.', 404, 'TAG_NOT_FOUND');
  if (trip.host.status !== 'APPROVED') throw err('Your host account is not active.', 403, 'TAG_HOST_SUSPENDED');
  return trip;
};
const settingsFor = async (settings, trip) => (await settings.getEffectiveSettings(trip.route.countryCode)).values;
const ev = (prisma, tripId, type, actorId, payload, bookingId) => prisma.tagTripEvent.create({ data: { tripId, bookingId: bookingId || null, type, actorId: actorId || null, payload: payload || undefined } });
const shortName = (u) => `${u.firstName} ${(u.lastName || '').slice(0, 1).toUpperCase()}.`;

/** The host's trips for today and the next two days, with who is riding. No rider phone numbers. */
const hostTrips = async (prisma, user, { now = new Date() } = {}) => {
  const host = await prisma.tagHost.findUnique({ where: { userId: user.id } });
  if (!host) return [];
  const trips = await prisma.tagTrip.findMany({
    where: { hostId: host.id, OR: [{ status: { in: ['SCHEDULED', 'FULL', ...RUNNING] }, departAt: { gt: new Date(now.getTime() - 6 * 3600000), lt: new Date(now.getTime() + 48 * 3600000) } }, { status: 'COMPLETED', completedAt: { gt: new Date(now.getTime() - 12 * 3600000) } }] },
    orderBy: { departAt: 'asc' }, take: 40, include: { route: { include: { pickupPoints: true } }, bookings: { include: BOOKING_INCLUDE } },
  });
  return trips.map((t) => {
    const r = t.route; const ret = t.direction === 'RETURN';
    return {
      id: t.id, direction: t.direction, departAt: t.departAt, status: t.status, seats: t.seats, seatsTaken: t.seatsTaken, currency: t.currency,
      from: ret ? r.destLabel : r.originLabel, to: ret ? r.originLabel : r.destLabel, payoutDueAt: t.payoutDueAt, payoutDoneAt: t.payoutDoneAt,
      riders: t.bookings.filter((b) => ['HELD', 'BOARDED', 'COMPLETED', 'NO_SHOW'].includes(b.status)).map((b) => ({
        bookingId: b.id, name: shortName(b.commuter), status: b.status, rated: b.ratingByHost ?? null, arrivedAt: b.arrivedAt, boardedAt: b.boardedAt,
        dropOff: b.stop ? b.stop.label : (ret ? r.originLabel : r.destLabel),
        pickup: b.pickupPoint ? { id: b.pickupPoint.id, label: b.pickupPoint.label } : { id: null, label: ret ? r.destLabel : r.originLabel },
      })),
    };
  });
};

const startTrip = async (prisma, user, tripId, { settings = require('../countrySettings.service'), notify, now = new Date() } = {}) => {
  const trip = await loadHostTrip(prisma, user, tripId);
  if (!['SCHEDULED', 'FULL'].includes(trip.status)) throw err('This trip cannot be started.', 409, 'TAG_BAD_STATE');
  const values = await settingsFor(settings, trip);
  await require('./tagTerms.service').requireAccepted(prisma, user.id, 'HOST', values);
  const early = Number(values.tag_start_early_minutes ?? 60) * 60000; const t0 = new Date(trip.departAt).getTime();
  if (now.getTime() < t0 - early) throw err(`You can start this trip ${values.tag_start_early_minutes ?? 60} minutes before it leaves.`, 409, 'TAG_START_WINDOW');
  if (now.getTime() > t0 + START_LATE_MS) throw err('This trip is too far past its time to start.', 409, 'TAG_START_WINDOW');
  if (await prisma.tagTrip.findFirst({ where: { hostId: trip.hostId, status: { in: RUNNING }, id: { not: tripId } }, select: { id: true } })) throw err('Finish your current trip first.', 409, 'TAG_TRIP_ACTIVE');
  const won = await prisma.tagTrip.updateMany({ where: { id: tripId, status: { in: ['SCHEDULED', 'FULL'] } }, data: { status: 'EN_ROUTE', startedAt: now } });
  if (won.count !== 1) throw err('This trip cannot be started.', 409, 'TAG_BAD_STATE');
  await ev(prisma, tripId, 'TRIP_STARTED', user.id, { retentionDays: values.tag_location_retention_days });
  const riders = await prisma.tagBooking.findMany({ where: { tripId, status: 'HELD' }, select: { commuterId: true, id: true } });
  if (notify) for (const b of riders) notify({ userId: b.commuterId, title: 'Your driver has set off', message: 'You can follow the car in the app. We will tell you when it is close.', type: 'TAG_TRIP', data: { tripId, bookingId: b.id } }).catch(() => {});
  return { id: tripId, status: 'EN_ROUTE' };
};

/** A location ping from the host's phone. Stores it, and (at most every 10 s) works out and sends any arrival alerts that are due. */
const pushLocation = async (prisma, user, tripId, { lat, lng, accuracy }, { settings = require('../countrySettings.service'), routing = require('../maps/routing.service'), notify, now = new Date() } = {}) => {
  const la = Number(lat); const lo = Number(lng);
  if (!Number.isFinite(la) || !Number.isFinite(lo) || Math.abs(la) > 90 || Math.abs(lo) > 180) throw err('Bad location.', 400, 'TAG_BAD_LOCATION');
  const trip = await loadHostTrip(prisma, user, tripId);
  if (!RUNNING.includes(trip.status)) throw err('Location is only shared while the trip is running.', 409, 'TAG_BAD_STATE');
  if (trip.lastLocationAt && now.getTime() - new Date(trip.lastLocationAt).getTime() < LOCATION_MIN_GAP_MS) return { stored: false, alerts: [] };
  const acc = Number.isFinite(Number(accuracy)) ? Number(accuracy) : null;
  await prisma.tagTrip.update({ where: { id: tripId }, data: { lastLat: la, lastLng: lo, lastAccuracyM: acc, lastLocationAt: now } });
  if (now.getTime() - (lastHistory.get(tripId) || 0) >= HISTORY_GAP_MS) { lastHistory.set(tripId, now.getTime()); await prisma.tagTripLocation.create({ data: { tripId, lat: la, lng: lo, accuracyM: acc, at: now } }); }
  let alerts = [];
  if (now.getTime() - (lastEval.get(tripId) || 0) >= EVAL_GAP_MS) {
    lastEval.set(tripId, now.getTime());
    const bookings = await prisma.tagBooking.findMany({ where: { tripId, status: 'HELD' }, include: BOOKING_INCLUDE });
    if (bookings.length) alerts = await evaluateAlerts({ prisma, trip, bookings, pos: { lat: la, lng: lo }, values: await settingsFor(settings, trip), routing, notify, now });
  }
  return { stored: true, alerts };
};

/** Host taps "I have arrived" at a pickup: everyone waiting there is told, and the no-show clock starts. */
const arrive = async (prisma, user, tripId, { pickupPointId = null } = {}, { settings = require('../countrySettings.service'), notify, now = new Date() } = {}) => {
  const trip = await loadHostTrip(prisma, user, tripId);
  if (!RUNNING.includes(trip.status)) throw err('Start the trip first.', 409, 'TAG_BAD_STATE');
  const values = await settingsFor(settings, trip);
  const where = { tripId, status: 'HELD', arrivedAt: null, pickupPointId: pickupPointId || null };
  const waiting = await prisma.tagBooking.findMany({ where, select: { id: true, commuterId: true, etaPredMin: true, etaPredAt: true } });
  if (!waiting.length) throw err('Nobody is waiting at this pickup.', 409, 'TAG_NO_RIDERS');
  const spot = pickupPointId ? trip.route.pickupPoints.find((p) => p.id === pickupPointId) : (trip.direction === 'RETURN' ? { lat: trip.route.destLat, lng: trip.route.destLng } : { lat: trip.route.originLat, lng: trip.route.originLng });
  assertAtPickup(trip, spot, values, now);
  await prisma.tagBooking.updateMany({ where: { id: { in: waiting.map((w) => w.id) }, arrivedAt: null }, data: { arrivedAt: now } });
  const label = pickupPointId ? trip.route.pickupPoints.find((p) => p.id === pickupPointId)?.label : trip.route.destLabel;
  const grace = Number(values.tag_pickup_grace_minutes ?? 5);
  await ev(prisma, tripId, 'ARRIVED', user.id, { pickupPointId, riders: waiting.length });
  await learnFromArrival(prisma, trip, waiting, now);
  if (notify) for (const w of waiting) notify({ userId: w.commuterId, title: 'Your driver has arrived', message: `Your driver is at ${label || 'your pickup point'}. They will wait ${grace} minutes.`, type: 'TAG_ARRIVED', data: { tripId, bookingId: w.id } }).catch(() => {});
  return { arrived: waiting.length, graceMinutes: grace };
};

/** The host types the rider's 4-digit code. Five wrong tries lock that booking (the rider can still tell the host the code; staff can unlock). */
const board = async (prisma, user, bookingId, code, { notify, now = new Date() } = {}) => {
  const b = await prisma.tagBooking.findUnique({ where: { id: bookingId }, include: { trip: { include: TRIP_INCLUDE } } });
  if (!b || b.trip.host.userId !== user.id) throw err('Booking not found.', 404, 'TAG_NOT_FOUND');
  if (!RUNNING.includes(b.trip.status)) throw err('Start the trip first.', 409, 'TAG_BAD_STATE');
  if (b.status !== 'HELD') throw err('This rider is not waiting to board.', 409, 'TAG_BAD_STATE');
  if (b.boardingAttempts >= MAX_CODE_TRIES) throw err('Too many wrong codes. Contact Runserv support.', 423, 'TAG_CODE_LOCKED');
  const given = String(code || '').replace(/\D/g, '');
  const want = Buffer.from(b.boardingCodeHash || '', 'hex'); const got = Buffer.from(codeHash(given, b.id), 'hex');
  if (given.length !== 4 || want.length === 0 || want.length !== got.length || !crypto.timingSafeEqual(want, got)) {
    const n = await prisma.tagBooking.update({ where: { id: b.id }, data: { boardingAttempts: { increment: 1 } }, select: { boardingAttempts: true } });
    throw err('That code is not right.', 403, 'TAG_CODE_WRONG', { attemptsLeft: Math.max(0, MAX_CODE_TRIES - n.boardingAttempts) });
  }
  const won = await prisma.tagBooking.updateMany({ where: { id: b.id, status: 'HELD' }, data: { status: 'BOARDED', boardedAt: now } });
  if (won.count !== 1) throw err('This rider is not waiting to board.', 409, 'TAG_BAD_STATE');
  await prisma.tagTrip.updateMany({ where: { id: b.tripId, status: 'EN_ROUTE' }, data: { status: 'IN_PROGRESS' } });
  await ev(prisma, b.tripId, 'BOARDED', user.id, null, b.id);
  if (notify) notify({ userId: b.commuterId, title: 'You are on board', message: 'Have a safe trip.', type: 'TAG_TRIP', data: { tripId: b.tripId, bookingId: b.id } }).catch(() => {});
  return { bookingId: b.id, status: 'BOARDED' };
};

/** After the host has arrived and waited the grace time, a rider who did not come can be marked a no-show. The money is settled by tagPayout.service after the payout delay. */
const markNoShow = async (prisma, user, bookingId, { settings = require('../countrySettings.service'), notify, now = new Date() } = {}) => {
  const b = await prisma.tagBooking.findUnique({ where: { id: bookingId }, include: { pickupPoint: true, trip: { include: TRIP_INCLUDE } } });
  if (!b || b.trip.host.userId !== user.id) throw err('Booking not found.', 404, 'TAG_NOT_FOUND');
  if (!RUNNING.includes(b.trip.status) || b.status !== 'HELD') throw err('This rider cannot be marked as a no-show.', 409, 'TAG_BAD_STATE');
  const nsValues = await settingsFor(settings, b.trip);
  const grace = Number(nsValues.tag_pickup_grace_minutes ?? 5);
  if (!b.arrivedAt) throw err('Tap "I have arrived" first, then wait for the rider.', 409, 'TAG_NOT_ARRIVED');
  const left = Math.ceil((new Date(b.arrivedAt).getTime() + grace * 60000 - now.getTime()) / 60000);
  if (left > 0) throw err(`Please wait ${left} more minute(s) for the rider.`, 409, 'TAG_GRACE_NOT_OVER', { minutesLeft: left });
  assertAtPickup(b.trip, pickupOf(b, b.trip), nsValues, now);
  const won = await prisma.tagBooking.updateMany({ where: { id: b.id, status: 'HELD' }, data: { status: 'NO_SHOW' } });
  if (won.count !== 1) throw err('This rider cannot be marked as a no-show.', 409, 'TAG_BAD_STATE');
  await ev(prisma, b.tripId, 'NO_SHOW', user.id, null, b.id);
  if (notify) notify({ userId: b.commuterId, title: 'Missed your ride', message: 'Your driver waited and left. You will be charged the no-show fee and the rest is refunded to your wallet.', type: 'TAG_TRIP', data: { tripId: b.tripId, bookingId: b.id } }).catch(() => {});
  return { bookingId: b.id, status: 'NO_SHOW' };
};

/** End the trip. Every rider must be on board or marked a no-show. Riders who boarded become COMPLETED and the host is paid after the delay. */
const completeTrip = async (prisma, user, tripId, { settings = require('../countrySettings.service'), notify, now = new Date() } = {}) => {
  const trip = await loadHostTrip(prisma, user, tripId);
  if (!RUNNING.includes(trip.status)) throw err('This trip is not running.', 409, 'TAG_BAD_STATE');
  const waiting = await prisma.tagBooking.count({ where: { tripId, status: 'HELD' } });
  if (waiting > 0) throw err(`${waiting} rider(s) have not boarded. Check their code, or mark them as no-show after waiting.`, 409, 'TAG_UNRESOLVED_RIDERS', { waiting });
  const values = await settingsFor(settings, trip);
  const due = new Date(now.getTime() + Number(values.tag_payout_delay_minutes ?? 30) * 60000);
  const done = await prisma.$transaction(async (tx) => {
    const won = await tx.tagTrip.updateMany({ where: { id: tripId, status: { in: RUNNING } }, data: { status: 'COMPLETED', completedAt: now, payoutDueAt: due } });
    if (won.count !== 1) throw err('This trip is not running.', 409, 'TAG_BAD_STATE');
    const riders = await tx.tagBooking.findMany({ where: { tripId, status: 'BOARDED' }, select: { id: true, commuterId: true } });
    await tx.tagBooking.updateMany({ where: { tripId, status: 'BOARDED' }, data: { status: 'COMPLETED' } });
    if (riders.length) await tx.tagHost.update({ where: { id: trip.hostId }, data: { completedTrips: { increment: 1 } } });
    await tx.tagTripEvent.create({ data: { tripId, type: 'TRIP_COMPLETED', actorId: user.id, payload: { riders: riders.length } } });
    return riders;
  });
  lastHistory.delete(tripId); lastEval.delete(tripId);
  if (notify) for (const r of done) notify({ userId: r.commuterId, title: 'Trip complete', message: 'You have arrived. Thank you for riding with Runserv Tag Along.', type: 'TAG_TRIP', data: { tripId, bookingId: r.id } }).catch(() => {});
  return { id: tripId, status: 'COMPLETED', riders: done.length, payoutDueAt: due };
};

/** What a rider sees while the car is coming: where it is, how long, and whether it has arrived. */
const track = async (prisma, user, bookingId, { settings = require('../countrySettings.service'), routing = require('../maps/routing.service'), now = new Date() } = {}) => {
  const b = await prisma.tagBooking.findUnique({ where: { id: bookingId }, include: { pickupPoint: true, trip: { include: TRIP_INCLUDE } } });
  if (!b || b.commuterId !== user.id) throw err('Booking not found.', 404, 'TAG_NOT_FOUND');
  const trip = b.trip; const base = { tripId: trip.id, bookingStatus: b.status, tripStatus: trip.status, arrived: !!b.arrivedAt };
  if (!RUNNING.includes(trip.status) || !['HELD', 'BOARDED'].includes(b.status)) return { ...base, live: false };
  const fresh = trip.lastLocationAt && now.getTime() - new Date(trip.lastLocationAt).getTime() < STALE_LOCATION_MS;
  if (!fresh) return { ...base, live: true, location: null, message: 'Waiting for the driver\'s location.' };
  const location = { lat: trip.lastLat, lng: trip.lastLng, ageSeconds: Math.round((now.getTime() - new Date(trip.lastLocationAt).getTime()) / 1000) };
  if (b.status !== 'HELD' || b.arrivedAt) return { ...base, live: true, location };
  const hit = trackCache.get(b.id);
  if (hit && now.getTime() - hit.at < 15000) return { ...base, live: true, location, ...hit.eta };
  const values = await settingsFor(settings, trip); const pk = pickupOf(b, trip);
  const siblings = await prisma.tagBooking.findMany({ where: { tripId: trip.id, status: 'HELD' }, include: { pickupPoint: true } });
  const e = await etaToPoint({ from: { lat: trip.lastLat, lng: trip.lastLng }, to: pk, values, routing });
  const eta = { etaMinutes: e.minutes + stopsBefore(b, siblings, trip) * (Number(values.tag_stop_minutes) || 0), distanceKm: e.distanceKm, etaSource: e.source, pickupLabel: pk.label };
  trackCache.set(b.id, { at: now.getTime(), eta });
  return { ...base, live: true, location, ...eta };
};

module.exports = { hostTrips, startTrip, pushLocation, arrive, board, markNoShow, completeTrip, track, _resetMemory, RUNNING, MAX_CODE_TRIES };
