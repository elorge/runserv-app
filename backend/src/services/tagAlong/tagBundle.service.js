'use strict';
// Round trips and weekly passes: several seats booked together, in one transaction, for less.
// The saving is taken from the Runserv service fee on those seats (never more than the fee), so the host always gets the full seat price.
// Cancelling one leg later follows the normal cancellation rules and does not claw the saving back (the saving is small and capped by the fee).
const crypto = require('crypto');
const { AppError } = require('../../middleware/errorHandler');
const pricing = require('./tagPricing');
const booking = require('./tagBooking.service');

const err = (msg, status, code, details) => Object.assign(new AppError(msg, status), { code, ...(details && { details }) });
const PREFIX = { ROUND_TRIP: 'RT', WEEKLY_PASS: 'WP' };
const day = (d) => new Date(d).toISOString().slice(0, 10);
const DAY_MS = 86400000;

const percentFor = (kind, values) => Number(kind === 'ROUND_TRIP' ? values.tag_round_trip_discount_percent : values.tag_weekly_pass_discount_percent) || 0;

/** Spread the saving over the legs (in proportion to each leg's service fee). Pure. */
const applySaving = (qs, percent, currency) => {
  const seat = qs.reduce((n, q) => n + q.seatPrice, 0);
  const fee = qs.reduce((n, q) => n + q.serviceFee, 0);
  const saving = fee > 0 ? Math.min(pricing.round((seat * percent) / 100, currency), fee) : 0;
  let left = saving;
  const out = qs.map((q, i) => {
    const part = i === qs.length - 1 ? left : Math.min(left, pricing.round((saving * q.serviceFee) / fee, currency));
    left = pricing.round(left - part, currency);
    const serviceFee = pricing.round(q.serviceFee - part, currency);
    return { ...q, serviceFee, total: pricing.round(q.seatPrice + serviceFee, currency), saving: part };
  });
  return { legs: out, saving, total: pricing.round(out.reduce((n, q) => n + q.total, 0), currency) };
};

const checkShape = (kind, trips, values) => {
  if (!PREFIX[kind]) throw err('Unknown bundle.', 400, 'TAG_BUNDLE_KIND');
  if (new Set(trips.map((t) => t.id)).size !== trips.length) throw err('Each trip can only be chosen once.', 400, 'TAG_BUNDLE_SHAPE');
  if (new Set(trips.map((t) => t.routeId)).size !== 1) throw err('A bundle must be on one route.', 400, 'TAG_BUNDLE_SHAPE');
  if (kind === 'ROUND_TRIP') {
    const dirs = trips.map((t) => t.direction).sort().join();
    if (trips.length !== 2 || dirs !== 'OUTBOUND,RETURN' || new Set(trips.map((t) => day(t.tripDate))).size !== 1) throw err('A round trip is the outward and return trip on the same day.', 400, 'TAG_BUNDLE_SHAPE');
  } else {
    const min = Number(values.tag_weekly_pass_min_trips || 3);
    if (trips.length < min || trips.length > 10) throw err(`A weekly pass needs ${min} to 10 trips.`, 400, 'TAG_BUNDLE_SHAPE');
    const ms = trips.map((t) => new Date(day(t.tripDate)).getTime());
    if (Math.max(...ms) - Math.min(...ms) > 6 * DAY_MS) throw err('A weekly pass covers seven days at most.', 400, 'TAG_BUNDLE_SHAPE');
  }
};

const bookBundle = async (prisma, user, { kind, tripIds, pickups = {} } = {}, { settings = require('../countrySettings.service'), walletOps = require('../walletOps'), notify, now = new Date() } = {}) => {
  if (!Array.isArray(tripIds) || tripIds.length < 2 || tripIds.length > 10) throw err('Choose the trips for this bundle.', 400, 'TAG_BUNDLE_SHAPE');
  const legs = [];
  for (const id of tripIds) legs.push(await booking.prepareLeg(prisma, user, id, { pickupPointId: pickups[id] }, { settings, now }));
  const values = legs[0].values;
  if (values.tag_bundles_enabled === false) throw err('Round trips and weekly passes are not available right now.', 409, 'TAG_BUNDLE_OFF');
  checkShape(kind, legs.map((l) => l.trip), values);
  legs.sort((a, b) => new Date(a.trip.departAt) - new Date(b.trip.departAt));
  const currency = legs[0].trip.currency;
  const priced = applySaving(legs.map((l) => l.q), percentFor(kind, values), currency);
  legs.forEach((l, i) => { l.q = priced.legs[i]; });
  const bundleId = `${PREFIX[kind]}-${crypto.randomUUID()}`;
  let outs;
  try {
    outs = await prisma.$transaction(async (tx) => {
      const r = [];
      for (const leg of legs) r.push(await booking.commitLeg(tx, leg, { walletOps, bundleId, neededTotal: priced.total }));
      return r;
    });
  } catch (e) {
    if (e?.code === 'P2002') throw err('You already have a seat on one of these trips.', 409, 'TAG_ALREADY_BOOKED');
    throw e;
  }
  outs.forEach((o, i) => booking.afterBooked(notify, legs[i], o.booking, o.code));
  const rows = await prisma.tagBooking.findMany({ where: { id: { in: outs.map((o) => o.booking.id) } }, include: { pickupPoint: true, trip: { include: booking.TRIP_INCLUDE } } });
  rows.sort((a, b) => new Date(a.trip.departAt) - new Date(b.trip.departAt));
  return { bundleId, kind, saving: priced.saving, total: priced.total, currency, bookings: rows.map((b) => booking.bookingView(b, { withCode: true })) };
};

/** What the rider could save around one trip: its matching return/outward trip, and a week of trips on the same route. */
const options = async (prisma, user, tripId, { both = false, settings = require('../countrySettings.service'), now = new Date() } = {}) => {
  const trip = await prisma.tagTrip.findUnique({ where: { id: tripId }, include: { route: true, host: true } });
  if (!trip || trip.route.countryCode !== (user.countryCode || 'NG')) throw err('Trip not found.', 404, 'TAG_NOT_FOUND');
  const { values } = await settings.getEffectiveSettings(trip.route.countryCode);
  if (values.tag_bundles_enabled === false || trip.host.userId === user.id) return { roundTrip: null, weekly: null };
  const cutoffMs = Number(values.tag_booking_cutoff_minutes || 0) * 60000;
  const commission = Number(values.tag_host_commission_percent || 0);
  const quote = (t) => pricing.quoteSeat({ seatPrice: t.seatPrice, feePercent: t.feePercent, commissionPercent: commission, currency: t.currency });
  const open = (t) => ['SCHEDULED'].includes(t.status) && t.seatsTaken < t.seats && new Date(t.departAt).getTime() - now.getTime() >= cutoffMs;
  const mine = new Set((await prisma.tagBooking.findMany({ where: { commuterId: user.id, status: { in: ['HELD', 'BOARDED'] }, trip: { routeId: trip.routeId } }, select: { tripId: true } })).map((b) => b.tripId));
  const brief = (t, q) => ({ id: t.id, direction: t.direction, departAt: t.departAt, seatsLeft: Math.max(0, t.seats - t.seatsTaken), seatPrice: q.seatPrice, total: q.total });
  const view = (list, pct) => {
    const qs = list.map(quote); const single = pricing.round(qs.reduce((n, q) => n + q.total, 0), trip.currency);
    const priced = applySaving(qs, pct, trip.currency);
    return { trips: list.map((t, i) => brief(t, qs[i])), single, total: priced.total, saving: priced.saving, currency: trip.currency };
  };

  let roundTrip = null;
  const mate = await prisma.tagTrip.findFirst({ where: { routeId: trip.routeId, tripDate: trip.tripDate, direction: trip.direction === 'OUTBOUND' ? 'RETURN' : 'OUTBOUND' } });
  if (mate && open(trip) && open(mate) && !mine.has(trip.id) && !mine.has(mate.id)) {
    const pair = [trip, mate].sort((a, b) => new Date(a.departAt) - new Date(b.departAt));
    const v = view(pair, percentFor('ROUND_TRIP', values));
    if (v.saving > 0) roundTrip = v;
  }

  let weekly = null;
  const from = new Date(day(trip.tripDate)); const to = new Date(from.getTime() + 6 * DAY_MS);
  const week = await prisma.tagTrip.findMany({ where: { routeId: trip.routeId, tripDate: { gte: from, lte: to }, status: 'SCHEDULED', ...(both ? {} : { direction: trip.direction }) }, orderBy: { departAt: 'asc' }, take: 14 });
  const usable = week.filter((t) => open(t) && !mine.has(t.id)).slice(0, 10);
  const min = Number(values.tag_weekly_pass_min_trips || 3);
  if (usable.length >= min) { const v = view(usable, percentFor('WEEKLY_PASS', values)); if (v.saving > 0) weekly = { ...v, minTrips: min, both }; }
  return { roundTrip, weekly };
};

module.exports = { bookBundle, options, applySaving, checkShape, percentFor, PREFIX };
