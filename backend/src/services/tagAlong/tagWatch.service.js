'use strict';
// Tag Along pilot safety nets, run by the background job and from the admin Finance page:
//   * expireUnstarted: a trip whose host never started it is cancelled and its riders refunded (the host gets a strike).
//   * findStuck / watch: running trips that look wrong, payouts that are overdue, raised as ops alerts (once each).
//   * forceCloseTrip: staff close a stuck running trip: riders still waiting are refunded, riders on board count as ridden.
//   * reconcile: the money held in each trip's escrow account must equal what the bookings say is still held.
//   * finance: totals for the admin Finance page.
const { AppError } = require('../../middleware/errorHandler');

const err = (msg, status, code) => Object.assign(new AppError(msg, status), { code });
const num = (v) => Number(v || 0);
const r2 = (n) => Math.round(num(n) * 100) / 100;
const RUNNING = ['EN_ROUTE', 'IN_PROGRESS'];
const OPEN = ['SCHEDULED', 'FULL'];
const H = 3600000;
const UNSTARTED_AFTER_MS = 4 * H;        // the host can start up to 3 h after departure; after 4 h nobody is coming
const STUCK_RUNNING_MS = 8 * H;          // a running trip this long after its departure time is suspicious
const NO_LOCATION_MS = 30 * 60000;       // a running trip with riders and no location for this long
const PAYOUT_OVERDUE_MS = 24 * H;

/** Cancel trips whose host never started them. */
const expireUnstarted = async (prisma, { notify, now = new Date(), log = console, limit = 20 } = {}) => {
  const cancel = require('./tagCancel.service');
  const trips = await prisma.tagTrip.findMany({ where: { status: { in: OPEN }, departAt: { lt: new Date(now.getTime() - UNSTARTED_AFTER_MS) } }, select: { id: true }, orderBy: { departAt: 'asc' }, take: limit });
  let done = 0;
  for (const t of trips) {
    try { const r = await cancel.systemCancelTrip(prisma, t.id, { reason: 'The host did not start this trip', strike: true, notify, now }); if (r) done += 1; }
    catch (e) { log.error?.(`[Cron] Tag Along: could not expire trip ${t.id}: ${e.message}`); }
  }
  return done;
};

/** Things a person should look at. Pure read. */
const findStuck = async (prisma, { now = new Date() } = {}) => {
  const out = [];
  const running = await prisma.tagTrip.findMany({ where: { status: { in: RUNNING } }, include: { route: { select: { originLabel: true, destLabel: true, countryCode: true } }, host: { include: { user: { select: { firstName: true, lastName: true, phone: true } } } }, _count: { select: { bookings: true } } }, take: 200 });
  for (const t of running) {
    const age = now.getTime() - new Date(t.departAt).getTime();
    const quiet = !t.lastLocationAt || now.getTime() - new Date(t.lastLocationAt).getTime() > NO_LOCATION_MS;
    const base = { tripId: t.id, countryCode: t.route.countryCode, route: `${t.route.originLabel} to ${t.route.destLabel}`, departAt: t.departAt, host: t.host?.user ? `${t.host.user.firstName} ${t.host.user.lastName || ''}`.trim() : null, hostPhone: t.host?.user?.phone || null, lastLocationAt: t.lastLocationAt };
    if (age > STUCK_RUNNING_MS) out.push({ ...base, kind: 'RUNNING_TOO_LONG', detail: `Running ${Math.round(age / H)} h after its departure time` });
    else if (quiet && (t._count?.bookings || 0) > 0 && age > 20 * 60000) out.push({ ...base, kind: 'NO_LOCATION', detail: 'No car location for over 30 minutes' });
  }
  const overdue = await prisma.tagTrip.findMany({ where: { status: 'COMPLETED', payoutDoneAt: null, payoutDueAt: { lt: new Date(now.getTime() - PAYOUT_OVERDUE_MS) } }, include: { route: { select: { originLabel: true, destLabel: true, countryCode: true } } }, take: 100 });
  for (const t of overdue) out.push({ tripId: t.id, countryCode: t.route.countryCode, route: `${t.route.originLabel} to ${t.route.destLabel}`, departAt: t.departAt, kind: 'PAYOUT_OVERDUE', detail: 'Host payout still not paid a day after it was due (weekly cap hold or an error)' });
  return out;
};

/** Raise one ops alert per stuck item (the alert service ignores repeats while one is open). */
const watch = async (prisma, { opsAlert = require('../opsAlert.service'), now = new Date() } = {}) => {
  const items = await findStuck(prisma, { now });
  for (const i of items) {
    try { await opsAlert.raiseAndDeliver({ kind: `TAG_${i.kind}`, dedupeKey: `tag-stuck:${i.kind}:${i.tripId}`, severity: i.kind === 'PAYOUT_OVERDUE' ? 'WARNING' : 'CRITICAL', title: 'Tag Along trip needs attention', message: `${i.route}: ${i.detail}.${i.host ? ` Host ${i.host}${i.hostPhone ? ` (${i.hostPhone})` : ''}.` : ''} Open Admin, Tag Along finance.`, data: { tripId: i.tripId, countryCode: i.countryCode } }); }
    catch (_) { /* the Finance page still lists it */ }
  }
  return items.length;
};

/** Staff close a running trip that cannot finish normally. Waiting riders are refunded; boarded riders are treated as having ridden (the host is paid for them). */
const forceCloseTrip = async (prisma, admin, tripId, { reason, delayFactor = 1 } = {}, { walletOps = require('../walletOps'), settings = require('../countrySettings.service'), notify, now = new Date() } = {}) => {
  const why = String(reason || '').trim();
  if (why.length < 5) throw err('Give a reason (at least 5 characters).', 400, 'TAG_REASON_REQUIRED');
  const trip = await prisma.tagTrip.findUnique({ where: { id: tripId }, include: { route: true } });
  if (!trip) throw err('Trip not found.', 404, 'TAG_NOT_FOUND');
  if (!RUNNING.includes(trip.status)) throw err('Only a running trip can be force-closed.', 409, 'TAG_BAD_STATE');
  const { refundHeldBooking } = require('./tagCancel.service');
  const boarded = await prisma.tagBooking.count({ where: { tripId, status: 'BOARDED' } });
  const delay = Number((await settings.getEffectiveSettings(trip.route.countryCode)).values.tag_payout_delay_minutes ?? 30);
  const won = await prisma.tagTrip.updateMany({ where: { id: tripId, status: { in: RUNNING } }, data: boarded > 0 ? { status: 'COMPLETED', completedAt: now, payoutDueAt: new Date(now.getTime() + delay * delayFactor * 60000) } : { status: 'CANCELLED', cancelledAt: now, cancelReason: why.slice(0, 200) } });
  if (won.count !== 1) throw err('This trip just changed. Refresh and try again.', 409, 'TAG_BAD_STATE');
  await prisma.tagTripEvent.create({ data: { tripId, type: 'FORCE_CLOSED', actorId: admin.id, payload: { reason: why.slice(0, 200), boarded } } });
  const waiting = await prisma.tagBooking.findMany({ where: { tripId, status: 'HELD' } });
  let refunded = 0;
  for (const b of waiting) {
    const ok = await refundHeldBooking(prisma, b, { walletOps, actorId: admin.id, reason: 'trip closed by staff', type: 'TRIP_REFUND', now });
    if (ok) { refunded += 1; if (notify) notify({ userId: b.commuterId, title: 'Trip closed', message: `Your Tag Along trip was closed by Runserv and ${b.currency} ${Number(b.total).toLocaleString()} was refunded to your wallet.`, type: 'TAG_REFUND', data: { tripId, bookingId: b.id } }).catch(() => {}); }
  }
  await prisma.tagBooking.updateMany({ where: { tripId, status: 'BOARDED' }, data: { status: 'COMPLETED' } });
  if (boarded > 0) await prisma.tagHost.update({ where: { id: trip.hostId }, data: { completedTrips: { increment: 1 } } }).catch(() => {});
  return { id: tripId, status: boarded > 0 ? 'COMPLETED' : 'CANCELLED', refunded, completed: boarded };
};

/**
 * The host's phone died or lost signal mid-trip. Quiet for tag_lost_contact_warn_minutes: tell the host and the riders (once).
 * Quiet for tag_lost_contact_close_minutes: the trip closes by itself (see forceCloseTrip). A running trip that comes back to life
 * simply carries on: every location ping resets the quiet time.
 */
const autoRecover = async (prisma, { notify, now = new Date(), settings = require('../countrySettings.service'), walletOps, log = console } = {}) => {
  const trips = await prisma.tagTrip.findMany({ where: { status: { in: RUNNING } }, include: { route: true, host: true }, take: 200 });
  let warned = 0; let closed = 0;
  for (const t of trips) {
    try {
      const last = new Date(t.lastLocationAt || t.startedAt || t.departAt).getTime();
      const quietMin = (now.getTime() - last) / 60000;
      const v = (await settings.getEffectiveSettings(t.route.countryCode)).values;
      const warnAt = Number(v.tag_lost_contact_warn_minutes ?? 30); const closeAt = Number(v.tag_lost_contact_close_minutes ?? 90);
      if (closeAt > 0 && quietMin >= closeAt) {
        const r = await forceCloseTrip(prisma, { id: null }, t.id, { reason: 'Lost contact with the host phone', delayFactor: 4 }, { settings, walletOps, notify, now });
        closed += 1;
        if (notify) notify({ userId: t.host.userId, title: 'Your trip was closed', message: 'We lost contact with your phone, so Runserv closed the trip. Riders who had not boarded were refunded. Contact support if this is a mistake.', type: 'TAG_TRIP', data: { tripId: t.id } }).catch(() => {});
        log.info?.(`[Cron] Tag Along: closed trip ${t.id} after lost contact (${JSON.stringify(r)})`);
      } else if (quietMin >= warnAt) {
        const recent = await prisma.tagTripEvent.findFirst({ where: { tripId: t.id, type: 'CONTACT_LOST_WARN', at: { gte: new Date(now.getTime() - 60 * 60000) } }, select: { id: true } });
        if (recent) continue;
        await prisma.tagTripEvent.create({ data: { tripId: t.id, type: 'CONTACT_LOST_WARN', payload: { quietMinutes: Math.round(quietMin) } } });
        warned += 1;
        if (notify) {
          notify({ userId: t.host.userId, title: 'We cannot see your car', message: `Runserv has not had your location for ${Math.round(quietMin)} minutes. Open the app and check your phone's location and data. ${closeAt > 0 ? `If we do not hear from you in about ${Math.max(5, Math.round(closeAt - quietMin))} minutes the trip will be closed.` : ''}`, type: 'TAG_TRIP', data: { tripId: t.id } }).catch(() => {});
          const riders = await prisma.tagBooking.findMany({ where: { tripId: t.id, status: { in: ['HELD', 'BOARDED'] } }, select: { commuterId: true } });
          riders.forEach((r) => notify({ userId: r.commuterId, title: 'We lost your driver\'s location', message: 'We have not had your driver\'s location for a while. If you are in trouble use SOS. If your driver does not come back online we will refund you if you have not boarded.', type: 'TAG_TRIP', data: { tripId: t.id } }).catch(() => {}));
        }
      }
    } catch (e) { log.error?.(`[Cron] Tag Along: auto-recover failed for trip ${t.id}: ${e.message}`); }
  }
  return { warned, closed };
};

/**
 * Money check. For every trip that ever held money, the ledger balance of TAG_ESCROW:<tripId> (credits minus debits) must equal the
 * total of the bookings that are still held: HELD, BOARDED, and COMPLETED / NO_SHOW bookings not yet paid out.
 */
const reconcile = async (prisma, { opsAlert = require('../opsAlert.service'), raise = true } = {}) => {
  const rows = await prisma.ledgerEntry.groupBy({ by: ['account', 'direction', 'currency'], where: { account: { startsWith: 'TAG_ESCROW:' } }, _sum: { amount: true } });
  const minor = (v) => Math.round(num(v) * 100);
  const byTrip = {};
  for (const r of rows) { const id = r.account.slice('TAG_ESCROW:'.length); const e = (byTrip[id] = byTrip[id] || { credit: 0, debit: 0, currency: r.currency }); e[r.direction === 'CREDIT' ? 'credit' : 'debit'] += minor(r._sum.amount); }
  const ids = Object.keys(byTrip);
  const held = {};
  for (let i = 0; i < ids.length; i += 500) {
    const chunk = ids.slice(i, i + 500);
    const bs = await prisma.tagBooking.findMany({ where: { tripId: { in: chunk }, OR: [{ status: { in: ['HELD', 'BOARDED'] } }, { status: { in: ['COMPLETED', 'NO_SHOW'] }, hostPayout: null }] }, select: { tripId: true, total: true } });
    bs.forEach((b) => { held[b.tripId] = (held[b.tripId] || 0) + minor(b.total); });
  }
  const problems = [];
  for (const id of ids) {
    const e = byTrip[id]; const ledger = e.credit - e.debit; const expected = held[id] || 0;
    if (ledger !== expected) problems.push({ tripId: id, currency: e.currency, ledger: ledger / 100, expected: expected / 100, difference: (ledger - expected) / 100 });
  }
  const result = { checkedAt: new Date(), trips: ids.length, problems };
  lastReconcile = result;
  if (raise && problems.length) {
    try { await opsAlert.raiseAndDeliver({ kind: 'TAG_ESCROW_MISMATCH', dedupeKey: 'tag-escrow-mismatch', severity: 'CRITICAL', title: 'Tag Along money does not add up', message: `${problems.length} trip escrow account(s) differ from what the bookings say is held. First: trip ${problems[0].tripId}, ledger ${problems[0].ledger}, expected ${problems[0].expected}. Open Admin, Tag Along finance.`, data: { problems: problems.slice(0, 10) } }); } catch (_) { /* shown on the Finance page too */ }
  }
  return result;
};
let lastReconcile = null;
const lastReconcileResult = () => lastReconcile;

/** Totals for the admin Finance page. */
const finance = async (prisma, { days = 30, now = new Date() } = {}) => {
  const since = new Date(now.getTime() - Math.max(1, Math.min(365, days)) * 86400000);
  const [byStatus, unsettled, revenue, hosts, openSos, openReports] = await Promise.all([
    prisma.tagBooking.groupBy({ by: ['status', 'currency'], where: { createdAt: { gte: since } }, _count: { _all: true }, _sum: { total: true, serviceFee: true, hostPayout: true, cancelFee: true } }),
    prisma.tagBooking.groupBy({ by: ['currency'], where: { OR: [{ status: { in: ['HELD', 'BOARDED'] } }, { status: { in: ['COMPLETED', 'NO_SHOW'] }, hostPayout: null }] }, _count: { _all: true }, _sum: { total: true } }),
    prisma.ledgerEntry.groupBy({ by: ['direction', 'currency'], where: { account: 'PLATFORM:TAG_REVENUE', createdAt: { gte: since } }, _sum: { amount: true } }),
    prisma.tagHost.groupBy({ by: ['status'], _count: { _all: true } }),
    prisma.tagReport.count({ where: { kind: 'SOS', status: 'OPEN' } }),
    prisma.tagReport.count({ where: { kind: { not: 'SOS' }, status: 'OPEN' } }),
  ]);
  const cur = {};
  const at = (c) => (cur[c] = cur[c] || { currency: c, heldNow: 0, heldCount: 0, revenue: 0, revenueReversed: 0, bookings: {} });
  unsettled.forEach((u) => { const x = at(u.currency); x.heldNow = r2(u._sum.total); x.heldCount = u._count._all; });
  revenue.forEach((v) => { const x = at(v.currency); if (v.direction === 'CREDIT') x.revenue = r2(v._sum.amount); else x.revenueReversed = r2(v._sum.amount); });
  byStatus.forEach((b) => { at(b.currency).bookings[b.status] = { count: b._count._all, total: r2(b._sum.total), serviceFee: r2(b._sum.serviceFee), hostPayout: r2(b._sum.hostPayout), cancelFee: r2(b._sum.cancelFee) }; });
  return { days, since, currencies: Object.values(cur), hosts: Object.fromEntries(hosts.map((h) => [h.status, h._count._all])), openSos, openReports, lastReconcile: lastReconcileResult() };
};

module.exports = { autoRecover, expireUnstarted, findStuck, watch, forceCloseTrip, reconcile, finance, lastReconcileResult, UNSTARTED_AFTER_MS };
