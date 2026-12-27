'use strict';
// Releases the held money of a completed Tag Along trip. For each COMPLETED booking, ONE transaction:
//   claim the booking (hostPayout still empty), credit the host's wallet, move the service fee (and any host commission) to Runserv,
//   all as balanced ledger entries out of TAG_ESCROW:<tripId>. A booking can only ever be paid once (the claim + idempotency keys).
// Optional safety cap: setting tag_max_host_weekly_payout (0 = off). Over the cap the trip is HELD for staff instead of paid.
const { AppError } = require('../../middleware/errorHandler');
const ledger = require('../ledger.service');
const { escrowAccount } = require('./tagBooking.service');

const REVENUE_ACCOUNT = 'PLATFORM:TAG_REVENUE';
const num = (v) => Number(v || 0);

const ensureHostWallet = async (tx, userId, currency) => {
  const w = await tx.wallet.findUnique({ where: { userId }, select: { id: true, currency: true } });
  if (w) return w;
  return tx.wallet.create({ data: { userId, balance: 0, currency }, select: { id: true, currency: true } });
};

const round2 = (n) => Math.round(Number(n) * 100) / 100;

/**
 * Who receives a host's money. A driver who works for an ACTIVE fleet is paid through the fleet, as with fleet rides: the credit
 * goes to the fleet owner's wallet and the fleet settles with its driver. Everyone else is paid directly.
 */
const payoutUserFor = async (db, hostUserId) => {
  try {
    const a = await db.fleetDriverAssignment?.findFirst({ where: { driverUserId: hostUserId, status: 'ACTIVE', fleetPartner: { status: 'ACTIVE' } }, select: { fleetPartner: { select: { ownerUserId: true } } } });
    return a?.fleetPartner?.ownerUserId || hostUserId;
  } catch (_) { return hostUserId; }
};

/**
 * Give money held for a booking back to the rider's wallet, out of that trip's escrow account (balanced ledger entries + a wallet
 * history line). Reused for no-shows now, and for cancellations in slice 5. Returns the amount refunded.
 */
const refundFromEscrow = async (tx, { booking, tripId, amount, walletOps, memo, refSuffix = 'REF', idempotencyKey, counter }) => {
  const amt = round2(amount);
  if (!(amt > 0)) return 0;
  if (booking.companyId) return require('./tagCompany.service').refund(tx, { booking, tripId, amount: amt, memo, refSuffix, idempotencyKey, counter });
  const w = await ensureHostWallet(tx, booking.commuterId, booking.currency);
  await walletOps.creditWallet(tx, { id: w.id }, amt, { refType: 'TAG_REFUND', refId: booking.id, memo: memo || `Tag Along refund ${booking.reference}`, actor: null, currency: booking.currency, counter: counter || escrowAccount(tripId), idempotencyKey: idempotencyKey || `tag-refund:${booking.id}:${refSuffix}` });
  await tx.walletTransaction.create({ data: { walletId: w.id, type: 'REFUND', amount: amt, description: memo || `Tag Along refund ${booking.reference}`, status: 'COMPLETED', reference: `TAG${refSuffix}-${booking.id}` } });
  return amt;
};

/** Split a charge on a booking: the fee (capped at the seat price), the host's share, Runserv's share and what goes back to the rider. */
const chargeSplit = (booking, feePercent, sharePercent) => {
  const seat = num(booking.seatPrice); const total = num(booking.total);
  const pct = (v, d) => Math.min(100, Math.max(0, num(v ?? d)));
  const fee = Math.min(seat, round2(seat * pct(feePercent, 100) / 100));
  const hostShare = Math.min(fee, round2(fee * pct(sharePercent, 70) / 100));
  return { fee, hostShare, runserv: round2(fee - hostShare), refund: round2(total - fee) };
};

/**
 * Move a charge out of the trip escrow (the caller has already claimed the booking, so this runs once): host share to the host's
 * wallet, Runserv share to the revenue account, everything else back to the rider. kind 'ns' = no-show, 'lc' = late cancel.
 */
const applyChargeSplit = async (tx, { booking, tripId, hostUserId, walletOps, split, kind, label }) => {
  const escrow = escrowAccount(tripId); const ref = kind.toUpperCase();
  if (split.hostShare > 0) {
    const w = await ensureHostWallet(tx, hostUserId, booking.currency);
    await walletOps.creditWallet(tx, { id: w.id }, split.hostShare, { refType: `TAG_${kind === 'ns' ? 'NOSHOW' : 'LATECANCEL'}`, refId: booking.id, memo: `Tag Along ${label} ${booking.reference}`, actor: null, currency: booking.currency, counter: escrow, idempotencyKey: `tag-${kind}-host:${booking.id}` });
    await tx.walletTransaction.create({ data: { walletId: w.id, type: 'CREDIT', amount: split.hostShare, description: `Tag Along ${label} fee ${booking.reference}`, status: 'COMPLETED', reference: `TAG${ref}-${booking.id}` } });
  }
  if (split.runserv > 0) await ledger.move(tx, { account: REVENUE_ACCOUNT, direction: 'CREDIT', amount: split.runserv, currency: booking.currency, refType: `TAG_${kind === 'ns' ? 'NOSHOW' : 'LATECANCEL'}_FEE`, refId: booking.id, memo: `Tag Along ${label} fee ${booking.reference}`, counter: escrow, idempotencyKey: `tag-${kind}-fee:${booking.id}` });
  await refundFromEscrow(tx, { booking, tripId, amount: split.refund, walletOps, memo: `Tag Along refund (${label}) ${booking.reference}`, refSuffix: `${ref}REF`, idempotencyKey: `tag-${kind}-refund:${booking.id}` });
};

/**
 * A rider who did not turn up. They pay tag_noshow_fee_percent of the seat price; the host gets tag_late_cancel_host_share_percent
 * of that fee, Runserv the rest, and everything else (the rest of the seat price and the whole service fee) goes back to the rider.
 * One transaction; the claim (hostPayout still empty) means it can only ever run once for a booking.
 */
const settleNoShow = async (tx, { booking, trip, hostUserId, walletOps, values }) => {
  const split = chargeSplit(booking, values.tag_noshow_fee_percent, values.tag_late_cancel_host_share_percent);
  const claimed = await tx.tagBooking.updateMany({ where: { id: booking.id, status: 'NO_SHOW', hostPayout: null }, data: { hostPayout: split.hostShare, cancelFee: split.fee } });
  if (claimed.count !== 1) return null;
  await applyChargeSplit(tx, { booking, tripId: trip.id, hostUserId, walletOps, split, kind: 'ns', label: 'no-show' });
  return split;
};

/** Pay one booking out of escrow. Returns the amount paid to the host, or null if it was already paid / not payable. */
const payBooking = async (tx, { booking, trip, hostUserId, walletOps }) => {
  const hostNet = Math.max(0, num(booking.seatPrice) - num(booking.hostCommission));
  const runserv = num(booking.serviceFee) + num(booking.hostCommission);
  const claimed = await tx.tagBooking.updateMany({ where: { id: booking.id, status: 'COMPLETED', hostPayout: null }, data: { hostPayout: hostNet } });
  if (claimed.count !== 1) return null;
  const escrow = escrowAccount(trip.id);
  if (hostNet > 0) {
    const w = await ensureHostWallet(tx, hostUserId, booking.currency);
    await walletOps.creditWallet(tx, { id: w.id }, hostNet, { refType: 'TAG_PAYOUT', refId: booking.id, memo: `Tag Along ${booking.reference}`, actor: null, currency: booking.currency, counter: escrow, idempotencyKey: `tag-pay-host:${booking.id}` });
    await tx.walletTransaction.create({ data: { walletId: w.id, type: 'CREDIT', amount: hostNet, description: `Tag Along ${booking.reference}`, status: 'COMPLETED', reference: `TAGPAY-${booking.id}` } });
  }
  if (runserv > 0) await ledger.move(tx, { account: REVENUE_ACCOUNT, direction: 'CREDIT', amount: runserv, currency: booking.currency, refType: 'TAG_FEE', refId: booking.id, memo: `Tag Along fee ${booking.reference}`, counter: escrow, idempotencyKey: `tag-pay-fee:${booking.id}` });
  return hostNet;
};

/** Pay a completed trip whose payout is due. Safe to call repeatedly. */
const releaseTrip = async (prisma, tripId, { walletOps = require('../walletOps'), notify, now = new Date(), settings = require('../countrySettings.service') } = {}) => {
  const trip = await prisma.tagTrip.findUnique({ where: { id: tripId }, include: { host: true, route: { select: { countryCode: true } } } });
  if (!trip || trip.status !== 'COMPLETED' || trip.payoutDoneAt) return { skipped: true };
  if (trip.payoutDueAt && new Date(trip.payoutDueAt) > now) return { skipped: true, notDue: true };
  const all = await prisma.tagBooking.findMany({ where: { tripId, status: { in: ['COMPLETED', 'NO_SHOW'] }, hostPayout: null } });
  const bookings = all.filter((b) => b.status === 'COMPLETED');
  const noShows = all.filter((b) => b.status === 'NO_SHOW');
  const { values } = await settings.getEffectiveSettings(trip.route.countryCode);
  const cap = num(values.tag_max_host_weekly_payout);
  if (cap > 0 && bookings.length) {
    const since = new Date(now.getTime() - 7 * 86400000);
    const paid = await prisma.tagBooking.aggregate({ where: { status: 'COMPLETED', trip: { hostId: trip.hostId, payoutDoneAt: { gt: since } } }, _sum: { hostPayout: true } });
    const thisTrip = bookings.reduce((a, b) => a + Math.max(0, num(b.seatPrice) - num(b.hostCommission)), 0);
    if (num(paid._sum.hostPayout) + thisTrip > cap) {
      const already = await prisma.tagTripEvent.findFirst({ where: { tripId, type: 'PAYOUT_HELD' }, select: { id: true } });
      if (!already) {
        await prisma.tagTripEvent.create({ data: { tripId, type: 'PAYOUT_HELD', payload: { cap, thisTrip } } });
        try { Promise.resolve(require('../opsAlert.service').raiseAndDeliver({ kind: 'TAG_PAYOUT_HELD', dedupeKey: `tag-payout-held:${tripId}`, severity: 'WARNING', title: 'Tag Along payout held', message: `Trip ${tripId} is over the weekly payout limit for its host.`, data: { tripId } })).catch(() => {}); } catch (_) { /* alerting is best effort */ }
      }
      return { held: true };
    }
  }
  const payTo = await payoutUserFor(prisma, trip.host.userId);
  let paidTotal = 0; let paidCount = 0;
  for (const b of noShows) {
    const r = await prisma.$transaction((tx) => settleNoShow(tx, { booking: b, trip, hostUserId: payTo, walletOps, values }));
    if (r) {
      paidTotal += r.hostShare;
      await prisma.tagTripEvent.create({ data: { tripId, bookingId: b.id, type: 'NO_SHOW_SETTLED', payload: r } }).catch(() => {});
      if (notify) notify({ userId: b.commuterId, title: 'Missed ride settled', message: `You were charged ${b.currency} ${r.fee.toLocaleString()} for the missed ride. ${b.currency} ${r.refund.toLocaleString()} went back to your wallet.`, type: 'TAG_REFUND', data: { tripId, bookingId: b.id } }).catch(() => {});
    }
  }
  for (const b of bookings) {
    const r = await prisma.$transaction((tx) => payBooking(tx, { booking: b, trip, hostUserId: payTo, walletOps }));
    if (r !== null) { paidTotal += r; paidCount += 1; await require('./tagCompany.service').markDone(prisma, b, now); await require('./tagReferral.service').onTripPaid(prisma, b.commuterId, { walletOps, notify, settings, now }); }
  }
  const left = await prisma.tagBooking.count({ where: { tripId, status: { in: ['COMPLETED', 'NO_SHOW'] }, hostPayout: null } });
  if (left === 0) {
    const won = await prisma.tagTrip.updateMany({ where: { id: tripId, payoutDoneAt: null }, data: { payoutDoneAt: now } });
    if (won.count === 1) {
      await prisma.tagTripEvent.create({ data: { tripId, type: 'PAYOUT_DONE', payload: { riders: paidCount, amount: paidTotal } } });
      if (notify && paidTotal > 0) notify({ userId: payTo, title: 'You have been paid', message: `${trip.currency} ${paidTotal.toLocaleString()} for ${payTo === trip.host.userId ? 'your' : 'your driver\'s'} Tag along trip was added to your wallet.`, type: 'TAG_PAYOUT', data: { tripId } }).catch(() => {});
    }
  }
  return { paid: paidCount, amount: paidTotal };
};

/** Every completed trip whose payout is due. Trips with nobody to pay are closed out too. */
const runDue = async (prisma, deps = {}) => {
  const now = deps.now || new Date();
  const due = await prisma.tagTrip.findMany({ where: { status: 'COMPLETED', payoutDoneAt: null, payoutDueAt: { lte: now } }, select: { id: true }, take: 50, orderBy: { payoutDueAt: 'asc' } });
  let released = 0;
  for (const t of due) { try { const r = await releaseTrip(prisma, t.id, deps); if (r.paid) released += 1; } catch (e) { (deps.log || console).error?.(`[Tag Along] payout failed for trip ${t.id}: ${e.message}`); } }
  return { due: due.length, released };
};

module.exports = { payoutUserFor, releaseTrip, runDue, payBooking, settleNoShow, refundFromEscrow, chargeSplit, applyChargeSplit, round2, ensureHostWallet, REVENUE_ACCOUNT };
