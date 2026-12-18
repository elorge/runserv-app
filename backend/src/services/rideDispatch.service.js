'use strict';
// Shared by the decline endpoint and the timeout job, so both behave identically.
const prisma = require('../lib/prisma');
const payLater = require('./payLater.service');
const corporateService = require('./corporate.service');
const notificationService = require('./notification.service');

// notes look like  TARGETED:<driverId>  then optionally  |FLOORX:1.2  then  |<rider notes>
const TARGET_RE = /^TARGETED:([^|]+)/;
const targetedDriverId = (notes) => {
  const m = TARGET_RE.exec(String(notes || ''));
  return m ? m[1] : null;
};
/** True when the ride was sent to a driver and that driver is not 'driverId'. */
const isTargetedAtOther = (notes, driverId) => {
  const t = targetedDriverId(notes);
  return !!t && t !== driverId;
};

const REASONS = {
  DRIVER_DECLINED: 'Driver declined the request',
  DRIVER_TIMEOUT:  'Driver did not respond',
  NO_DRIVER_FOUND: 'No driver was available nearby. Please try again.',
};

/**
 * Cancel a REQUESTED ride that was sent to one driver who did not take it.
 * Safe to call twice or from two places: only the call that wins the conditional update does anything.
 * @returns {{released:boolean, driverId?:string, customerId?:string}}
 */
const releaseUnansweredRide = async ({ rideId, reason, io, log = console, allowOpen = false }) => {
  const ride = await prisma.ride.findUnique({ where: { id: rideId } });
  if (!ride || ride.status !== 'REQUESTED') return { released: false };
  const driverId = targetedDriverId(ride.notes);
  if (!driverId && !allowOpen) return { released: false };   // open requests are only handled by the expiry job (allowOpen)

  const claimed = await prisma.ride.updateMany({
    where: { id: rideId, status: 'REQUESTED' },
    data:  { status: 'CANCELLED', cancelledAt: new Date(), cancellationReason: REASONS[reason] },
  });
  if (claimed.count !== 1) return { released: false }; // a driver accepted, or the rider cancelled, first

  // Same clean-up the app already does when a rider switches driver.
  if (ride.payerType === 'ORGANIZATION') await corporateService.cancelTrip({ rideId }).catch(() => {});
  await payLater.releaseForRide(rideId).catch(() => {});

  // Give back a promo use that this request consumed (the next request will consume one again).
  if (ride.promoCode) {
    const now = new Date();
    await prisma.promoCode.updateMany({
      where: {
        code: String(ride.promoCode).toUpperCase(), isActive: true,
        validFrom: { lte: now }, validUntil: { gte: now },
        applicableFor: { in: ['rides', 'both'] }, currentUses: { gt: 0 },
      },
      data: { currentUses: { decrement: 1 } },
    }).catch(() => {});
  }

  // The category the rider chose = the category of the driver they chose, so the list can reopen filtered.
  const profile = driverId
    ? await prisma.driverProfile.findUnique({ where: { userId: driverId }, select: { vehicleType: true } }).catch(() => null)
    : null;

  io?.to(`user:${ride.customerId}`).emit('ride:cancelled', {
    rideId, reason: REASONS[reason], declined: !!driverId, code: reason, vehicleType: profile?.vehicleType ?? null,
  });
  await notificationService.notify({
    userId:  ride.customerId,
    title:   driverId ? 'Driver did not accept' : 'No driver found',
    message: driverId ? 'That driver is unavailable right now. Please choose another driver.' : 'No driver was available nearby. Please try again in a moment.',
    type:    'ride_cancelled',
    data:    { rideId, declined: !!driverId, code: reason },
  }).catch(() => {});

  log.info?.(`[dispatch] ${reason} ride=${rideId} driver=${driverId}`);
  return { released: true, driverId, customerId: ride.customerId };
};

const ACCEPTANCE_WINDOW_DAYS = 90;

/** Pure: share of answered requests the driver took, as a percentage with two decimals; null until there is at least one. */
const acceptancePercent = ({ accepted = 0, declined = 0, timedOut = 0 }) => {
  const answered = accepted + declined + timedOut;
  return answered > 0 ? ((accepted / answered) * 100).toFixed(2) : null;
};

/**
 * Requests that were sent to this driver in the last 90 days and how each ended.
 * Only requests sent to one named driver count: open requests have no "offered to" record, so they are left out.
 * A request the rider cancelled before the driver answered is not counted either way.
 */
const acceptanceFor = async (driverId, db = prisma, now = new Date()) => {
  const where = { notes: { startsWith: `TARGETED:${driverId}` }, createdAt: { gte: new Date(now.getTime() - ACCEPTANCE_WINDOW_DAYS * 86400000) } };
  const [accepted, declined, timedOut] = await Promise.all([
    db.ride.count({ where: { ...where, driverId } }),
    db.ride.count({ where: { ...where, driverId: null, status: 'CANCELLED', cancellationReason: REASONS.DRIVER_DECLINED } }),
    db.ride.count({ where: { ...where, driverId: null, status: 'CANCELLED', cancellationReason: REASONS.DRIVER_TIMEOUT } }),
  ]);
  return { accepted, declined, timedOut, windowDays: ACCEPTANCE_WINDOW_DAYS, rate: acceptancePercent({ accepted, declined, timedOut }) };
};

module.exports = { acceptancePercent, acceptanceFor, ACCEPTANCE_WINDOW_DAYS, targetedDriverId, isTargetedAtOther, releaseUnansweredRide, REASONS };
