// backend/src/services/fleetAffiliation.js
//
// "Does this driver work for a fleet, and which?" for the STAFF screens (Users, Drivers, Delivery partners). Staff used to see a fleet
// driver as an ordinary independent driver, so they could not tell that the earnings go to a fleet, whose vehicle was on the road, or
// whom to contact. One batched query per page; never one per row.
'use strict';

const toFleetLabel = (a) => (a ? {
  fleetPartnerId: a.fleetPartnerId,
  fleetName: a.fleetPartner.tradingName || a.fleetPartner.legalName,
  fleetStatus: a.fleetPartner.status,
  fleetVerified: a.fleetPartner.verificationStatus === 'VERIFIED',
  assignmentId: a.id,
  assignedSince: a.startsAt,
  vehicle: a.vehicle ? { id: a.vehicle.id, registrationNumber: a.vehicle.registrationNumber, make: a.vehicle.make, model: a.vehicle.model, colour: a.vehicle.colour ?? null } : null,
} : null);

/** Map userId -> fleet label for users with an ACTIVE assignment. */
const affiliationMap = async (db, userIds) => {
  const ids = [...new Set((userIds || []).filter(Boolean))];
  const out = new Map();
  if (!ids.length) return out;
  const rows = await db.fleetDriverAssignment.findMany({
    where: { driverUserId: { in: ids }, status: 'ACTIVE' },
    select: {
      id: true, driverUserId: true, fleetPartnerId: true, startsAt: true,
      fleetPartner: { select: { legalName: true, tradingName: true, status: true, verificationStatus: true } },
      vehicle: { select: { id: true, registrationNumber: true, make: true, model: true, colour: true } },
    },
  });
  for (const r of rows) out.set(r.driverUserId, toFleetLabel(r));
  return out;
};

/** Returns `rows` each with a `fleetAffiliation` field (null when the person is not on a fleet). `userIdOf(row)` says where the user id is. */
const attachFleet = async (db, rows, userIdOf) => {
  const m = await affiliationMap(db, rows.map(userIdOf));
  return rows.map((r) => ({ ...r, fleetAffiliation: m.get(userIdOf(r)) ?? null }));
};

module.exports = { toFleetLabel, affiliationMap, attachFleet };
