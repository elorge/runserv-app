// backend/src/services/radar.service.js
//
// Who may see which waiting ride request, and what a driver is told about the rider.
//   * A request is only offered to drivers within a radius of the pickup (default 10 km, admin-settable 2 to 30). A request sent to one
//     named driver is always shown to that driver, wherever they are.
//   * The rider's phone number and last name are never part of what a driver is sent before accepting: first name and last INITIAL only.
//   * The list is sorted nearest first and carries the pickup distance and time.
//   * Reveal rings: a new request is shown first to the 5 nearest drivers, after 15 s to the 10 nearest, after 30 s to every driver in range.
//     The same rings drive the live alert (scheduleReveal) and the waiting list, so what a driver sees on either is the same.
// Used by the driver's "waiting requests" list and by the live broadcast of a new request.
'use strict';
const prisma = require('../lib/prisma');
const { calculateDistance } = require('../utils/helpers');
const settings = require('./featureSettings');
const tracking = require('./tracking.service');
const { targetedDriverId } = require('./rideDispatch.service');

const KEY = 'radar.config';
const DEFAULT_RADIUS_KM = 10;
const LIMIT = 20;
// [seconds since the request, how many nearest drivers may see it (null = everyone in range)]
const RINGS = [[0, 5], [15, 10], [30, null]];
const ringSize = (ageSec) => { let n = RINGS[0][1]; for (const [t, size] of RINGS) if (ageSec >= t) n = size; return n; };
exports.ringSize = ringSize;
exports.RINGS = RINGS;
const SPEED_KM_PER_MIN = 0.5;            // same pickup-time convention as the rider's Nearby Drivers list

exports.KEY = KEY;
exports.radiusKm = async () => {
  const saved = (await settings.read(KEY)).radiusKm;
  const env = Number(process.env.RADAR_RADIUS_KM);
  return settings.clampNum(saved ?? (Number.isFinite(env) && env > 0 ? env : DEFAULT_RADIUS_KM), 2, 30, DEFAULT_RADIUS_KM);
};

/** Degrees of latitude/longitude that cover `km` around `lat` (a cheap box to narrow the database lookup). */
const box = (lat, km) => {
  const dLat = km / 111.32;
  const dLng = km / (111.32 * Math.max(0.01, Math.cos((lat * Math.PI) / 180)));
  return { dLat, dLng };
};

/** Compass direction from point 1 to point 2 in whole degrees (0 = north, 90 = east). */
const bearingDeg = (lat1, lng1, lat2, lng2) => {
  const rad = (x) => (x * Math.PI) / 180;
  const y = Math.sin(rad(lng2 - lng1)) * Math.cos(rad(lat2));
  const x = Math.cos(rad(lat1)) * Math.sin(rad(lat2)) - Math.sin(rad(lat1)) * Math.cos(rad(lat2)) * Math.cos(rad(lng2 - lng1));
  return Math.round(((Math.atan2(y, x) * 180) / Math.PI + 360) % 360);
};
exports.bearingDeg = bearingDeg;

/** What a driver may know about a rider before accepting. */
exports.publicRider = (c) => ({
  firstName: c?.firstName ?? '',
  lastName: c?.lastName ? `${String(c.lastName).trim().charAt(0).toUpperCase()}.` : '',   // "Okafor" -> "O."
  profileImage: c?.profileImage ?? null,
});

/** Requests this driver may see, nearest first. */
exports.nearbyRequests = async ({ driverId, lat, lng }) => {
  const radius = await exports.radiusKm();
  const { dLat, dLng } = box(lat, radius);
  const rides = await prisma.ride.findMany({
    where: {
      status: 'REQUESTED',
      customerId: { not: driverId },
      OR: [
        { notes: null },
        { NOT: { notes: { startsWith: 'TARGETED:' } } },
        { notes: { startsWith: `TARGETED:${driverId}` } },
      ],
    },
    include: { customer: { select: { firstName: true, lastName: true, profileImage: true } } },   // no phone
    take: 200,
    orderBy: { requestedAt: 'desc' },
  });
  const rankCache = new Map();   // pickup -> ids of the drivers allowed to see it at each ring size, computed once per pickup
  const visibleByRing = async (r, ageSec) => {
    const size = ringSize(ageSec);
    if (size === null) return true;
    const k = `${r.pickupLat},${r.pickupLng}`;
    if (!rankCache.has(k)) rankCache.set(k, exports.driversNear(r.pickupLat, r.pickupLng).catch(() => null));
    const ranked = await rankCache.get(k);
    if (!ranked) return true;                      // lookup failed: do not hide a request because of our own problem
    return ranked.slice(0, size).some((x) => x.userId === driverId);
  };
  const now = Date.now();
  const inRing = new Set();
  for (const r of rides) {
    if (targetedDriverId(r.notes) === driverId) { inRing.add(r.id); continue; }
    const d0 = calculateDistance(lat, lng, r.pickupLat, r.pickupLng);
    if (d0 > radius) continue;
    if (await visibleByRing(r, (now - new Date(r.requestedAt).getTime()) / 1000)) inRing.add(r.id);
  }
  return rides
    .filter((r) => inRing.has(r.id))
    .map((r) => {
      const targeted = targetedDriverId(r.notes) === driverId;
      const d = calculateDistance(lat, lng, r.pickupLat, r.pickupLng);
      return { r, targeted, d };
    })
    .filter(({ r, targeted, d }) => targeted || (Math.abs(r.pickupLat - lat) <= dLat && Math.abs(r.pickupLng - lng) <= dLng && d <= radius))
    .sort((a, b) => (Number(b.targeted) - Number(a.targeted)) || (a.d - b.d) || (new Date(b.r.requestedAt) - new Date(a.r.requestedAt)))
    .slice(0, LIMIT)
    .map(({ r, targeted, d }) => ({
      ...exports.publicRide(r),
      customer: exports.publicRider(r.customer),
      targeted,
      pickupDistanceKm: Math.round(d * 100) / 100,
      pickupBearingDeg: bearingDeg(lat, lng, r.pickupLat, r.pickupLng),   // for the radar picture: which way the pickup is from the driver
      pickupEtaMin: Math.max(1, Math.ceil(d / SPEED_KM_PER_MIN)),
    }));
};

/** Eligible drivers near a pickup, nearest first: [{ userId, d }] (online, approved, consented, fresh position, not on a trip, within the radius). */
exports.driversNear = async (lat, lng) => {
  const radius = await exports.radiusKm();
  const { dLat, dLng } = box(lat, radius);
  const rows = await prisma.driverProfile.findMany({
    where: {
      ...tracking.nearbyWhere(),
      ...tracking.notOnTripWhere('DRIVER'),
      currentLat: { gte: lat - dLat, lte: lat + dLat },
      currentLng: { gte: lng - dLng, lte: lng + dLng },
    },
    select: { userId: true, currentLat: true, currentLng: true, vehicleType: true },
  });
  return rows.map((p) => ({ userId: p.userId, d: calculateDistance(lat, lng, p.currentLat, p.currentLng), lat: p.currentLat, lng: p.currentLng, vehicleType: p.vehicleType })).filter((x) => x.d <= radius).sort((a, b) => a.d - b.d);
};

/** User ids of drivers who may be told about a new request at (lat, lng): online, approved, location-consented, fresh position, not on a trip, within the radius. */
exports.driverIdsNear = async (lat, lng) => (await exports.driversNear(lat, lng)).map((x) => x.userId);

/**
 * Tell drivers about a new request ring by ring: the 5 nearest now, the next ones at 15 s, everyone in range at 30 s.
 * Each later ring first checks the ride is still waiting. Also tells the rider how the search is going ("ride:search_progress").
 * If the nearby lookup fails the old everyone-online broadcast is used. Timers are lost on a restart; the drivers' waiting list uses
 * the same rings by the request's age, so nothing is missed.
 */
exports.scheduleReveal = async ({ io, event, data, origin, rideId, customerId, isStillWaiting }) => {
  if (!io) return { mode: 'none' };
  const lat = Number(origin?.lat), lng = Number(origin?.lng);
  const progress = (step, notified, total) => customerId && io.to(`user:${customerId}`).emit('ride:search_progress', { rideId, step, notified, total });
  let ranked;
  try { ranked = Number.isFinite(lat) && Number.isFinite(lng) ? await exports.driversNear(lat, lng) : null; } catch { ranked = null; }
  if (!ranked) { io.to('drivers:online').emit(event, data); return { mode: 'all' }; }
  const told = new Set();
  const tell = (upTo) => {
    const slice = upTo === null ? ranked : ranked.slice(0, upTo);
    slice.forEach((x) => { if (!told.has(x.userId)) { told.add(x.userId); io.to(`user:${x.userId}`).emit(event, data); } });
  };
  RINGS.forEach(([sec, size], i) => {
    const run = async () => {
      if (i > 0 && isStillWaiting && !(await isStillWaiting().catch(() => true))) return;
      tell(size); progress(i + 1, told.size, ranked.length);
    };
    if (sec === 0) run(); else setTimeout(run, sec * 1000).unref?.();
  });
  return { mode: 'rings', count: ranked.length };
};

/**
 * The light "drivers around you" picture for the rider's map: no names, no ids, no prices, no earnings.
 * Each car is an approximate position (about 110 m), its vehicle type and minutes to the pickup. Nearest first, at most 40.
 */
exports.driversAround = async ({ lat, lng, vehicleType }) => {
  const tracking_ = require('./tracking.service');
  const wanted = vehicleType ? String(vehicleType).toUpperCase() : null;
  const all = (await exports.driversNear(lat, lng)).filter((x) => !wanted || String(x.vehicleType).toUpperCase() === wanted);
  return {
    radiusKm: await exports.radiusKm(),
    count: all.length,
    nearestEtaMin: all.length ? Math.max(1, Math.ceil(all[0].d / SPEED_KM_PER_MIN)) : null,
    drivers: all.slice(0, 40).map((x) => ({
      lat: tracking_.approx(x.lat), lng: tracking_.approx(x.lng), vehicleType: x.vehicleType,
      etaMin: Math.max(1, Math.ceil(x.d / SPEED_KM_PER_MIN)),
    })),
  };
};

/**
 * The courier's waiting parcels: same rules as rides (within the radius, nearest first, no phone, last initial only, pickup distance,
 * minutes and compass bearing for the radar) but without reveal rings. Max 20.
 */
/** What a courier may see about a parcel BEFORE accepting: no phone numbers, recipient details, hand-over code data, notes or ids of the sender. */
const PRIVATE_DELIVERY_FIELDS = ['pickupContact', 'dropoffContact', 'recipientName', 'recipientEmail', 'recipientSignature', 'notes', 'customerId', 'companyId',
  'podCodeHash', 'podCodeNonce', 'podCodeVersion', 'podCodeExpiresAt', 'podCodeRotatedAt', 'podNotifyReservedAt', 'podCodeAttempts', 'podVerifiedAt', 'podMethod', 'podPhotoUrl',
  'packageValue', 'deliveryImageUrl', 'promoCode', 'pickupSource', 'pickupAccuracyM', 'pickupCapturedAt'];
/** A ride as a driver sees it before accepting: no rider id, company id, promo code or internal notes (notes carry dispatch markers). */
exports.publicRide = (r) => { const o = { ...r }; for (const k of ['customerId', 'companyId', 'promoCode', 'notes', 'pickupSource', 'pickupAccuracyM', 'pickupCapturedAt']) delete o[k]; return o; };
exports.publicDelivery = (d) => { const o = { ...d }; for (const k of PRIVATE_DELIVERY_FIELDS) delete o[k]; return o; };

exports.nearbyDeliveries = async ({ partnerId, lat, lng }) => {
  const radius = await exports.radiusKm();
  const { dLat, dLng } = box(lat, radius);
  const rows = await prisma.delivery.findMany({
    where: {
      status: 'PENDING', customerId: { not: partnerId },
      pickupLat: { gte: lat - dLat, lte: lat + dLat }, pickupLng: { gte: lng - dLng, lte: lng + dLng },
    },
    include: { customer: { select: { firstName: true, lastName: true, profileImage: true } } },
    orderBy: { requestedAt: 'desc' },
    take: 100,
  });
  return rows
    .map((d) => {
      const km = calculateDistance(lat, lng, d.pickupLat, d.pickupLng);
      return { ...exports.publicDelivery(d), customer: exports.publicRider(d.customer), pickupDistanceKm: Math.round(km * 100) / 100, pickupEtaMin: Math.max(1, Math.ceil(km / SPEED_KM_PER_MIN)), pickupBearingDeg: bearingDeg(lat, lng, d.pickupLat, d.pickupLng) };
    })
    .filter((d) => d.pickupDistanceKm <= radius)
    .sort((a, b) => a.pickupDistanceKm - b.pickupDistanceKm || new Date(b.requestedAt) - new Date(a.requestedAt))
    .slice(0, LIMIT);
};
