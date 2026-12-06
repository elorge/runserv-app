// backend/src/services/fleetEarnings.js
//
// WHO IS PAID FOR A FLEET TRIP? (one rule, one place)
//
//   A trip done by a driver/courier who has an ACTIVE fleet assignment is paid to the FLEET, once, through the
//   FleetTrip -> settlement statement (fare - Runserv commission at the fleet's own rate; see fleet.service.js).
//   The person driving is NOT also credited in their own Runserv wallet for that trip.
//
// Before this module every completion path credited the driver's wallet with the normal driver earnings AND recorded a
// FleetTrip for the fleet, so a wallet-paid fare was paid out twice. Every place that credits an earner now asks
// routeEarnings() first, and the answer is carried into the FleetTrip (fleetAssignmentId in the outbox payload) so the
// two sides of the decision can never disagree, even if the assignment ends a moment after the trip completes.
//
// To change the commercial model (e.g. pay drivers directly and the fleet only its share) change it HERE and in
// recordFleetTrip, not in the individual controllers.
'use strict';

const prisma = require('../lib/prisma');

const NOT_FLEET = Object.freeze({ toFleet: false, fleetAssignmentId: null, fleetPartnerId: null });

/** The earner's ACTIVE fleet assignment, or null. `db` is a Prisma client or a transaction client. */
const activeAssignment = (db, driverUserId) => (driverUserId
  ? db.fleetDriverAssignment.findFirst({ where: { driverUserId, status: 'ACTIVE' }, select: { id: true, fleetPartnerId: true, vehicleId: true } })
  : Promise.resolve(null));

/**
 * Decide, at the moment a trip completes, where the earnings go.
 * @returns {Promise<{toFleet:boolean, fleetAssignmentId:string|null, fleetPartnerId:string|null}>}
 */
const routeEarnings = async (db, driverUserId) => {
  const a = await activeAssignment(db, driverUserId);
  return a ? { toFleet: true, fleetAssignmentId: a.id, fleetPartnerId: a.fleetPartnerId } : NOT_FLEET;
};

/**
 * Was this completed ride/delivery a fleet trip? True when a FleetTrip exists, or when the completion decision was
 * recorded in the trip's outbox event but the FleetTrip has not been written yet (the worker may still be retrying).
 * Used by money paths that run AFTER completion (company-billing payouts).
 */
const isFleetTrip = async (db, { rideId = null, deliveryId = null } = {}) => {
  if (!rideId && !deliveryId) return false;
  const ft = await db.fleetTrip.findFirst({ where: rideId ? { rideId } : { deliveryId }, select: { id: true } });
  if (ft) return true;
  const ev = await db.outboxEvent.findUnique({
    where: { type_aggregateType_aggregateId: { type: 'TRIP_COMPLETED', aggregateType: rideId ? 'RIDE' : 'DELIVERY', aggregateId: rideId || deliveryId } },
    select: { payload: true },
  });
  return !!(ev && ev.payload && ev.payload.fleetAssignmentId);
};

/** Ids (from a list of ride ids) that were fleet trips. Used to label earnings screens. */
const fleetTripIds = async (db, { rideIds = [], deliveryIds = [] } = {}) => {
  const or = [];
  if (rideIds.length) or.push({ rideId: { in: rideIds } });
  if (deliveryIds.length) or.push({ deliveryId: { in: deliveryIds } });
  if (!or.length) return new Set();
  const rows = await db.fleetTrip.findMany({ where: { OR: or }, select: { rideId: true, deliveryId: true } });
  return new Set(rows.map((r) => r.rideId || r.deliveryId));
};

module.exports = { NOT_FLEET, activeAssignment, routeEarnings, isFleetTrip, fleetTripIds };
