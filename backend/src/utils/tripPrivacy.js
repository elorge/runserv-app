// backend/src/utils/tripPrivacy.js
// What the driver (or courier) on the other side of a COMPANY-PAID trip may see.
// They need: that it is company-paid (so they do not collect cash). The company name is shown only if the company switched it on.
// They never need: the business purpose, cost centre, department, staff number or approval. Those stay in the company portal
// and the platform admin audit, which read the corporate trip record directly and are not touched by this.
'use strict';

/** The company name a driver may see: only when that company has switched it on (default OFF), otherwise null = just "Company-paid". */
const nameForDriver = (company) => (company && company.showNameToDrivers === true && company.name ? company.name : null);

const forDriver = (ride) => {
  if (!ride || !ride.corporateTrip) return ride;
  const name = nameForDriver(ride.corporateTrip.company);
  return { ...ride, corporateTrip: { company: name ? { name } : null } };
};
const listForDriver = (rides) => (Array.isArray(rides) ? rides.map(forDriver) : rides);

module.exports = { forDriver, listForDriver, nameForDriver };
