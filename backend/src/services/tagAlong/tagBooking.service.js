'use strict';
// Tag Along: find trips, book a seat (payment held in a per-trip escrow account), waitlist, my bookings.
// Money: the rider's wallet is debited the full price (seat + service fee) and the same amount is credited to TAG_ESCROW:<tripId> in the ledger.
// Slice 4 releases it to the host after the trip; slice 5 refunds it on cancellation.
const crypto = require('crypto');
const { AppError } = require('../../middleware/errorHandler');
const pricing = require('./tagPricing');
const { haversineKm } = require('./tagRoute.service');

const err = (msg, status, code, details) => Object.assign(new AppError(msg, status), { code, ...(details && { details }) });
const LIVE = ['HELD', 'BOARDED'];
const escrowAccount = (tripId) => `TAG_ESCROW:${tripId}`;
const secret = () => process.env.TAG_CODE_SECRET || process.env.PIN_SECRET || process.env.JWT_SECRET || 'dev-only-tag-secret';

/** 4-digit code the rider shows the host when boarding. Derived, so the rider can see it again; only a hash is stored. */
const boardingCode = (bookingId) => String(parseInt(crypto.createHmac('sha256', secret()).update(`tag-board:${bookingId}`).digest('hex').slice(0, 8), 16) % 10000).padStart(4, '0');
const codeHash = (code, bookingId) => crypto.createHmac('sha256', secret()).update(`tag-board-hash:${bookingId}:${code}`).digest('hex');
const newReference = () => `TAG-${crypto.randomBytes(4).toString('hex').toUpperCase()}`;

/** A trip as the rider sees it. OUTBOUND leaves the route's origin; RETURN leaves the route's destination and has one pickup (where the host starts). */
const legOf = (trip) => {
  const r = trip.route;
  if (trip.direction === 'RETURN') {
    const from = { label: r.destLabel, lat: r.destLat, lng: r.destLng };
    return { from, to: { label: r.originLabel, lat: r.originLat, lng: r.originLng }, pickups: [{ id: null, ...from, offsetMinutes: 0 }] };
  }
  return { from: { label: r.originLabel, lat: r.originLat, lng: r.originLng }, to: { label: r.destLabel, lat: r.destLat, lng: r.destLng },
    pickups: (r.pickupPoints || []).slice().sort((a, b) => a.sortOrder - b.sortOrder).map((p) => ({ id: p.id, label: p.label, lat: p.lat, lng: p.lng, offsetMinutes: p.offsetMinutes })) };
};

/** Drop-off stops (outward trips only), nearest the start first, each with its own part price. */
const stopsOf = (trip) => (trip.direction === 'RETURN' ? [] : (trip.route?.stops || []).slice().sort((a, b) => a.sortOrder - b.sortOrder).map((st) => {
  const seat = pricing.round(Number(trip.seatPrice) * Number(st.priceFraction), trip.currency);
  const q = pricing.quoteSeat({ seatPrice: seat, feePercent: trip.feePercent, currency: trip.currency });
  return { id: st.id, label: st.label, lat: st.lat, lng: st.lng, priceFraction: Number(st.priceFraction), seatPrice: q.seatPrice, serviceFee: q.serviceFee, total: q.total };
}));

const tripView = (trip, { fee = null, withPlate = false } = {}) => {
  const q = pricing.quoteSeat({ seatPrice: trip.seatPrice, feePercent: fee ?? trip.feePercent, currency: trip.currency });
  const leg = legOf(trip); const h = trip.host; const u = h?.user; const v = trip.route?.vehicle;
  return {
    id: trip.id, routeId: trip.routeId, womenOnly: trip.route?.womenOnly === true, direction: trip.direction, departAt: trip.departAt, status: trip.status, currency: trip.currency,
    seats: trip.seats, seatsLeft: Math.max(0, trip.seats - trip.seatsTaken), full: trip.seatsTaken >= trip.seats,
    seatPrice: q.seatPrice, serviceFee: q.serviceFee, total: q.total, distanceKm: trip.route?.distanceKm ?? null,
    from: leg.from, to: leg.to, pickups: leg.pickups, stops: stopsOf(trip),
    host: u ? { firstName: u.firstName, initial: (u.lastName || '').slice(0, 1).toUpperCase(), rating: Number(h.ratingAvg) || null, ratingCount: h.ratingCount, completedTrips: h.completedTrips } : undefined,
    vehicle: v ? { make: v.make, model: v.model, colour: v.colour, ...(withPlate && { plate: v.plate }) } : undefined,
  };
};

const TRIP_INCLUDE = { route: { include: { pickupPoints: true, stops: true, vehicle: true } }, host: { include: { user: { select: { firstName: true, lastName: true } } } } };

/** Trips running between two places on a day. Matches when the rider's start is near a pickup and the end near the destination. */
const search = async (prisma, user, q, { settings = require('../countrySettings.service'), now = new Date() } = {}) => {
  const { values } = await settings.getEffectiveSettings(user.countryCode || 'NG');
  const radius = Number(q.radiusKm) > 0 ? Math.min(50, Number(q.radiusKm)) : Number(values.tag_search_radius_km || 8);
  const cutoff = new Date(now.getTime() + Number(values.tag_booking_cutoff_minutes || 0) * 60000);
  const offset = Number(values.utc_offset_minutes ?? 60);
  const day = /^\d{4}-\d{2}-\d{2}$/.test(q.date || '') ? q.date : new Date(now.getTime() + offset * 60000).toISOString().slice(0, 10);
  const from = new Date(Date.parse(`${day}T00:00:00Z`) - offset * 60000);
  const to = new Date(from.getTime() + 86400000);
  const o = { lat: Number(q.originLat), lng: Number(q.originLng) }; const d = { lat: Number(q.destLat), lng: Number(q.destLng) };
  if (![o.lat, o.lng, d.lat, d.lng].every(Number.isFinite)) throw err('Choose where you are going from and to.', 400, 'TAG_BAD_SEARCH');
  const verified = (await prisma.user.findUnique({ where: { id: user.id }, select: { womenStatus: true } }))?.womenStatus === 'VERIFIED';
  const trips = await prisma.tagTrip.findMany({
    where: { departAt: { gt: cutoff > from ? cutoff : from, lt: to }, status: { in: ['SCHEDULED', 'FULL'] }, route: { status: 'ACTIVE', countryCode: user.countryCode || 'NG', ...(verified ? {} : { womenOnly: false }) }, host: { status: 'APPROVED' }, NOT: { host: { userId: user.id } } },
    orderBy: { departAt: 'asc' }, take: 300, include: TRIP_INCLUDE,
  });
  const out = [];
  for (const t of trips) {
    const leg = legOf(t);
    const near = leg.pickups.filter((p) => haversineKm(o, p) <= radius);
    if (!near.length) continue;
    let view = tripView(t); let matchStopId = null;
    if (haversineKm(d, leg.to) > radius) {
      // Not near the end of the route: maybe near one of its drop-off stops, which costs less.
      const hit = view.stops.filter((st) => haversineKm(d, st) <= radius).sort((a, b) => haversineKm(d, a) - haversineKm(d, b))[0];
      if (!hit) continue;
      matchStopId = hit.id;
      view = { ...view, seatPrice: hit.seatPrice, serviceFee: hit.serviceFee, total: hit.total, to: { label: hit.label, lat: hit.lat, lng: hit.lng } };
    }
    out.push({ ...view, pickups: leg.pickups, matchStopId, nearestPickupId: near.sort((a, b) => haversineKm(o, a) - haversineKm(o, b))[0].id, matchKm: Math.round(haversineKm(o, near[0]) * 10) / 10 });
  }
  // Seats available first, then by departure.
  out.sort((a, b) => (a.full - b.full) || (new Date(a.departAt) - new Date(b.departAt)));
  return out;
};

const detail = async (prisma, user, tripId) => {
  const t = await prisma.tagTrip.findUnique({ where: { id: tripId }, include: TRIP_INCLUDE });
  if (!t || t.route.countryCode !== (user.countryCode || 'NG') || !['SCHEDULED', 'FULL', 'EN_ROUTE', 'IN_PROGRESS', 'COMPLETED'].includes(t.status)) throw err('Trip not found.', 404, 'TAG_NOT_FOUND');
  const [mine, wait, ahead] = await Promise.all([
    prisma.tagBooking.findFirst({ where: { tripId, commuterId: user.id, status: { in: LIVE } }, select: { id: true, status: true } }),
    prisma.tagWaitlist.findUnique({ where: { tripId_userId: { tripId, userId: user.id } } }),
    prisma.tagWaitlist.count({ where: { tripId } }),
  ]);
  if (t.route.womenOnly === true && t.host.userId !== user.id && !mine && (await prisma.user.findUnique({ where: { id: user.id }, select: { womenStatus: true } }))?.womenStatus !== 'VERIFIED') throw err('This route is for verified women riders only.', 403, 'TAG_WOMEN_ONLY');
  return { ...tripView(t), isHost: t.host.userId === user.id, myBooking: mine || null, onWaitlist: !!wait, waitlistSize: ahead };
};

const bookingView = (b, { withCode = false } = {}) => {
  const trip = b.trip; const leg = trip?.route ? legOf(trip) : null;
  const pickup = b.pickupPoint ? { id: b.pickupPoint.id, label: b.pickupPoint.label, lat: b.pickupPoint.lat, lng: b.pickupPoint.lng, offsetMinutes: b.pickupPoint.offsetMinutes } : leg?.pickups?.[0] || null;
  return {
    id: b.id, tripId: b.tripId, reference: b.reference, status: b.status, currency: b.currency, seatPrice: Number(b.seatPrice), serviceFee: Number(b.serviceFee), total: Number(b.total),
    dropOff: b.stop ? { id: b.stop.id, label: b.stop.label } : (leg ? { id: null, label: leg.to.label } : null),
    paidByCompany: !!b.companyId,
    bundleId: b.bundleId || null, ratedByMe: b.ratingByCommuter ?? null, cancelFee: b.cancelFee === null || b.cancelFee === undefined ? null : Number(b.cancelFee), createdAt: b.createdAt, boardedAt: b.boardedAt,
    ...(withCode && LIVE.includes(b.status) && b.status === 'HELD' && { boardingCode: boardingCode(b.id) }),
    trip: trip && { id: trip.id, direction: trip.direction, departAt: trip.departAt, status: trip.status, from: leg?.from, to: leg?.to,
      host: trip.host?.user ? { firstName: trip.host.user.firstName, initial: (trip.host.user.lastName || '').slice(0, 1).toUpperCase() } : undefined,
      vehicle: trip.route?.vehicle ? { make: trip.route.vehicle.make, model: trip.route.vehicle.model, colour: trip.route.vehicle.colour, plate: trip.route.vehicle.plate } : undefined },
    pickup,
  };
};

/**
 * Booking is split in two so several seats can be booked together (round trip, weekly pass) in ONE transaction:
 *   prepareLeg  - every check and the price (no writes)
 *   commitLeg   - inside a transaction: claim the seat, create the booking, take the money and post the ledger
 * If anything fails the whole transaction rolls back, so a rider is never charged without a seat or given a seat without paying.
 */
const prepareLeg = async (prisma, user, tripId, { pickupPointId, stopId, company } = {}, { settings, now }) => {
  const me = await prisma.user.findUnique({ where: { id: user.id }, select: { id: true, phoneVerifiedAt: true, isSuspended: true, countryCode: true, firstName: true, womenStatus: true } });
  if (!me || me.isSuspended) throw err('Your account cannot book right now.', 403, 'TAG_NOT_ALLOWED');
  if (!me.phoneVerifiedAt) throw err('Verify your phone number to book a seat.', 403, 'TAG_PHONE_REQUIRED');
  const trip = await prisma.tagTrip.findUnique({ where: { id: tripId }, include: { route: { include: { pickupPoints: true, stops: true } }, host: true } });
  if (!trip || trip.route.countryCode !== (me.countryCode || 'NG')) throw err('Trip not found.', 404, 'TAG_NOT_FOUND');
  if (trip.host.userId === me.id) throw err('You cannot book your own trip.', 403, 'TAG_OWN_TRIP');
  if (trip.route.womenOnly === true && me.womenStatus !== 'VERIFIED') throw err('This route is for verified women riders only. Verify yourself in Tag along to book it.', 403, 'TAG_WOMEN_ONLY');
  if (trip.route.status !== 'ACTIVE' || trip.host.status !== 'APPROVED' || !['SCHEDULED', 'FULL'].includes(trip.status)) throw err('This trip is no longer available.', 409, 'TAG_TRIP_CLOSED');
  const { values } = await settings.getEffectiveSettings(trip.route.countryCode);
  if (values.tag_bookings_paused === true) throw err('New Tag Along bookings are paused for a short while. Please try again later.', 503, 'TAG_PAUSED');
  await require('./tagTerms.service').requireAccepted(prisma, me.id, 'RIDER', values);
  if (new Date(trip.departAt).getTime() - now.getTime() < Number(values.tag_booking_cutoff_minutes || 0) * 60000) throw err('Booking for this trip has closed.', 409, 'TAG_BOOKING_CLOSED');
  if (trip.seatsTaken >= trip.seats) throw err('This trip is full. Join the waitlist and we will tell you if a seat opens.', 409, 'TAG_TRIP_FULL');

  let pickupId = null;
  if (trip.direction === 'OUTBOUND') {
    pickupId = pickupPointId || trip.route.pickupPoints[0]?.id || null;
    if (!trip.route.pickupPoints.some((p) => p.id === pickupId)) throw err('Choose one of the pickup points.', 400, 'TAG_BAD_PICKUP');
  }
  let stop = null; let seatPrice = trip.seatPrice;
  if (stopId) {
    stop = trip.direction === 'OUTBOUND' ? (trip.route.stops || []).find((x) => x.id === stopId) : null;
    if (!stop) throw err('Choose one of the drop-off stops on this route.', 400, 'TAG_BAD_STOP');
    seatPrice = pricing.round(Number(trip.seatPrice) * Number(stop.priceFraction), trip.currency);
  }
  const q = pricing.quoteSeat({ seatPrice, feePercent: trip.feePercent, commissionPercent: Number(values.tag_host_commission_percent || 0), currency: trip.currency });
  const ev = company && company.payer === 'ORGANIZATION' ? await require('./tagCompany.service').evaluate(me.id, q.total, { purpose: company.purpose, purposeCategory: company.purposeCategory, approvalId: company.approvalId, now }) : null;
  return { me, trip, values, pickupId, stop, q, ev };
};

const commitLeg = async (tx, leg, { walletOps, bundleId = null, neededTotal = null }) => {
  const { me, trip, pickupId, stop, q, ev } = leg;
  const tripId = trip.id;
  const bookingId = crypto.randomUUID();
  const code = boardingCode(bookingId);
  const dup = await tx.tagBooking.findFirst({ where: { tripId, commuterId: me.id, status: { in: LIVE } }, select: { id: true } });
  if (dup) throw err('You already have a seat on this trip.', 409, 'TAG_ALREADY_BOOKED');
  const seat = await tx.tagTrip.updateMany({ where: { id: tripId, status: 'SCHEDULED', seatsTaken: { lt: trip.seats } }, data: { seatsTaken: { increment: 1 } } });
  if (seat.count !== 1) throw err('This trip just filled up. Join the waitlist and we will tell you if a seat opens.', 409, 'TAG_TRIP_FULL');
  await tx.tagTrip.updateMany({ where: { id: tripId, status: 'SCHEDULED', seatsTaken: { gte: trip.seats } }, data: { status: 'FULL' } });
  const created = await tx.tagBooking.create({
    data: { id: bookingId, reference: newReference(), tripId, commuterId: me.id, pickupPointId: pickupId, ...(stop && { stopId: stop.id }), status: 'HELD', seatPrice: q.seatPrice, serviceFee: q.serviceFee, total: q.total, hostCommission: q.hostCommission, currency: trip.currency, boardingCodeHash: codeHash(code, bookingId), ...(bundleId && { bundleId }) },
    include: { pickupPoint: true, stop: true },
  });
  if (ev) {
    await require('./tagCompany.service').charge(tx, ev, { booking: created, tripId, total: q.total, currency: trip.currency, actorId: me.id });
  } else try {
    await walletOps.debitWallet(tx, { userId: me.id }, q.total, { refType: 'TAG_BOOKING', refId: bookingId, memo: `Tag Along seat ${created.reference}`, actor: me.id, currency: trip.currency, counter: escrowAccount(tripId), idempotencyKey: `tag-book:${bookingId}` });
  } catch (e) {
    if (e instanceof AppError && /Insufficient/.test(e.message)) throw err('Your wallet balance is not enough. Top up and try again.', 402, 'TAG_INSUFFICIENT_FUNDS', { needed: neededTotal ?? q.total });
    throw e;
  }
  const wallet = ev ? null : await tx.wallet.findUnique({ where: { userId: me.id }, select: { id: true } });
  if (wallet) await tx.walletTransaction.create({ data: { walletId: wallet.id, type: 'DEBIT', amount: q.total, description: `Tag Along seat ${created.reference}`, status: 'COMPLETED', reference: `TAGBOOK-${bookingId}` } });
  await tx.tagTripEvent.create({ data: { tripId, bookingId, type: 'BOOKED', actorId: me.id, payload: { total: q.total, ...(bundleId && { bundleId }) } } });
  await tx.tagWaitlist.deleteMany({ where: { tripId, userId: me.id } });
  return { booking: created, code };
};

const afterBooked = (notify, leg, booking, code) => {
  if (!notify) return;
  const { me, trip } = leg;
  notify({ userId: trip.host.userId, title: 'New rider', message: `${me.firstName} booked a seat for ${new Date(trip.departAt).toLocaleDateString()}.`, type: 'TAG_BOOKING', data: { tripId: trip.id, bookingId: booking.id } }).catch(() => {});
  if (code) notify({ userId: me.id, title: 'Seat booked', message: `Your seat ${booking.reference} is confirmed. Your boarding code is ${code}.`, type: 'TAG_BOOKING', data: { tripId: trip.id, bookingId: booking.id } }).catch(() => {});
};

const book = async (prisma, user, tripId, { pickupPointId, stopId, company } = {}, { settings = require('../countrySettings.service'), walletOps = require('../walletOps'), notify, now = new Date() } = {}) => {
  const leg = await prepareLeg(prisma, user, tripId, { pickupPointId, stopId, company }, { settings, now });
  let out;
  try {
    out = await prisma.$transaction((tx) => commitLeg(tx, leg, { walletOps }));
  } catch (e) {
    if (e?.code === 'P2002') throw err('You already have a seat on this trip.', 409, 'TAG_ALREADY_BOOKED');   // the one-live-booking unique index
    throw e;
  }
  afterBooked(notify, leg, out.booking, out.code);
  const full = await prisma.tagBooking.findUnique({ where: { id: out.booking.id }, include: { pickupPoint: true, stop: true, trip: { include: TRIP_INCLUDE } } });
  return bookingView(full || out.booking, { withCode: true });
};

const joinWaitlist = async (prisma, user, tripId, { now = new Date() } = {}) => {
  const trip = await prisma.tagTrip.findUnique({ where: { id: tripId }, include: { host: true, route: true } });
  if (!trip || trip.route.countryCode !== (user.countryCode || 'NG')) throw err('Trip not found.', 404, 'TAG_NOT_FOUND');
  if (trip.host.userId === user.id) throw err('You cannot book your own trip.', 403, 'TAG_OWN_TRIP');
  if (trip.status !== 'FULL' || new Date(trip.departAt) <= now) throw err('Seats are available, or the trip is closed.', 409, 'TAG_WAITLIST_NA');
  if (await prisma.tagBooking.findFirst({ where: { tripId, commuterId: user.id, status: { in: LIVE } }, select: { id: true } })) throw err('You already have a seat on this trip.', 409, 'TAG_ALREADY_BOOKED');
  await prisma.tagWaitlist.upsert({ where: { tripId_userId: { tripId, userId: user.id } }, create: { tripId, userId: user.id }, update: {} });
  return { onWaitlist: true };
};
const leaveWaitlist = async (prisma, user, tripId) => { await prisma.tagWaitlist.deleteMany({ where: { tripId, userId: user.id } }); return { onWaitlist: false }; };

const myBookings = async (prisma, user, scope = 'upcoming', { now = new Date() } = {}) => {
  const upcoming = scope !== 'past';
  const rows = await prisma.tagBooking.findMany({
    where: { commuterId: user.id, ...(upcoming ? { status: { in: LIVE }, trip: { status: { in: ['SCHEDULED', 'FULL', 'EN_ROUTE', 'IN_PROGRESS'] } } } : { OR: [{ status: { notIn: LIVE } }, { trip: { status: { in: ['COMPLETED', 'CANCELLED'] } } }] }) },
    orderBy: { createdAt: 'desc' }, take: 50, include: { pickupPoint: true, stop: true, trip: { include: TRIP_INCLUDE } },
  });
  const list = rows.map((b) => bookingView(b, { withCode: upcoming }));
  list.sort((a, b) => (upcoming ? 1 : -1) * (new Date(a.trip.departAt) - new Date(b.trip.departAt)));
  return list;
};

const bookingDetail = async (prisma, user, id) => {
  const b = await prisma.tagBooking.findUnique({ where: { id }, include: { pickupPoint: true, stop: true, trip: { include: TRIP_INCLUDE } } });
  if (!b || b.commuterId !== user.id) throw err('Booking not found.', 404, 'TAG_NOT_FOUND');
  return bookingView(b, { withCode: true });
};

module.exports = { search, detail, book, prepareLeg, commitLeg, afterBooked, TRIP_INCLUDE, joinWaitlist, leaveWaitlist, myBookings, bookingDetail, boardingCode, codeHash, escrowAccount, legOf, tripView, bookingView, LIVE };
