'use strict';
// Host earnings: what has been paid to the host's wallet, what is waiting for the payout delay, and what is booked for later.
const pricing = require('./tagPricing');
const { AppError } = require('../../middleware/errorHandler');

const DAY = 86400000;
const num = (v) => (v === null || v === undefined ? 0 : Number(v));
const monday = (d) => { const x = new Date(Date.UTC(d.getUTCFullYear(), d.getUTCMonth(), d.getUTCDate())); const k = (x.getUTCDay() + 6) % 7; return new Date(x.getTime() - k * DAY); };

const earnings = async (prisma, user, { days = 30, now = new Date() } = {}) => {
  const host = await prisma.tagHost.findUnique({ where: { userId: user.id }, select: { id: true, status: true, completedTrips: true, ratingAvg: true, ratingCount: true, strikes: true } });
  if (!host) throw Object.assign(new AppError('You are not a Tag Along host yet.', 404), { code: 'TAG_NOT_HOST' });
  const span = Math.min(365, Math.max(1, parseInt(days, 10) || 30));
  const since = new Date(now.getTime() - span * DAY);
  const rows = await prisma.tagBooking.findMany({
    where: { trip: { hostId: host.id }, OR: [{ status: { in: ['COMPLETED', 'NO_SHOW'] }, trip: { hostId: host.id, OR: [{ completedAt: { gte: since } }, { completedAt: null }] } }, { status: { in: ['HELD', 'BOARDED'] }, trip: { hostId: host.id, status: { in: ['SCHEDULED', 'FULL', 'EN_ROUTE', 'IN_PROGRESS'] } } }] },
    include: { trip: { select: { id: true, direction: true, departAt: true, completedAt: true, status: true, route: { select: { originLabel: true, destLabel: true } } } } },
    take: 3000,
  });
  const paid = { amount: 0, seats: 0, trips: new Set() };
  const waiting = { amount: 0, seats: 0 };
  const upcoming = { amount: 0, seats: 0 };
  const perTrip = new Map();
  const weeks = new Map();
  for (const b of rows) {
    const t = b.trip;
    if (['HELD', 'BOARDED'].includes(b.status)) {
      upcoming.amount += num(b.seatPrice) - num(b.hostCommission); upcoming.seats += 1; continue;
    }
    if (b.hostPayout === null || b.hostPayout === undefined) {
      waiting.amount += num(b.seatPrice) - num(b.hostCommission); waiting.seats += 1; continue;
    }
    const amt = num(b.hostPayout);
    paid.amount += amt; paid.seats += 1; paid.trips.add(t.id);
    const row = perTrip.get(t.id) || { tripId: t.id, departAt: t.departAt, direction: t.direction, from: t.route?.originLabel, to: t.route?.destLabel, seats: 0, amount: 0 };
    if (t.direction === 'RETURN') { const f = row.from; row.from = row.to; row.to = f; }
    row.seats += 1; row.amount += amt; perTrip.set(t.id, row);
    const wk = monday(new Date(t.completedAt || t.departAt)).toISOString().slice(0, 10);
    weeks.set(wk, (weeks.get(wk) || 0) + amt);
  }
  const cur = 'NGN';
  const r2 = (n) => pricing.round(n, cur);
  const series = []; const start = monday(now);
  for (let i = 7; i >= 0; i--) { const k = new Date(start.getTime() - i * 7 * DAY).toISOString().slice(0, 10); series.push({ weekStart: k, amount: r2(weeks.get(k) || 0) }); }
  return {
    days: span, host: { status: host.status, completedTrips: host.completedTrips, rating: num(host.ratingAvg) || null, ratingCount: host.ratingCount, strikes: host.strikes },
    paid: { amount: r2(paid.amount), seats: paid.seats, trips: paid.trips.size },
    waiting: { amount: r2(waiting.amount), seats: waiting.seats },
    upcoming: { amount: r2(upcoming.amount), seats: upcoming.seats },
    weekly: series,
    recent: [...perTrip.values()].sort((a, b) => new Date(b.departAt) - new Date(a.departAt)).slice(0, 30).map((x) => ({ ...x, amount: r2(x.amount) })),
  };
};

module.exports = { earnings };
