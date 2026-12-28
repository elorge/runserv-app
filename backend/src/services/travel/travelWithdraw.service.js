'use strict';
// Everything that ends or shrinks a booking: the customer withdraws, a booking lapses, an event is cancelled (or misses its minimum),
// a seat is resold, staff refund. Every path claims the booking with a conditional update first, so nothing can be refunded twice,
// and money only moves out of TRAVEL_ESCROW:<eventId> in the same transaction.
const plan = require('./travelPlan');
const B = require('./travelBooking.service');

const { err, ensureWallet, addEvent, releaseSeats, escrowAccount, money } = B;
const num = plan.num; const r2 = plan.r2;
const END_STATUS = { USER_WITHDRAW: 'CANCELLED_BY_USER', LAPSE: 'LAPSED', EVENT_CANCELLED: 'CANCELLED_BY_EVENT', MIN_NOT_MET: 'CANCELLED_BY_EVENT' };

/** Give money back to the customer's wallet out of the event escrow. Returns the amount. */
const refundToWallet = async (tx, { booking, event, amount, walletOps, memo, key, companyOps }) => {
  const amt = r2(amount); if (!(amt > 0)) return 0;
  if (booking.companyId) {   // a company-paid seat: the money goes back to the COMPANY wallet, never the staff member's
    return (await (companyOps || require('./travelSponsor.service').companyOps).credit(tx, { companyId: booking.companyId, amount: amt, currency: event.currency, memo: memo.slice(0, 120), reference: `TRVCOREF-${key}`, counter: escrowAccount(event.id), refType: 'TRAVEL_REFUND', refId: booking.id })) || 0;
  }
  const w = await ensureWallet(tx, booking.userId, event.currency);
  await walletOps.creditWallet(tx, { id: w.id }, amt, { refType: 'TRAVEL_REFUND', refId: booking.id, memo: memo.slice(0, 120), actor: null, currency: event.currency, counter: escrowAccount(event.id), idempotencyKey: key });
  await tx.walletTransaction.create({ data: { walletId: w.id, type: 'REFUND', amount: amt, description: memo.slice(0, 120), status: 'COMPLETED', reference: `TRVREF-${key}` } });
  return amt;
};

/** Close one booking. The claim fails (and nothing moves) if someone else already changed it or a payment arrived meanwhile. */
const endBooking = async (prisma, b, { reason, forfeit = 0, refund = 0, resaleEligible = false, actorId = null, now, walletOps, companyOps, freeSeats = true }) => prisma.$transaction(async (tx) => {
  const e = b.event;
  const claim = await tx.travelBooking.updateMany({ where: { id: b.id, status: b.status, paidTotal: b.paidTotal }, data: { status: END_STATUS[reason], withdrawnAt: now, endReason: reason, forfeitedTotal: forfeit, refundedTotal: refund, resaleEligible, autoPay: false, holdExpiresAt: null } });
  if (claim.count !== 1) return false;
  if (freeSeats) await releaseSeats(tx, b.eventId, b.qty);
  await refundToWallet(tx, { booking: b, event: e, amount: refund, walletOps, companyOps, memo: `Travel refund ${b.ref} ${e.title}`, key: `travel-refund:${b.id}:${reason}` });
  if (num(b.paidTotal) > 0) await tx.travelRefund.create({ data: { bookingId: b.id, amount: refund, forfeited: forfeit, reason, approvedById: actorId } });
  await addEvent(tx, b.id, reason === 'LAPSE' ? 'LAPSED' : reason === 'USER_WITHDRAW' ? 'WITHDRAWN' : 'EVENT_CANCELLED', { paid: num(b.paidTotal), forfeit, refund, reason }, actorId);
  return true;
});

const loadForCustomer = async (prisma, user, id) => B.loadOwn(prisma, user, id, B.INCLUDE);

/** The exact amounts the customer would lose and get back right now. */
const quote = async (prisma, user, bookingId, { now = new Date() } = {}) => {
  const b = await loadForCustomer(prisma, user, bookingId);
  if (!['HELD', 'RESERVED', 'PAID'].includes(b.status)) throw err('This booking cannot be cancelled.', 409, 'TRAVEL_BAD_STATE');
  if (+new Date(b.event.startAt) <= +now) throw err('This event has already started.', 409, 'TRAVEL_STARTED');
  if (b.sponsorCodeId) {   // company seat: handing it back moves no money; the company can use the code again
    if (+now > +new Date(b.event.startAt) - num(b.planSnapshot?.transferCutoffHours, 48) * 3600000) throw err('It is too close to the event to hand this seat back. Please speak to your company.', 409, 'TRAVEL_SPONSOR_LOCKED');
    return { bookingId: b.id, currency: b.event.currency, paid: 0, forfeit: 0, refund: 0, tier: 'NONE', daysBefore: null, resaleEligible: false, free: true, sponsored: true, resaleNote: null };
  }
  const w = b.status === 'HELD' ? { paid: 0, forfeit: 0, refund: 0, tier: 'NONE', daysBefore: null, resaleEligible: false } : plan.withdrawalFor(b.planSnapshot, num(b.paidTotal), { now });
  return { bookingId: b.id, currency: b.event.currency, ...w, free: w.forfeit === 0, resaleNote: w.resaleEligible ? `If your seat is resold and the event is full, you may get back most of this (minus ${num(b.planSnapshot.resaleFeePercent)}%).` : null };
};

const cancel = async (prisma, user, bookingId, { expectedRefund, expectedForfeit } = {}, { walletOps = require('../walletOps'), notify, now = new Date() } = {}) => {
  const b = await loadForCustomer(prisma, user, bookingId);
  const q = await quote(prisma, user, bookingId, { now });
  if (expectedRefund === undefined || expectedForfeit === undefined) throw err('Confirm the amounts you were shown.', 400, 'TRAVEL_CONFIRM_REQUIRED', { quote: q });
  if (r2(num(expectedRefund)) !== q.refund || r2(num(expectedForfeit)) !== q.forfeit) throw err('The amounts have changed since you looked. Please check them again.', 409, 'TRAVEL_QUOTE_CHANGED', { quote: q });
  if (b.sponsorCodeId) {
    if (!(await require('./travelSponsor.service').releaseClaimed(prisma, b, { actorId: user.id, now }))) throw err('Your booking changed while cancelling. Please check it and try again.', 409, 'TRAVEL_BOOKING_CHANGED');
    return { bookingId: b.id, status: 'CANCELLED_BY_USER', forfeit: 0, refund: 0 };
  }
  const ok = await endBooking(prisma, b, { reason: 'USER_WITHDRAW', forfeit: q.forfeit, refund: q.refund, resaleEligible: q.resaleEligible, actorId: user.id, now, walletOps });
  if (!ok) throw err('Your booking changed while cancelling. Please check it and try again.', 409, 'TRAVEL_BOOKING_CHANGED');
  if (notify) notify({ userId: b.userId, title: 'Booking cancelled', message: q.paid === 0 ? `Your hold on ${b.event.title} was released.` : `${money(b.event.currency, q.refund)} was refunded to your wallet${q.forfeit ? `. ${money(b.event.currency, q.forfeit)} was kept as the cancellation charge.` : '.'}`, type: 'TRAVEL_REFUND', data: { bookingId: b.id } }).catch(() => {});
  return { bookingId: b.id, status: 'CANCELLED_BY_USER', forfeit: q.forfeit, refund: q.refund };
};

/** Bookings whose grace period ended with a balance still owing: lapse them (all paid money is the cancellation charge, unless resold). */
const lapseSweep = async (prisma, { walletOps = require('../walletOps'), notify, now = new Date(), limit = 100 } = {}) => {
  const rows = await prisma.travelBooking.findMany({ where: { status: 'RESERVED', graceEndsAt: { lt: now } }, take: limit, include: B.INCLUDE });
  let n = 0;
  for (const b of rows) {
    const w = plan.withdrawalFor(b.planSnapshot, num(b.paidTotal), { now, kind: 'LAPSE' });
    if (await endBooking(prisma, b, { reason: 'LAPSE', forfeit: w.forfeit, refund: w.refund, resaleEligible: w.resaleEligible, now, walletOps })) {
      n += 1;
      if (notify) notify({ userId: b.userId, title: 'Booking lapsed', message: `The balance for ${b.event.title} was not paid in time, so your seat was released. If your seat is resold and the event fills, you may get part of your money back.`, type: 'TRAVEL_LAPSED', data: { bookingId: b.id } }).catch(() => {});
    }
  }
  return n;
};

/**
 * Cancel an event (staff, or the minimum was not reached). The event is closed first so nobody can book, then every live booking is
 * refunded IN FULL out of escrow. Repeating it only finishes what is left.
 */
const cancelEvent = async (prisma, eventId, { reason = 'EVENT_CANCELLED', actorId = null, walletOps = require('../walletOps'), companyOps, notify, now = new Date() } = {}) => {
  const e = await prisma.travelEvent.findUnique({ where: { id: eventId } });
  if (!e) throw err('Event not found.', 404, 'TRAVEL_NOT_FOUND');
  if (e.status === 'COMPLETED') throw err('This event is already finished.', 409, 'TRAVEL_BAD_STATUS');
  if (e.status !== 'CANCELLED') await prisma.travelEvent.updateMany({ where: { id: eventId, status: { notIn: ['CANCELLED', 'COMPLETED'] } }, data: { status: 'CANCELLED', publishedAt: null, cancelReason: reason } });
  const r = await refundEventBookings(prisma, eventId, { reason, actorId, walletOps, companyOps, notify, now });
  const codes = await require('./travelSponsor.service').refundOpenCodes(prisma, eventId, { ops: companyOps, notify, now });
  return { eventId, ...r, codesReturned: codes.returned, codesAmount: codes.refunded };
};

const refundEventBookings = async (prisma, eventId, { reason = 'EVENT_CANCELLED', actorId = null, walletOps = require('../walletOps'), companyOps, notify, now = new Date() } = {}) => {
  const rows = await prisma.travelBooking.findMany({ where: { eventId, status: { in: ['HELD', 'RESERVED', 'PAID'] } }, take: 500, include: B.INCLUDE });
  let refunded = 0; let amount = 0;
  for (const b of rows) {
    const paid = num(b.paidTotal);
    if (await endBooking(prisma, b, { reason, forfeit: 0, refund: paid, actorId, now, walletOps, companyOps })) {
      refunded += 1; amount = r2(amount + paid);
      if (notify) notify({ userId: b.userId, title: reason === 'MIN_NOT_MET' ? 'Event not going ahead' : 'Event cancelled', message: paid > 0 ? `${b.event.title} is ${reason === 'MIN_NOT_MET' ? 'not going ahead because too few people booked' : 'cancelled'}. ${money(b.event.currency, paid)} was refunded to your wallet in full.` : `${b.event.title} is ${reason === 'MIN_NOT_MET' ? 'not going ahead' : 'cancelled'}.`, type: 'TRAVEL_REFUND', data: { bookingId: b.id } }).catch(() => {});
    }
  }
  return { refunded, amount };
};

/** Events past their go/no-go date that still have too few paid-up people are cancelled with full refunds. */
const decisionSweep = async (prisma, deps = {}) => {
  const now = deps.now || new Date();
  const events = await prisma.travelEvent.findMany({ where: { status: { in: ['PUBLISHED', 'CLOSED'] }, minParticipants: { gt: 0 }, decisionAt: { lte: now } }, take: 50 });
  let n = 0;
  for (const e of events) {
    const bs = await prisma.travelBooking.findMany({ where: { eventId: e.id, status: { in: ['RESERVED', 'PAID'] } }, select: { qty: true } });
    const seats = bs.reduce((a, x) => a + x.qty, 0) + await prisma.travelSponsorCode.count({ where: { eventId: e.id, status: 'AVAILABLE' } });   // paid company seats count even before staff claim them
    if (seats < e.minParticipants) { await cancelEvent(prisma, e.id, { ...deps, reason: 'MIN_NOT_MET', now }); n += 1; }
  }
  return n;
};

/** Finish refunds for cancelled events if anything was missed (a crash mid-way). */
const refundSweep = async (prisma, deps = {}) => {
  const rows = await prisma.travelBooking.findMany({ where: { status: { in: ['HELD', 'RESERVED', 'PAID'] }, event: { status: 'CANCELLED' } }, select: { eventId: true }, take: 100 });
  const ids = [...new Set(rows.map((r) => r.eventId))];
  let n = 0;
  for (const id of ids) n += (await refundEventBookings(prisma, id, { ...deps, reason: 'EVENT_CANCELLED' })).refunded;
  const open = await prisma.travelSponsorCode.findMany({ where: { status: 'AVAILABLE' }, select: { eventId: true }, take: 500 });
  for (const id of [...new Set(open.map((r) => r.eventId))]) { const ev = await prisma.travelEvent.findUnique({ where: { id }, select: { status: true } }); if (ev?.status === 'CANCELLED') n += (await require('./travelSponsor.service').refundOpenCodes(prisma, id, { ops: deps.companyOps, notify: deps.notify, now: deps.now })).returned; }
  return n;
};

/**
 * Resale refund, evaluated ONCE per event at (start - transfer cutoff): when the event is full again with confirmed seats, seats withdrawn
 * late (or lapsed) are refunded in the order they were withdrawn, minus the handling fee, up to the number of seats that were resold.
 */
const resaleSweep = async (prisma, { walletOps = require('../walletOps'), notify, now = new Date() } = {}) => {
  const events = await prisma.travelEvent.findMany({ where: { status: { in: ['PUBLISHED', 'CLOSED'] }, resaleEvaluatedAt: null, startAt: { gt: now } }, take: 50 });
  let refunded = 0;
  for (const e of events) {
    const cutoff = +new Date(e.startAt) - num(e.transferCutoffHours, 48) * 3600000;
    if (+now < cutoff) continue;
    const mark = await prisma.travelEvent.updateMany({ where: { id: e.id, resaleEvaluatedAt: null }, data: { resaleEvaluatedAt: now } });
    if (mark.count !== 1) continue;
    const live = await prisma.travelBooking.findMany({ where: { eventId: e.id, status: { in: ['RESERVED', 'PAID'] } }, select: { qty: true, status: true, createdAt: true } });
    const confirmedSeats = live.filter((x) => x.status === 'PAID').reduce((a, x) => a + x.qty, 0);
    if (confirmedSeats < e.capacity) continue;   // not full of fully paid seats: no resale refunds
    const eligible = await prisma.travelBooking.findMany({ where: { eventId: e.id, resaleEligible: true, status: { in: ['CANCELLED_BY_USER', 'LAPSED'] } }, orderBy: { withdrawnAt: 'asc' }, include: B.INCLUDE });
    if (!eligible.length) continue;
    let pool = live.filter((x) => +new Date(x.createdAt) > +new Date(eligible[0].withdrawnAt)).reduce((a, x) => a + x.qty, 0);
    for (const b of eligible) {
      if (pool < b.qty) continue;
      const fee = num(b.planSnapshot?.resaleFeePercent, 10);
      const back = r2(num(b.forfeitedTotal) * (100 - fee) / 100);
      if (!(back > 0)) continue;
      const ok = await prisma.$transaction(async (tx) => {
        const c = await tx.travelBooking.updateMany({ where: { id: b.id, resaleEligible: true }, data: { resaleEligible: false, forfeitedTotal: r2(num(b.forfeitedTotal) - back), refundedTotal: r2(num(b.refundedTotal) + back) } });
        if (c.count !== 1) return false;
        await refundToWallet(tx, { booking: b, event: b.event, amount: back, walletOps, memo: `Travel resale refund ${b.ref}`, key: `travel-refund:${b.id}:RESALE` });
        await tx.travelRefund.create({ data: { bookingId: b.id, amount: back, forfeited: r2(num(b.forfeitedTotal) - back), reason: 'RESALE' } });
        await addEvent(tx, b.id, 'RESALE_REFUND', { amount: back, feePercent: fee });
        return true;
      });
      if (ok) {
        pool -= b.qty; refunded += 1;
        if (notify) notify({ userId: b.userId, title: 'Your seat was resold', message: `${money(b.event.currency, back)} was refunded to your wallet for ${b.event.title}.`, type: 'TRAVEL_REFUND', data: { bookingId: b.id } }).catch(() => {});
      }
    }
  }
  return refunded;
};

/** Staff goodwill refund out of money the booking forfeited. Large ones need a Super Admin. */
const staffRefund = async (prisma, staff, bookingId, { amount, reason } = {}, { walletOps = require('../walletOps'), settings = require('../countrySettings.service'), notify, now = new Date() } = {}) => {
  const b = await prisma.travelBooking.findUnique({ where: { id: bookingId }, include: B.INCLUDE });
  if (!b) throw err('Booking not found.', 404, 'TRAVEL_NOT_FOUND');
  const amt = r2(num(amount, NaN));
  if (!(amt > 0)) throw err('Enter an amount.', 400, 'TRAVEL_BAD_AMOUNT');
  if (!reason || String(reason).trim().length < 5) throw err('Give a reason (it is kept on the booking).', 400, 'TRAVEL_REASON_REQUIRED');
  if (!['LAPSED', 'CANCELLED_BY_USER', 'NO_SHOW', 'COMPLETED'].includes(b.status)) throw err('Only a finished booking can be refunded this way. Cancel a live booking instead.', 409, 'TRAVEL_BAD_STATE');
  if (amt > num(b.forfeitedTotal)) throw err(`Only ${money(b.event.currency, num(b.forfeitedTotal))} was kept on this booking.`, 400, 'TRAVEL_OVER_FORFEITED', { max: num(b.forfeitedTotal) });
  const { values } = await settings.getEffectiveSettings(b.event.countryCode);
  if (amt > num(values.travel_staff_refund_limit, 50000) && staff.role !== 'SUPER_ADMIN') throw err('Refunds this large need a Super Admin.', 403, 'TRAVEL_NEEDS_SUPER_ADMIN');
  const key = `travel-refund:${b.id}:STAFF:${r2(num(b.refundedTotal))}`;
  await prisma.$transaction(async (tx) => {
    const c = await tx.travelBooking.updateMany({ where: { id: b.id, forfeitedTotal: b.forfeitedTotal, refundedTotal: b.refundedTotal }, data: { forfeitedTotal: r2(num(b.forfeitedTotal) - amt), refundedTotal: r2(num(b.refundedTotal) + amt) } });
    if (c.count !== 1) throw err('The booking changed. Reload and try again.', 409, 'TRAVEL_BOOKING_CHANGED');
    await refundToWallet(tx, { booking: b, event: b.event, amount: amt, walletOps, memo: `Travel goodwill refund ${b.ref}`, key });
    await tx.travelRefund.create({ data: { bookingId: b.id, amount: amt, forfeited: r2(num(b.forfeitedTotal) - amt), reason: 'STAFF', approvedById: staff.id } });
    await addEvent(tx, b.id, 'STAFF_REFUND', { amount: amt, reason: String(reason).trim().slice(0, 300) }, staff.id);
  });
  if (notify) notify({ userId: b.userId, title: 'Refund', message: `${money(b.event.currency, amt)} was refunded to your wallet for ${b.event.title}.`, type: 'TRAVEL_REFUND', data: { bookingId: b.id } }).catch(() => {});
  return { bookingId: b.id, refunded: amt };
};

module.exports = { quote, cancel, lapseSweep, cancelEvent, refundEventBookings, decisionSweep, refundSweep, resaleSweep, staffRefund, endBooking, refundToWallet };
