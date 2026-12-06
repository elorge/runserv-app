// Regression guard: every place that credits a driver's wallet with trip earnings must first ask fleetEarnings (a fleet trip is paid to
// the fleet once, through its settlement). Adding a new earnings credit without the check re-opens the double payment.
const fs = require('fs');
const path = require('path');
const read = (f) => fs.readFileSync(path.join(__dirname, '..', 'src', f), 'utf8');

const EARNING_REFS = ['RIDE_EARNING', 'DELIVERY_EARNING', 'TRIP_EARNING'];

describe('driver earnings credits are fleet-guarded', () => {
  test.each([
    ['controllers/ride.controller.js', 'earn.toFleet'],
    ['controllers/delivery.controller.js', 'earn.toFleet'],
    ['controllers/payment.controller.js', 'earnerIsFleet'],
  ])('%s: each earnings credit sits behind %s', (file, guard) => {
    const lines = read(file).split('\n');
    const credits = lines.map((l, i) => ({ l, i })).filter(({ l }) => /creditWallet\(/.test(l) && EARNING_REFS.some((r) => l.includes(`refType: '${r}'`)));
    expect(credits.length).toBeGreaterThan(0);
    for (const { l, i } of credits) {
      // the guard is on the credit line itself or on one of the few lines above it (the enclosing `if`)
      const window = lines.slice(Math.max(0, i - 6), i + 1).join('\n');
      expect(window.includes(guard)).toBe(true);
    }
  });

  test('company-billing payouts skip fleet trips (earnerUserId is cleared in finalizeTrip)', () => {
    const src = read('services/corporate.service.js');
    expect(src).toMatch(/isFleetTrip\(prisma, \{ rideId, deliveryId \}\)\) earnerUserId = null/);
  });

  test('completion records the routing decision in the outbox payload', () => {
    for (const f of ['controllers/ride.controller.js', 'controllers/delivery.controller.js']) expect(read(f)).toMatch(/fleetAssignmentId: earn\.fleetAssignmentId/);
  });

  test('fleet drivers are exempt from the wallet-float rule (they are not paid into their wallet)', () => {
    expect(read('controllers/ride.controller.js')).toMatch(/!gate\.fleet && walletBalance < requiredBalance/);
    expect(read('controllers/delivery.controller.js')).toMatch(/!gate\.fleet && walletBalance < requiredBalance/);
  });
});
