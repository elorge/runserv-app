// backend/src/services/fleetVehicleDisplay.js
//
// WHICH CAR DOES THE RIDER SEE?
//
// A fleet driver drives the fleet's FleetVehicle, not the car on their own DriverProfile. Riders, call lists, guest
// tracking and company trip lists used to read make/model/colour/plate straight from the profile, so a rider could be told
// to look for a car the driver was not in (a safety and trust problem, and it made the car-photo feature show the wrong car).
//
// This module is the ONE place that answers "what vehicle is this person driving?". It OVERLAYS the assigned fleet
// vehicle onto the public profile fields at read time. It deliberately does not copy anything onto the DriverProfile:
// a copy would overwrite the driver's own record, would have to be undone when the assignment ends, and would drift when
// the fleet edits the vehicle.
//
//   live trip / nearby list  -> the driver's ACTIVE assignment (an assignment cannot end or start while a trip is open)
//   finished trip            -> the vehicle on the FleetTrip; if that is not written yet, the active assignment, but only
//                               when it began before the trip (so a past solo trip never shows a car acquired later)
//
// Fleet vehicle photos are not shown by this module's callers: the photo fields on a profile belong to the driver's own car.
'use strict';

const { logger } = require('../utils/logger');

const VEHICLE_SELECT = { id: true, vehicleType: true, subType: true, make: true, model: true, modelYear: true, colour: true, registrationNumber: true, seatingCapacity: true };

/** FleetVehicle -> the public profile field names riders already receive. */
const profileFieldsOf = (v) => ({
  vehicleType: v.vehicleType,
  vehicleMake: v.make,
  vehicleModel: v.model,
  vehicleYear: v.modelYear ?? null,
  vehicleColor: v.colour ?? null,
  vehiclePlate: v.registrationNumber,
  vehicleSubType: v.subType ?? null,
  numberOfSeats: v.seatingCapacity ?? null,
});

/** Photos on a profile show the driver's OWN car, so they are never shown for a fleet vehicle. */
const PHOTO_FIELDS = ['vehiclePhotoExteriorUrl', 'vehiclePhotoInteriorUrl', 'vehicleImageUrl'];

/**
 * Pure. Returns a copy of `profile` showing `vehicle`. Only fields the profile object already carries are replaced, so a
 * narrow public select never gains new fields. No vehicle (or no profile) returns the profile unchanged.
 */
const overlayProfile = (profile, vehicle) => {
  if (!profile || !vehicle) return profile;
  const out = { ...profile };
  const next = profileFieldsOf(vehicle);
  for (const k of Object.keys(next)) if (k in out) out[k] = next[k];
  for (const k of PHOTO_FIELDS) if (k in out) out[k] = null;
  return out;
};

/** Pure. A user object ({ driverProfile } or { deliveryProfile }) showing `vehicle`. */
const overlayUser = (user, vehicle) => {
  if (!user || !vehicle) return user;
  const out = { ...user };
  if (user.driverProfile) out.driverProfile = overlayProfile(user.driverProfile, vehicle);
  if (user.deliveryProfile) out.deliveryProfile = overlayProfile(user.deliveryProfile, vehicle);
  return out;
};

/** Pure. { make, model, color, plate, type } for screens that do not use the profile field names. */
const vehicleSummary = (vehicle) => (vehicle ? { make: vehicle.make, model: vehicle.model, color: vehicle.colour ?? null, plate: vehicle.registrationNumber, type: vehicle.vehicleType } : null);

/** Map userId -> { vehicle, startsAt } for the users that currently have an ACTIVE assignment. One query. */
const activeVehicleMap = async (db, userIds) => {
  const ids = [...new Set((userIds || []).filter(Boolean))];
  const out = new Map();
  if (!ids.length) return out;
  const rows = await db.fleetDriverAssignment.findMany({
    where: { driverUserId: { in: ids }, status: 'ACTIVE' },
    select: { driverUserId: true, startsAt: true, vehicle: { select: VEHICLE_SELECT } },
  });
  for (const r of rows) if (r.vehicle) out.set(r.driverUserId, { vehicle: r.vehicle, startsAt: r.startsAt });
  return out;
};

const keyOf = (t) => (t.rideId ? `ride:${t.rideId}` : `delivery:${t.deliveryId}`);

/**
 * The vehicle used for each trip, for trips of fleet drivers only (a missing key means "use the profile as it is").
 * @param trips [{ driverUserId, rideId?|deliveryId?, tripAt? }]   tripAt: when the trip was requested/accepted (finished trips)
 * @param live  true for trips still open (use the active assignment); false for finished ones (use the FleetTrip)
 * @returns Map<'ride:<id>'|'delivery:<id>', FleetVehicle>
 */
const vehiclesForTrips = async (db, trips, { live = false } = {}) => {
  const out = new Map();
  const list = (trips || []).filter((t) => t && t.driverUserId && (t.rideId || t.deliveryId));
  if (!list.length) return out;
  const active = await activeVehicleMap(db, list.map((t) => t.driverUserId));
  if (live) {
    for (const t of list) { const a = active.get(t.driverUserId); if (a) out.set(keyOf(t), a.vehicle); }
    return out;
  }
  const rideIds = list.filter((t) => t.rideId).map((t) => t.rideId);
  const deliveryIds = list.filter((t) => t.deliveryId).map((t) => t.deliveryId);
  const or = [];
  if (rideIds.length) or.push({ rideId: { in: rideIds } });
  if (deliveryIds.length) or.push({ deliveryId: { in: deliveryIds } });
  const recorded = await db.fleetTrip.findMany({ where: { OR: or }, select: { rideId: true, deliveryId: true, vehicle: { select: VEHICLE_SELECT } } });
  for (const r of recorded) if (r.vehicle) out.set(keyOf(r), r.vehicle);
  for (const t of list) {
    if (out.has(keyOf(t))) continue;
    const a = active.get(t.driverUserId);
    // Not recorded (yet): trust the current assignment only if it began before this trip.
    if (a && t.tripAt && new Date(a.startsAt).getTime() <= new Date(t.tripAt).getTime()) out.set(keyOf(t), a.vehicle);
  }
  return out;
};

/** Vehicle for ONE trip, or null (use the profile). */
const vehicleForTrip = async (db, { driverUserId, rideId = null, deliveryId = null, tripAt = null, live = false }) => {
  const m = await vehiclesForTrips(db, [{ driverUserId, rideId, deliveryId, tripAt }], { live });
  return m.get(keyOf({ rideId, deliveryId })) || null;
};

/**
 * Convenience for a ride/delivery row that was loaded with its driver/partner user: returns the row with the
 * driver/partner showing the right car. `userKey` is 'driver' (rides) or 'partner' (deliveries). Never throws into the caller.
 */
const withTripVehicle = async (db, row, { userKey, kind }) => {
  try {
    if (!row || !row[userKey]) return row;
    const live = kind === 'RIDE' ? ['REQUESTED', 'ACCEPTED', 'ARRIVED', 'IN_PROGRESS'].includes(row.status) : ['PENDING', 'ASSIGNED', 'PICKED_UP', 'IN_TRANSIT'].includes(row.status);
    const v = await vehicleForTrip(db, {
      driverUserId: row[userKey].id,
      rideId: kind === 'RIDE' ? row.id : null,
      deliveryId: kind === 'DELIVERY' ? row.id : null,
      tripAt: row.acceptedAt || row.assignedAt || row.requestedAt || row.createdAt || null,
      live,
    });
    return v ? { ...row, [userKey]: overlayUser(row[userKey], v) } : row;
  } catch (e) {
    logger.warn(`[fleetVehicleDisplay] could not resolve the fleet vehicle for ${kind} ${row && row.id}: ${e.message}`);
    return row; // a display problem must never break the trip screen; the profile is the old behaviour
  }
};

/**
 * Live lists (nearby drivers / couriers). `rows` are profile rows with `userId`; returns the same rows showing the fleet vehicle where
 * one applies. Fleet drivers' own-car photos are dropped.
 */
const overlayProfileRows = async (db, rows, idKey = 'userId') => {
  try {
    const active = await activeVehicleMap(db, (rows || []).map((r) => r[idKey]));
    if (!active.size) return rows;
    return rows.map((r) => { const a = active.get(r[idKey]); return a ? overlayProfile(r, a.vehicle) : r; });
  } catch (e) {
    logger.warn(`[fleetVehicleDisplay] could not resolve fleet vehicles for a nearby list: ${e.message}`);
    return rows;
  }
};

module.exports = { VEHICLE_SELECT, profileFieldsOf, overlayProfile, overlayUser, vehicleSummary, activeVehicleMap, vehiclesForTrips, vehicleForTrip, withTripVehicle, overlayProfileRows };
