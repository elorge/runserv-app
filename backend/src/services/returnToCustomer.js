// Staff "Return to customer": closes a driver or courier application that was never approved and turns the account back into a
// customer account. Narrow on purpose: any trace of real activity (trips, money, fleet links, suspension) blocks it.
'use strict';
const prisma = require('../lib/prisma');

const EARNER_ROLES = ['DRIVER', 'DELIVERY_PARTNER'];

/** Pure: turns the facts about an account into the list of reasons it cannot be returned (empty = allowed). */
function blockers(f) {
  const out = [];
  if (!f.user) return [{ code: 'NOT_FOUND', message: 'Account not found.' }];
  if (!EARNER_ROLES.includes(f.user.role)) out.push({ code: 'NOT_EARNER', message: 'Only driver and courier accounts can be returned to customer.' });
  if (f.profile?.isApproved || f.profile?.approvedAt) out.push({ code: 'EVER_APPROVED', message: 'This person is or was approved. Role changes for approved drivers and couriers are handled by hand.' });
  if (f.user.isSuspended) out.push({ code: 'SUSPENDED', message: 'The account is suspended. Resolve the suspension first.' });
  if (f.rides > 0 || f.deliveries > 0) out.push({ code: 'HAS_TRIPS', message: 'The account has rides or deliveries on record.' });
  if (f.commissionRows > 0 || f.fleetTrips > 0) out.push({ code: 'HAS_EARNINGS', message: 'The account has earnings or fleet trips on record.' });
  if (Number(f.walletBalance || 0) !== 0) out.push({ code: 'HAS_BALANCE', message: 'The wallet has a balance. Clear it before returning the account.' });
  if (f.openPayouts > 0) out.push({ code: 'OPEN_PAYOUT', message: 'There is a payout still pending or processing.' });
  if (f.activeAssignments > 0 || f.scheduledShifts > 0) out.push({ code: 'FLEET_LINK', message: 'The person is assigned to a fleet vehicle or has scheduled shifts. End those first.' });
  if (f.fleetMemberships > 0) out.push({ code: 'FLEET_MEMBER', message: 'The person belongs to a fleet partner account.' });
  return out;
}

async function loadFacts(userId, db = prisma) {
  const user = await db.user.findUnique({ where: { id: userId }, select: { id: true, role: true, isSuspended: true, countryCode: true, email: true } });
  if (!user) return { user: null };
  const [driver, courier, rides, deliveries, commissionRows, fleetTrips, wallet, openPayouts, activeAssignments, scheduledShifts, fleetMemberships] = await Promise.all([
    db.driverProfile.findUnique({ where: { userId } }),
    db.deliveryPartnerProfile.findUnique({ where: { userId } }),
    db.ride.count({ where: { driverId: userId } }),
    db.delivery.count({ where: { partnerId: userId } }),
    db.commissionLedger.count({ where: { earnerUserId: userId } }),
    db.fleetTrip.count({ where: { driverUserId: userId } }),
    db.wallet.findUnique({ where: { userId }, select: { balance: true } }),
    db.payout.count({ where: { userId, status: { in: ['PENDING', 'PROCESSING'] } } }),
    db.fleetDriverAssignment.count({ where: { driverUserId: userId, status: 'ACTIVE' } }),
    db.fleetShift.count({ where: { driverUserId: userId, status: 'SCHEDULED', endsAt: { gt: new Date() } } }),
    db.fleetPartnerUser.count({ where: { userId, isActive: true } }),
  ]);
  return { user, profile: driver || courier || null, profileKind: driver ? 'driver' : courier ? 'courier' : null, rides, deliveries, commissionRows, fleetTrips, walletBalance: wallet?.balance ?? 0, openPayouts, activeAssignments, scheduledShifts, fleetMemberships };
}

/** Closes the application. Re-checks inside the transaction's view of the data; the role write is conditional on the current role. */
async function returnToCustomer({ userId, actor, reason, req }) {
  const { AppError } = require('../middleware/errorHandler');
  const { logActivity } = require('../utils/auditLog');
  const f = await loadFacts(userId);
  const why = blockers(f);
  if (why.length) throw Object.assign(new AppError(why[0].message, 409), { code: 'RETURN_BLOCKED', reasons: why });

  // Keep what was on file: staff can restore it by hand if this was a mistake. Files in storage are not touched.
  const snapshot = f.profile ? JSON.parse(JSON.stringify(f.profile)) : null;
  await prisma.$transaction(async (tx) => {
    if (f.profileKind === 'driver') await tx.driverProfile.deleteMany({ where: { userId } });
    if (f.profileKind === 'courier') await tx.deliveryPartnerProfile.deleteMany({ where: { userId } });
    const r = await tx.user.updateMany({ where: { id: userId, role: f.user.role }, data: { role: 'CUSTOMER' } });
    // Throwing here rolls the profile removal back too, so a lost race never leaves a customer without their details or vice versa.
    if (r.count !== 1) throw Object.assign(new AppError('The account changed just now. Please reload and try again.', 409), { code: 'CONFLICT' });
    return r;
  });

  await logActivity({ userId: actor.id, action: 'application_returned_to_customer', entityType: 'User', entityId: userId, details: { from: f.user.role, reason, profileKind: f.profileKind, snapshot }, req });
  try {
    await require('./notification.service').notify({
      userId, type: 'application_closed', title: 'Your application was closed',
      message: 'Your driver or courier application was closed. You can apply again from the Runserv app, or apply for a fleet partner account.',
      data: { role: 'CUSTOMER' },
    });
  } catch { /* the change stands even if the notice cannot be sent */ }
  return { role: 'CUSTOMER', from: f.user.role };
}

module.exports = { blockers, loadFacts, returnToCustomer, EARNER_ROLES };
