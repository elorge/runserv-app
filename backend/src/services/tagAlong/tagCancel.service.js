'use strict';
// Tag Along slice 5: cancellations, refunds and waitlist offers. All money moves out of the trip's escrow account (TAG_ESCROW:<tripId>)
// with balanced ledger entries, and every booking is claimed with a conditional update first, so nothing can be refunded twice.
//   * Rider cancels: free until tag_free_cancel_minutes before departure, after that a late charge (host gets a share).
//   * Host cancels (or staff cancel a trip): every rider is refunded in full. A host cancelling a trip that had riders gets a strike;
//     reaching tag_host_cancel_strike_limit strikes in 30 days suspends the host.
//   * A seat that opens is offered to the waitlist, first come first served.
//   * Staff can cancel a held booking with a full refund, or pay a goodwill refund out of Runserv's Tag Along revenue.
const { AppError } = require('../../middleware/errorHandler');
const { chargeSplit, applyChargeSplit, refundFromEscrow, round2, REVENUE_ACCOUNT } = require('./tagPayout.service');

const err = (msg, status, code, details) => Object.assign(new AppError(msg, status), { code, ...(details && { details }) });
const num = (v) => Number(v || 0);
const OPEN = ['SCHEDULED', 'FULL'];
const money = (c, n) => `${c} ${Number(n).toLocaleString()}`;
const settingsOf = async (settings, trip) => (await settings.getEffectiveSettings(trip.route.countryCode)).values;
const ev = (prisma, tripId, type, actorId, payload, bookingId) => prisma.tagTripEvent.create({ data: { tripId, bookingId: bookingId || null, type, actorId: actorId || null, payload: payload || undefined } });

/** What cancelling would cost right now. free = no charge. */
const quoteCancel = (booking, trip, values, now = new Date()) => {
  const minutes = Math.floor((new Date(trip.departAt).getTime() - now.getTime()) / 60000);
  const free = minutes >= num(values.tag_free_cancel_minutes ?? 30);
  const split = free ? { fee: 0, hostShare: 0, runserv: 0, refund: num(booking.total) } : chargeSplit(booking, values.tag_late_cancel_fee_percent, values.tag_late_cancel_host_share_percent);
  return { free, minutesToDeparture: minutes, freeUntilMinutes: num(values.tag_free_cancel_minutes ?? 30), ...split, currency: booking.currency };
};

/** A seat opened: tell the next people on the waitlist (as many as there are free seats not already offered). Returns how many were told. */
const offerSeats = async (prisma, tripId, { notify, settings = require('../countrySettings.service'), now = new Date() } = {}) => {
  const trip = await prisma.tagTrip.findUnique({ where: { id: tripId }, include: { route: true } });
  if (!trip || trip.status !== 'SCHEDULED' || new Date(trip.departAt) <= now) return 0;
  const free = trip.seats - trip.seatsTaken; if (free <= 0) return 0;
  const minutes = Number((await settingsOf(settings, trip)).tag_waitlist_offer_minutes ?? 15);
  const active = await prisma.tagWaitlist.count({ where: { tripId, notifiedAt: { gte: new Date(now.getTime() - minutes * 60000) } } });
  const need = free - active; if (need <= 0) return 0;
  const rows = await prisma.tagWaitlist.findMany({ where: { tripId, notifiedAt: null }, orderBy: { createdAt: 'asc' }, take: need });
  let told = 0;
  for (const w of rows) {
    const won = await prisma.tagWaitlist.updateMany({ where: { id: w.id, notifiedAt: null }, data: { notifiedAt: now, expiresAt: new Date(now.getTime() + minutes * 60000) } });
    if (won.count !== 1) continue;
    told += 1;
    if (notify) notify({ userId: w.userId, title: 'A seat is free', message: `A seat opened on your Tag Along trip. Book it in the next ${minutes} minutes before someone else does.`, type: 'TAG_WAITLIST', data: { tripId } }).catch(() => {});
  }
  return told;
};

/** Seats that open in the background (a sweep): any open trip with a waitlist that has not been told yet. */
const waitlistSweep = async (prisma, deps = {}) => {
  const now = deps.now || new Date();
  const rows = await prisma.tagWaitlist.findMany({ where: { notifiedAt: null, trip: { status: 'SCHEDULED', departAt: { gt: now } } }, select: { tripId: true }, distinct: ['tripId'], take: 50 });
  let told = 0;
  for (const r of rows) told += await offerSeats(prisma, r.tripId, deps);
  return told;
};

/** Free a seat in the transaction (and re-open a FULL trip). */
const freeSeat = async (tx, tripId) => {
  await tx.tagTrip.updateMany({ where: { id: tripId, seatsTaken: { gt: 0 } }, data: { seatsTaken: { decrement: 1 } } });
  await tx.tagTrip.updateMany({ where: { id: tripId, status: 'FULL' }, data: { status: 'SCHEDULED' } });
};

const loadOwn = async (prisma, user, bookingId) => {
  const b = await prisma.tagBooking.findUnique({ where: { id: bookingId }, include: { trip: { include: { route: true, host: true } } } });
  if (!b || b.commuterId !== user.id) throw err('Booking not found.', 404, 'TAG_NOT_FOUND');
  return b;
};

/** What the rider would pay to cancel now (shown before they confirm). */
const cancelQuote = async (prisma, user, bookingId, { settings = require('../countrySettings.service'), now = new Date() } = {}) => {
  const b = await loadOwn(prisma, user, bookingId);
  if (b.status !== 'HELD' || !OPEN.includes(b.trip.status)) throw err('This booking cannot be cancelled.', 409, 'TAG_BAD_STATE');
  return quoteCancel(b, b.trip, await settingsOf(settings, b.trip), now);
};

/** The rider cancels. Free or late depending on the time left; refund (and any host share) goes out of escrow in one transaction. */
const cancelBooking = async (prisma, user, bookingId, { settings = require('../countrySettings.service'), walletOps = require('../walletOps'), notify, now = new Date() } = {}) => {
  const b = await loadOwn(prisma, user, bookingId);
  if (b.status !== 'HELD') throw err('This booking cannot be cancelled.', 409, 'TAG_BAD_STATE');
  if (!OPEN.includes(b.trip.status)) throw err('This trip has already started. If you cannot make it, your driver will mark you as a no-show.', 409, 'TAG_TRIP_STARTED');
  const q = quoteCancel(b, b.trip, await settingsOf(settings, b.trip), now);
  const result = await prisma.$transaction(async (tx) => {
    const claim = await tx.tagBooking.updateMany({ where: { id: b.id, status: 'HELD' }, data: { status: q.free ? 'CANCELLED_FREE' : 'CANCELLED_LATE', cancelledAt: now, cancelFee: q.fee, ...(q.free ? {} : { hostPayout: q.hostShare }) } });
    if (claim.count !== 1) throw err('This booking cannot be cancelled.', 409, 'TAG_BAD_STATE');
    await freeSeat(tx, b.tripId);
    if (q.free) await refundFromEscrow(tx, { booking: b, tripId: b.tripId, amount: b.total, walletOps, memo: `Tag Along refund (cancelled) ${b.reference}`, refSuffix: 'CXL', idempotencyKey: `tag-cancel-refund:${b.id}` });
    else await applyChargeSplit(tx, { booking: b, tripId: b.tripId, hostUserId: await require('./tagPayout.service').payoutUserFor(tx, b.trip.host.userId), walletOps, split: q, kind: 'lc', label: 'late cancellation' });
    await tx.tagTripEvent.create({ data: { tripId: b.tripId, bookingId: b.id, type: q.free ? 'CANCELLED_FREE' : 'CANCELLED_LATE', actorId: user.id, payload: { fee: q.fee, refund: q.refund } } });
    return q;
  });
  if (notify) {
    notify({ userId: b.commuterId, title: 'Booking cancelled', message: result.free ? `${money(b.currency, result.refund)} was refunded to your ${b.companyId ? 'company ' : ''}wallet.` : `A late-cancellation charge of ${money(b.currency, result.fee)} applied. ${money(b.currency, result.refund)} was refunded to your ${b.companyId ? 'company ' : ''}wallet.`, type: 'TAG_REFUND', data: { tripId: b.tripId, bookingId: b.id } }).catch(() => {});
    notify({ userId: b.trip.host.userId, title: 'A rider cancelled', message: result.free || !result.hostShare ? 'One of your riders cancelled. The seat is open again.' : `A rider cancelled late. ${money(b.currency, result.hostShare)} was added to your wallet.`, type: 'TAG_BOOKING', data: { tripId: b.tripId } }).catch(() => {});
  }
  await offerSeats(prisma, b.tripId, { settings, notify, now }).catch(() => {});
  return { bookingId: b.id, status: q.free ? 'CANCELLED_FREE' : 'CANCELLED_LATE', free: q.free, fee: q.fee, refund: q.refund };
};

/** Refund one held booking in full and free its seat. `status` = what the booking becomes (REFUNDED). Safe to repeat: the claim fails the second time. */
const refundHeldBooking = async (prisma, b, { walletOps, actorId, reason, type, now, freeTheSeat = false }) => prisma.$transaction(async (tx) => {
  const claim = await tx.tagBooking.updateMany({ where: { id: b.id, status: 'HELD' }, data: { status: 'REFUNDED', cancelledAt: now, cancelFee: 0 } });
  if (claim.count !== 1) return false;
  if (freeTheSeat) await freeSeat(tx, b.tripId);
  await refundFromEscrow(tx, { booking: b, tripId: b.tripId, amount: b.total, walletOps, memo: `Tag Along refund (${reason}) ${b.reference}`, refSuffix: 'TRP', idempotencyKey: `tag-trip-refund:${b.id}` });
  await tx.tagTripEvent.create({ data: { tripId: b.tripId, bookingId: b.id, type, actorId: actorId || null, payload: { amount: num(b.total), reason } } });
  return true;
});

/** Refund every held rider of a cancelled trip. Used right after cancelling and again by the sweep if anything was missed. */
const refundTripBookings = async (prisma, tripId, { walletOps = require('../walletOps'), notify, actorId, reason = 'trip cancelled', now = new Date() } = {}) => {
  const rows = await prisma.tagBooking.findMany({ where: { tripId, status: 'HELD' } });
  let refunded = 0; let amount = 0;
  for (const b of rows) {
    const done = await refundHeldBooking(prisma, b, { walletOps, actorId, reason, type: 'TRIP_REFUND', now });
    if (!done) continue;
    refunded += 1; amount += num(b.total);
    if (notify) notify({ userId: b.commuterId, title: 'Trip cancelled', message: `Your Tag Along trip was cancelled. ${money(b.currency, b.total)} was refunded to your ${b.companyId ? 'company ' : ''}wallet.`, type: 'TAG_REFUND', data: { tripId, bookingId: b.id } }).catch(() => {});
  }
  return { refunded, amount };
};

/** Trips cancelled earlier whose riders are still held (a crash between the two steps): finish refunding them. */
const refundSweep = async (prisma, deps = {}) => {
  const trips = await prisma.tagTrip.findMany({ where: { status: 'CANCELLED', bookings: { some: { status: 'HELD' } } }, select: { id: true }, take: 20 });
  let n = 0;
  for (const t of trips) n += (await refundTripBookings(prisma, t.id, deps)).refunded;
  return n;
};

const cancelTripCore = async (prisma, trip, { actorId, reason, strike, walletOps, settings, notify, now, hostCancel }) => {
  const heldBefore = await prisma.tagBooking.count({ where: { tripId: trip.id, status: 'HELD' } });
  const won = await prisma.tagTrip.updateMany({ where: { id: trip.id, status: { in: OPEN } }, data: { status: 'CANCELLED', cancelledAt: now, cancelReason: reason } });
  if (won.count !== 1) throw err('This trip cannot be cancelled.', 409, 'TAG_BAD_STATE');
  await ev(prisma, trip.id, 'TRIP_CANCELLED', actorId, { reason, riders: heldBefore, by: hostCancel ? 'host' : 'staff' });
  const r = await refundTripBookings(prisma, trip.id, { walletOps, notify, actorId, reason: 'trip cancelled', now });
  const waiters = await prisma.tagWaitlist.findMany({ where: { tripId: trip.id } });
  if (notify) for (const w of waiters) notify({ userId: w.userId, title: 'Trip cancelled', message: 'A trip you were waiting for was cancelled.', type: 'TAG_WAITLIST', data: { tripId: trip.id } }).catch(() => {});
  await prisma.tagWaitlist.deleteMany({ where: { tripId: trip.id } });
  let suspended = false; let strikes = trip.host.strikes || 0;
  if (strike && heldBefore > 0) {
    await prisma.tagHost.update({ where: { id: trip.hostId }, data: { strikes: { increment: 1 } } });
    strikes += 1;
    await ev(prisma, trip.id, 'HOST_CANCEL_STRIKE', actorId, { riders: heldBefore });
    const limit = Number((await settingsOf(settings, trip)).tag_host_cancel_strike_limit ?? 3);
    const recent = await prisma.tagTripEvent.count({ where: { type: 'HOST_CANCEL_STRIKE', at: { gte: new Date(now.getTime() - 30 * 86400000) }, trip: { hostId: trip.hostId } } });
    if (recent >= limit) {
      const s = await prisma.tagHost.updateMany({ where: { id: trip.hostId, status: 'APPROVED' }, data: { status: 'SUSPENDED' } });
      suspended = s.count === 1;
      if (suspended) {
        await cancelHostFutureTrips(prisma, trip.hostId, { reason: 'The host account was suspended', notify, now, walletOps, settings }).catch(() => {});
        if (notify) notify({ userId: trip.host.userId, title: 'Host account suspended', message: `You cancelled ${recent} trips with riders in 30 days. Please contact Runserv support.`, type: 'TAG_HOST', data: {} }).catch(() => {});
        try { Promise.resolve(require('../opsAlert.service').raiseAndDeliver({ kind: 'TAG_HOST_SUSPENDED', dedupeKey: `tag-host-susp:${trip.hostId}`, severity: 'WARNING', title: 'Tag Along host auto-suspended', message: `Host ${trip.hostId} cancelled ${recent} trips with riders in 30 days.`, data: { hostId: trip.hostId } })).catch(() => {}); } catch (_) { /* alerting is best effort */ }
      }
    }
  }
  return { id: trip.id, status: 'CANCELLED', refunded: r.refunded, amount: r.amount, strike: !!(strike && heldBefore > 0), strikes, suspended };
};

/** The host cancels a trip that has not started. Riders are refunded in full. */
const hostCancelTrip = async (prisma, user, tripId, { reason } = {}, deps = {}) => {
  const { settings = require('../countrySettings.service'), walletOps = require('../walletOps'), notify, now = new Date() } = deps;
  const trip = await prisma.tagTrip.findUnique({ where: { id: tripId }, include: { route: true, host: true } });
  if (!trip || trip.host.userId !== user.id) throw err('Trip not found.', 404, 'TAG_NOT_FOUND');
  if (!OPEN.includes(trip.status)) throw err('This trip cannot be cancelled. A trip that has started must be finished.', 409, 'TAG_BAD_STATE');
  return cancelTripCore(prisma, trip, { actorId: user.id, reason: String(reason || 'Cancelled by host').slice(0, 200), strike: true, walletOps, settings, notify, now, hostCancel: true });
};

/** Staff cancel a trip (no strike unless asked). */
const adminCancelTrip = async (prisma, admin, tripId, { reason, strike = false } = {}, deps = {}) => {
  const { settings = require('../countrySettings.service'), walletOps = require('../walletOps'), notify, now = new Date() } = deps;
  if (String(reason || '').trim().length < 5) throw err('Give a reason (at least 5 characters).', 400, 'TAG_REASON_REQUIRED');
  const trip = await prisma.tagTrip.findUnique({ where: { id: tripId }, include: { route: true, host: true } });
  if (!trip) throw err('Trip not found.', 404, 'TAG_NOT_FOUND');
  if (!OPEN.includes(trip.status)) throw err('This trip cannot be cancelled.', 409, 'TAG_BAD_STATE');
  return cancelTripCore(prisma, trip, { actorId: admin.id, reason: String(reason).trim().slice(0, 200), strike: !!strike, walletOps, settings, notify, now, hostCancel: false });
};

/** The system cancels a trip nobody started (the host never showed up). Riders are refunded; the host gets a strike if there were riders. */
const systemCancelTrip = async (prisma, tripId, { reason, strike = true, settings = require('../countrySettings.service'), walletOps = require('../walletOps'), notify, now = new Date() } = {}) => {
  const trip = await prisma.tagTrip.findUnique({ where: { id: tripId }, include: { route: true, host: true } });
  if (!trip || !OPEN.includes(trip.status)) return null;
  return cancelTripCore(prisma, trip, { actorId: null, reason: String(reason || 'Cancelled by Runserv').slice(0, 200), strike, walletOps, settings, notify, now, hostCancel: true });
};

/** Cancel every future trip of a route that already has riders (route closed, or paused by staff who chose to). */
const cancelRouteTrips = async (prisma, routeId, { reason, strike = false, notify, now = new Date(), ...deps } = {}) => {
  const trips = await prisma.tagTrip.findMany({ where: { routeId, status: { in: OPEN }, departAt: { gt: now }, bookings: { some: { status: 'HELD' } } }, select: { id: true }, take: 200 });
  let n = 0;
  for (const t of trips) { try { if (await systemCancelTrip(prisma, t.id, { reason, strike, notify, now, ...deps })) n += 1; } catch (_) { /* the sweep and the unstarted-trip job pick up what is left */ } }
  return n;
};

/** A host was suspended or paused: their booked trips cannot go ahead. Riders are refunded; no extra strike. */
const cancelHostFutureTrips = async (prisma, hostId, { reason = 'The host account was suspended', notify, now = new Date(), ...deps } = {}) => {
  const trips = await prisma.tagTrip.findMany({ where: { hostId, status: { in: OPEN }, bookings: { some: { status: 'HELD' } } }, select: { id: true }, take: 200 });
  let n = 0;
  for (const t of trips) { try { if (await systemCancelTrip(prisma, t.id, { reason, strike: false, notify, now, ...deps })) n += 1; } catch (_) { /* swept later */ } }
  return n;
};

/**
 * Staff refund of one booking.
 *   * Still held (not boarded): cancel it with a full refund out of escrow, free the seat, offer it to the waitlist.
 *   * Already settled (completed, no-show, late cancel): a goodwill payment out of Runserv's Tag Along revenue, once per booking,
 *     at most the charge the rider paid (the late/no-show fee, or for a completed ride the whole price).
 */
const adminRefundBooking = async (prisma, admin, bookingId, { amount, reason } = {}, deps = {}) => {
  const { walletOps = require('../walletOps'), notify, settings = require('../countrySettings.service'), now = new Date() } = deps;
  if (String(reason || '').trim().length < 5) throw err('Give a reason (at least 5 characters).', 400, 'TAG_REASON_REQUIRED');
  const b = await prisma.tagBooking.findUnique({ where: { id: bookingId }, include: { trip: { include: { route: true, host: true } } } });
  if (!b) throw err('Booking not found.', 404, 'TAG_NOT_FOUND');
  const why = String(reason).trim().slice(0, 200);
  if (b.status === 'HELD') {
    const done = await refundHeldBooking(prisma, b, { walletOps, actorId: admin.id, reason: why, type: 'ADMIN_REFUND', now, freeTheSeat: OPEN.includes(b.trip.status) });
    if (!done) throw err('This booking was just changed. Refresh and try again.', 409, 'TAG_BAD_STATE');
    if (notify) notify({ userId: b.commuterId, title: 'Booking refunded', message: `${money(b.currency, b.total)} was refunded to your wallet.`, type: 'TAG_REFUND', data: { tripId: b.tripId, bookingId: b.id } }).catch(() => {});
    await offerSeats(prisma, b.tripId, { settings, notify, now }).catch(() => {});
    return { bookingId: b.id, mode: 'cancelled', refunded: num(b.total) };
  }
  if (!['COMPLETED', 'NO_SHOW', 'CANCELLED_LATE'].includes(b.status)) throw err('This booking cannot be refunded here.', 409, 'TAG_BAD_STATE');
  if (b.hostPayout === null || b.hostPayout === undefined) throw err('This booking has not been settled yet. Wait for the payout, then refund.', 409, 'TAG_NOT_SETTLED');
  const cap = b.status === 'COMPLETED' ? num(b.total) : num(b.cancelFee);
  const amt = round2(amount);
  if (!(amt > 0) || amt > cap) throw err(`Enter an amount up to ${money(b.currency, cap)}.`, 400, 'TAG_BAD_AMOUNT', { max: cap });
  const already = await prisma.tagTripEvent.findFirst({ where: { bookingId: b.id, type: 'ADMIN_GOODWILL' }, select: { id: true } });
  if (already) throw err('This booking has already had a goodwill refund.', 409, 'TAG_ALREADY_REFUNDED');
  await prisma.$transaction(async (tx) => {
    await refundFromEscrow(tx, { booking: b, tripId: b.tripId, amount: amt, walletOps, memo: `Tag Along goodwill refund ${b.reference}`, refSuffix: 'GWL', idempotencyKey: `tag-admin-refund:${b.id}`, counter: REVENUE_ACCOUNT });
    await tx.tagTripEvent.create({ data: { tripId: b.tripId, bookingId: b.id, type: 'ADMIN_GOODWILL', actorId: admin.id, payload: { amount: amt, reason: why } } });
  });
  if (notify) notify({ userId: b.commuterId, title: 'Refund from Runserv', message: `${money(b.currency, amt)} was added to your wallet.`, type: 'TAG_REFUND', data: { tripId: b.tripId, bookingId: b.id } }).catch(() => {});
  return { bookingId: b.id, mode: 'goodwill', refunded: amt };
};

module.exports = { cancelRouteTrips, cancelHostFutureTrips, refundHeldBooking, systemCancelTrip, quoteCancel, cancelQuote, cancelBooking, hostCancelTrip, adminCancelTrip, adminRefundBooking, refundTripBookings, refundSweep, offerSeats, waitlistSweep };
