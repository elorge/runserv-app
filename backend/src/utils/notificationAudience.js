'use strict';
// backend/src/utils/notificationAudience.js
//
// One account can have BOTH Runserv apps installed (a driver who also books rides). A push should land in the app
// the message is about, so a ride request or "your driver has arrived" does not open the wrong app.
//
//   'driver'   : about the person's work (they are the driver / courier on the trip)
//   'customer' : about the person as a rider or sender (they booked the trip, cashback, pay later, organisation)
//   'both'     : account-level or money messages (approval, payouts, wallet, security, support). Both apps.
//
// For trip messages the audience is decided by the person's relation to the trip, which is exact: it works for every
// ride/delivery type with no per-type list to maintain. The sender never has to say anything.

const CUSTOMER_ONLY_TYPES = new Set(['cashback_awarded', 'pay_later', 'corporate_status']);

const audienceForType = (type) => (CUSTOMER_ONLY_TYPES.has(String(type || '')) ? 'customer' : 'both');

/** Audience for one notification to one user. Never throws; anything unclear is 'both'. */
const resolveAudience = async (prisma, userId, { type, data } = {}) => {
  const byType = audienceForType(type);
  if (byType !== 'both') return byType;
  try {
    if (data?.rideId) {
      const r = await prisma.ride.findUnique({ where: { id: String(data.rideId) }, select: { customerId: true, driverId: true } });
      if (r?.driverId === userId) return 'driver';
      if (r?.customerId === userId) return 'customer';
    }
    if (data?.deliveryId) {
      const d = await prisma.delivery.findUnique({ where: { id: String(data.deliveryId) }, select: { customerId: true, partnerId: true } });
      if (d?.partnerId === userId) return 'driver';
      if (d?.customerId === userId) return 'customer';
    }
  } catch { /* fall through */ }
  return 'both';
};

/**
 * Which device tokens to use. Only matters when the person has BOTH apps registered. Tokens from older builds (no app
 * recorded) always qualify, and if nothing matches we use every token: a message is never dropped to be tidy.
 */
const pickTokenRows = (rows, audience) => {
  if (audience !== 'driver' && audience !== 'customer') return rows;
  const apps = new Set(rows.map((r) => r.appVariant).filter(Boolean));
  if (apps.size < 2) return rows;
  const preferred = rows.filter((r) => !r.appVariant || r.appVariant === audience);
  return preferred.length ? preferred : rows;
};

module.exports = { audienceForType, resolveAudience, pickTokenRows };
