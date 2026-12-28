'use strict';
// Travel bookings: hold seats, pay in parts from the wallet, list and show my trips.
// Money: the customer's wallet is debited and the SAME amount credited to TRAVEL_ESCROW:<eventId> in one transaction (double entry).
// Seats: travelEvent.seatsTaken is changed only by a conditional update, so the last seat can never be sold twice.
// A booking row is claimed with a compare-and-set before any money moves, so a repeated tap or a retried request cannot charge twice.
const crypto = require('crypto');
const plan = require('./travelPlan');
const terms = require('./travelTerms.service');

const err = (m, s = 400, c = 'TRAVEL_INVALID', details) => Object.assign(new Error(m), { status: s, statusCode: s, code: c, ...(details && { details }) });
const num = plan.num; const r2 = plan.r2;
const LIVE = ['HELD', 'RESERVED', 'PAID'];
const escrowAccount = (eventId) => `TRAVEL_ESCROW:${eventId}`;
const newRef = () => `TRV-${crypto.randomBytes(3).toString('hex').toUpperCase()}`;
const money = (c, n) => `${c} ${Number(n).toLocaleString('en-US')}`;

const ensureWallet = async (tx, userId, currency) => {
  const w = await tx.wallet.findUnique({ where: { userId }, select: { id: true, currency: true } });
  return w || tx.wallet.create({ data: { userId, balance: 0, currency }, select: { id: true, currency: true } });
};
const addEvent = (tx, bookingId, type, data, actorId) => tx.travelBookingEvent.create({ data: { bookingId, type, data: data || undefined, actorId: actorId || null } });
const releaseSeats = (tx, eventId, qty) => tx.travelEvent.updateMany({ where: { id: eventId, seatsTaken: { gte: qty } }, data: { seatsTaken: { decrement: qty } } });

/** What the app shows for one booking. */
const view = (b, { detail = false, now = new Date() } = {}) => {
  const snap = b.planSnapshot || {}; const e = b.event || {};
  const total = num(b.total); const paid = num(b.paidTotal); const outstanding = r2(total - paid);
  const live = b.status === 'RESERVED';
  const started = e.startAt ? +new Date(e.startAt) <= +now : false;
  const out = {
    id: b.id, ref: b.ref, status: b.status, qty: b.qty, currency: e.currency || 'NGN',
    total, paidTotal: paid, outstanding: ['HELD', 'RESERVED'].includes(b.status) ? outstanding : 0, forfeitedTotal: num(b.forfeitedTotal), refundedTotal: num(b.refundedTotal),
    depositAmount: num(snap.depositAmount), minPart: num(snap.minPart), planAvailable: !!snap.planAvailable,
    balanceDueAt: b.balanceDueAt, graceEndsAt: b.graceEndsAt, holdExpiresAt: b.holdExpiresAt, autoPay: !!b.autoPay,
    attendees: b.attendees || [], extras: b.extras || [], createdAt: b.createdAt, rating: b.rating || null, pickupPoint: b.pickupPoint || null, fromGroupLink: b.source === 'GROUP_LINK', sponsored: !!b.sponsorCodeId,
    canPay: (b.status === 'HELD' && (!b.holdExpiresAt || +new Date(b.holdExpiresAt) > +now)) || live,
    canCancel: ['HELD', 'RESERVED', 'PAID'].includes(b.status) && !started,
    canTransfer: !b.sponsorCodeId && ['RESERVED', 'PAID'].includes(b.status) && e.startAt ? +new Date(e.startAt) - +now > num(snap.transferCutoffHours, 48) * 3600000 : false,
    event: e.id ? { id: e.id, slug: e.slug, title: e.title, coverUrl: e.coverUrl, city: e.city, venueName: e.venueName, startAt: e.startAt, endAt: e.endAt, status: e.status, currency: e.currency, isInternational: !!e.isInternational } : undefined,
  };
  if (detail) {
    out.payments = (b.payments || []).map((p) => ({ id: p.id, amount: num(p.amount), kind: p.kind, at: p.createdAt, reference: p.reference }));
    out.refunds = (b.refunds || []).map((r) => ({ id: r.id, amount: num(r.amount), forfeited: num(r.forfeited), reason: r.reason, at: r.createdAt }));
    out.timeline = (b.timeline || []).map((t) => ({ type: t.type, at: t.at, data: t.data || null }));
    out.endReason = b.endReason;
  }
  return out;
};
const INCLUDE = { event: true };
const INCLUDE_DETAIL = { event: true, payments: true, refunds: true, timeline: true };

/** Hold seats for 10 minutes (a setting). No money moves yet. */
const hold = async (prisma, user, eventId, input = {}, { settings = require('../countrySettings.service'), now = new Date() } = {}) => {
  const me = await prisma.user.findUnique({ where: { id: user.id }, select: { id: true, firstName: true, lastName: true, phoneVerifiedAt: true, isSuspended: true, countryCode: true } });
  if (!me || me.isSuspended) throw err('Your account cannot book right now.', 403, 'TRAVEL_NOT_ALLOWED');
  if (!me.phoneVerifiedAt) throw err('Verify your phone number to book.', 403, 'TRAVEL_PHONE_REQUIRED');
  const e = await prisma.travelEvent.findUnique({ where: { id: eventId } });
  if (!e || e.countryCode !== (me.countryCode || 'NG')) throw err('This event is not available.', 404, 'TRAVEL_NOT_FOUND');
  if (e.status !== 'PUBLISHED' || +new Date(e.startAt) <= +now) throw err('Booking for this event is closed.', 409, 'TRAVEL_CLOSED');
  const { values } = await settings.getEffectiveSettings(e.countryCode);
  const maxQty = Math.round(num(values.travel_max_seats_per_booking, 10));
  const qty = Math.round(num(input.qty, 1));
  if (!(qty >= 1 && qty <= maxQty)) throw err(`You can book 1 to ${maxQty} seats at a time.`, 400, 'TRAVEL_BAD_QTY');
  const left = e.capacity - e.seatsTaken;
  if (left <= 0) throw err('Sold out.', 409, 'TRAVEL_SOLD_OUT');
  if (qty > left) throw err(`Only ${left} seat${left === 1 ? '' : 's'} left.`, 409, 'TRAVEL_NOT_ENOUGH_SEATS', { left });
  await terms.requireAccepted(prisma, me.id);

  const names = (Array.isArray(input.attendees) ? input.attendees : []).map((a) => String(a?.name ?? a ?? '').trim().slice(0, 80));
  if (names.length === 0) { const who = `${me.firstName} ${me.lastName || ''}`.trim(); for (let i = 1; i <= qty; i++) names.push(i === 1 ? who : `${who} (guest ${i})`); }   // names not given: the app asks, this is the fallback
  if (names.length !== qty || names.some((n) => n.length < 2)) throw err('Give the name of each person going.', 400, 'TRAVEL_BAD_ATTENDEES');
  const offered = Array.isArray(e.extras) ? e.extras : [];
  const picked = [];
  for (const x of Array.isArray(input.extras) ? input.extras : []) {
    const name = String(x?.name ?? x ?? '');
    const found = offered.find((o) => o.name === name);
    if (!found) throw err('That extra is not offered for this event.', 400, 'TRAVEL_BAD_EXTRA');
    if (!picked.some((p) => p.name === name)) picked.push({ name, price: num(found.price) });   // per person
  }
  const extrasTotal = r2(picked.reduce((a, x) => a + x.price * qty, 0));
  const pk = require('./travelTransport.service').resolvePickup(e, input, picked);

  const existing = await prisma.travelBooking.findFirst({ where: { eventId, userId: me.id, status: { in: LIVE } }, select: { id: true, status: true, holdExpiresAt: true } });
  if (existing) {
    if (existing.status === 'HELD' && +new Date(existing.holdExpiresAt) > +now) throw err('You already have a seat on hold for this event.', 409, 'TRAVEL_ALREADY_HELD', { bookingId: existing.id });
    if (existing.status !== 'HELD') throw err('You already have a booking for this event.', 409, 'TRAVEL_ALREADY_BOOKED', { bookingId: existing.id });
  }
  const inviteId = await require('./travelSocial.service').attachInvite(prisma, input.inviteCode, { eventId, userId: me.id });
  const pl = plan.planFor(e, { qty, extrasTotal, values, now });
  const snap = plan.snapshotOf(e, pl, { qty, unitPrice: e.price, extrasTotal, termsVersion: terms.VERSION, acceptedAt: now, forfeitShare: e.forfeitRunservSharePercent });
  const holdMs = Math.round(num(values.travel_hold_minutes, 10)) * 60000;
  let created;
  try {
    created = await prisma.$transaction(async (tx) => {
      if (existing && existing.status === 'HELD') {   // a hold that ran out but has not been swept yet: release it now so the one-live-booking rule does not block
        const c = await tx.travelBooking.updateMany({ where: { id: existing.id, status: 'HELD', holdExpiresAt: { lt: now } }, data: { status: 'EXPIRED', endReason: 'HOLD_EXPIRED' } });
        if (c.count === 1) { const old = await tx.travelBooking.findUnique({ where: { id: existing.id } }); await releaseSeats(tx, eventId, old.qty); await addEvent(tx, existing.id, 'HOLD_EXPIRED', { qty: old.qty }); }
      }
      const seat = await tx.travelEvent.updateMany({ where: { id: eventId, status: 'PUBLISHED', seatsTaken: { lte: e.capacity - qty } }, data: { seatsTaken: { increment: qty } } });
      if (seat.count !== 1) throw err('Those seats were just taken. Please try again.', 409, 'TRAVEL_SOLD_OUT');
      const b = await tx.travelBooking.create({ data: {
        id: crypto.randomUUID(), ref: newRef(), createdAt: now, eventId, userId: me.id, qty, unitPrice: e.price, extrasTotal, total: pl.total, status: 'HELD',
        holdExpiresAt: new Date(+now + holdMs), planSnapshot: snap, attendees: names.map((name) => ({ name })), extras: picked, pickupPoint: pk.pickupPoint, pickupId: pk.pickupId, source: inviteId ? 'GROUP_LINK' : 'APP', inviteId,
      } });
      await addEvent(tx, b.id, 'HELD', { qty, total: pl.total, holdMinutes: holdMs / 60000 }, me.id);
      return b;
    });
  } catch (x) {
    if (x?.code === 'P2002') throw err('You already have a booking for this event.', 409, 'TRAVEL_ALREADY_BOOKED');
    throw x;
  }
  await require('./travelSocial.service').leaveAfterBooking(prisma, me.id, eventId);
  return view({ ...created, event: e }, { now });
};

const loadOwn = async (prisma, user, id, include = INCLUDE) => {
  const b = await prisma.travelBooking.findUnique({ where: { id }, include });
  if (!b || b.userId !== user.id) throw err('Booking not found.', 404, 'TRAVEL_NOT_FOUND');
  return b;
};

/**
 * Pay any amount from the wallet. First payment must be at least the deposit (the whole price when there is no plan);
 * later payments at least the small minimum, or the balance if less. kind AUTO is used by the automatic balance payment.
 */
const pay = async (prisma, user, bookingId, { amount, idempotencyKey, kind: forcedKind } = {}, { walletOps = require('../walletOps'), notify, settings = require('../countrySettings.service'), now = new Date() } = {}) => {
  const key = String(idempotencyKey || '').trim();
  if (!/^[A-Za-z0-9_.:-]{8,80}$/.test(key)) throw err('A payment key is needed so a repeated tap cannot charge twice.', 400, 'TRAVEL_NEED_KEY');
  const reference = `TRVPAY-${bookingId}-${key}`;
  const dup = await prisma.travelPayment.findUnique({ where: { reference } });
  const b = await loadOwn(prisma, user, bookingId);
  if (dup) return { ...view(b, { now }), repeated: true };
  const snap = b.planSnapshot || {}; const e = b.event;
  const total = num(b.total); const paid = num(b.paidTotal); const outstanding = r2(total - paid);
  const amt = r2(num(amount, NaN));
  if (!(amt > 0)) throw err('Enter an amount to pay.', 400, 'TRAVEL_BAD_AMOUNT');
  if (!['HELD', 'RESERVED'].includes(b.status)) throw err(b.status === 'PAID' ? 'This booking is already fully paid.' : 'This booking can no longer be paid.', 409, 'TRAVEL_BAD_STATE');
  if (b.status === 'HELD') {
    if (!b.holdExpiresAt || +new Date(b.holdExpiresAt) <= +now) throw err('Your hold has run out. Start again to hold your seats.', 409, 'TRAVEL_HOLD_EXPIRED');
    if (e.status !== 'PUBLISHED') throw err('Booking for this event is closed.', 409, 'TRAVEL_CLOSED');
  } else {
    if (['CANCELLED', 'COMPLETED'].includes(e.status)) throw err('This event is no longer running.', 409, 'TRAVEL_CLOSED');
    if (b.graceEndsAt && +new Date(b.graceEndsAt) < +now) throw err('The grace period has ended, so this booking has lapsed.', 409, 'TRAVEL_LAPSED');
  }
  if (+new Date(e.startAt) <= +now) throw err('This event has already started.', 409, 'TRAVEL_CLOSED');
  if (amt > outstanding) throw err(`You only owe ${money(e.currency, outstanding)}.`, 400, 'TRAVEL_OVERPAY', { outstanding });
  const floor = b.status === 'HELD' ? Math.min(num(snap.depositAmount, total), outstanding) : Math.min(num(snap.minPart, 1), outstanding);
  if (amt < floor) throw err(b.status === 'HELD' ? `The deposit to hold your seats is ${money(e.currency, floor)}.` : `The smallest payment is ${money(e.currency, floor)}.`, 400, 'TRAVEL_BELOW_MINIMUM', { minimum: floor });

  const after = r2(paid + amt); const fullyPaid = after >= total;
  const nextStatus = fullyPaid ? 'PAID' : 'RESERVED';
  const kind = forcedKind || (fullyPaid && paid > 0 ? 'BALANCE' : b.status === 'HELD' && !fullyPaid ? 'DEPOSIT' : fullyPaid ? 'BALANCE' : 'PART');
  try {
    await prisma.$transaction(async (tx) => {
      const data = { paidTotal: { increment: amt }, status: nextStatus, holdExpiresAt: null };
      if (b.status === 'HELD') {
        if (fullyPaid) { data.balanceDueAt = null; data.graceEndsAt = null; }
        else { data.balanceDueAt = snap.balanceDueAt ? new Date(snap.balanceDueAt) : null; data.graceEndsAt = snap.balanceDueAt ? new Date(+new Date(snap.balanceDueAt) + num(snap.graceHours) * 3600000) : null; }
      } else if (fullyPaid) { data.balanceDueAt = null; data.graceEndsAt = null; }
      const claim = await tx.travelBooking.updateMany({ where: { id: b.id, status: b.status, paidTotal: b.paidTotal }, data });
      if (claim.count !== 1) throw err('Your booking changed while paying. Please check it and try again.', 409, 'TRAVEL_BOOKING_CHANGED');
      await tx.travelPayment.create({ data: { bookingId: b.id, userId: b.userId, amount: amt, kind, method: 'WALLET', reference, status: 'SUCCESS' } });
      try {
        await walletOps.debitWallet(tx, { userId: b.userId }, amt, { refType: 'TRAVEL_PAYMENT', refId: b.id, memo: `Travel ${b.ref} ${e.title}`.slice(0, 120), actor: user.id, currency: e.currency, counter: escrowAccount(e.id), idempotencyKey: `travel-pay:${reference}` });
      } catch (x) {
        if (/Insufficient/.test(String(x?.message))) throw err('Your wallet balance is not enough. Top up and try again.', 402, 'TRAVEL_INSUFFICIENT_FUNDS', { needed: amt });
        throw x;
      }
      const w = await tx.wallet.findUnique({ where: { userId: b.userId }, select: { id: true } });
      if (w) await tx.walletTransaction.create({ data: { walletId: w.id, type: 'DEBIT', amount: amt, description: `Travel ${b.ref}`, status: 'COMPLETED', reference: `TRVPAY-${reference}` } });
      await addEvent(tx, b.id, fullyPaid ? 'PAID_IN_FULL' : b.status === 'HELD' ? 'DEPOSIT_PAID' : 'PART_PAID', { amount: amt, paidTotal: after, kind }, user.id);
    });
  } catch (x) {
    if (x?.code === 'P2002') { const again = await loadOwn(prisma, user, bookingId); return { ...view(again, { now }), repeated: true }; }   // the same payment key arrived twice at once
    throw x;
  }
  if (notify) {
    notify({ userId: b.userId, title: fullyPaid ? 'Fully paid' : b.status === 'HELD' ? 'Seat booked' : 'Payment received', message: fullyPaid ? `${e.title} is fully paid. See you there.` : b.status === 'HELD' ? `Your seat for ${e.title} is booked. Balance of ${money(e.currency, total - after)} is due ${new Date(snap.balanceDueAt).toLocaleDateString('en-GB')}.` : `${money(e.currency, amt)} received. ${money(e.currency, total - after)} to go.`, type: 'TRAVEL_PAYMENT', data: { bookingId: b.id } }).catch(() => {});
  }
  return view(await loadOwn(prisma, user, bookingId), { now });
};

const setAutoPay = async (prisma, user, bookingId, on, { now = new Date() } = {}) => {
  const b = await loadOwn(prisma, user, bookingId);
  if (b.status !== 'RESERVED') throw err('Automatic payment applies only while a balance is still due.', 409, 'TRAVEL_BAD_STATE');
  await prisma.travelBooking.updateMany({ where: { id: b.id, status: 'RESERVED' }, data: { autoPay: !!on } });
  return view(await loadOwn(prisma, user, bookingId), { now });
};

const myBookings = async (prisma, user, scope = 'upcoming', { now = new Date() } = {}) => {
  const upcoming = scope !== 'past';
  const rows = await prisma.travelBooking.findMany({ where: { userId: user.id, status: upcoming ? { in: LIVE } : { notIn: LIVE } }, orderBy: { createdAt: 'desc' }, take: 100, include: INCLUDE });
  const list = rows.map((b) => view(b, { now }));
  list.sort((a, b) => (upcoming ? 1 : -1) * (new Date(a.event.startAt) - new Date(b.event.startAt)));
  return list;
};
const detail = async (prisma, user, id, { now = new Date() } = {}) => view(await loadOwn(prisma, user, id, INCLUDE_DETAIL), { detail: true, now });

/** Release holds that ran out. Safe to repeat. */
const expireHolds = async (prisma, { now = new Date(), limit = 100 } = {}) => {
  const rows = await prisma.travelBooking.findMany({ where: { status: 'HELD', holdExpiresAt: { lt: now } }, take: limit });
  let n = 0;
  for (const b of rows) {
    const ok = await prisma.$transaction(async (tx) => {
      const c = await tx.travelBooking.updateMany({ where: { id: b.id, status: 'HELD', holdExpiresAt: { lt: now } }, data: { status: 'EXPIRED', endReason: 'HOLD_EXPIRED' } });
      if (c.count !== 1) return false;
      await releaseSeats(tx, b.eventId, b.qty);
      await addEvent(tx, b.id, 'HOLD_EXPIRED', { qty: b.qty });
      return true;
    });
    if (ok) n += 1;
  }
  return n;
};

module.exports = { hold, pay, setAutoPay, myBookings, detail, expireHolds, view, loadOwn, ensureWallet, addEvent, releaseSeats, escrowAccount, LIVE, INCLUDE, INCLUDE_DETAIL, money, err };
