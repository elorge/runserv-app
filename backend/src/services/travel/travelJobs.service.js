'use strict';
// Travel background work. Every step is safe to repeat: each one claims a row (or a reminder-log key) before acting.
const plan = require('./travelPlan');
const B = require('./travelBooking.service');
const W = require('./travelWithdraw.service');
const S = require('./travelSocial.service');
const S2 = require('./travelSponsor.service');
const num = plan.num; const r2 = plan.r2;
const { money } = B;

/** Take the balance from the wallet at 09:00 on the due date for people who switched automatic payment on. */
const autoPaySweep = async (prisma, { walletOps = require('../walletOps'), notify, settings = require('../countrySettings.service'), now = new Date(), limit = 100 } = {}) => {
  const rows = await prisma.travelBooking.findMany({ where: { status: 'RESERVED', autoPay: true, balanceDueAt: { gt: new Date(+now - 14 * 86400000) } }, take: limit, include: B.INCLUDE });
  let paid = 0;
  for (const b of rows) {
    const { values } = await settings.getEffectiveSettings(b.event.countryCode);
    const at = plan.localAt(b.balanceDueAt, 9, num(values.utc_offset_minutes, 60));
    if (+now < +at) continue;
    const owed = r2(num(b.total) - num(b.paidTotal));
    if (!(owed > 0)) continue;
    const day = new Date(b.balanceDueAt).toISOString().slice(0, 10);
    try {
      await B.pay(prisma, { id: b.userId }, b.id, { amount: owed, idempotencyKey: `auto-${day}`, kind: 'AUTO' }, { walletOps, notify, settings, now });
      paid += 1;
    } catch (e) {
      if (e.code === 'TRAVEL_INSUFFICIENT_FUNDS' || e.code === 'TRAVEL_BELOW_MINIMUM') {
        if (await once(prisma, b.id, 'autopay_failed')) notify?.({ userId: b.userId, title: 'Automatic payment failed', message: `We could not take ${money(b.event.currency, owed)} for ${b.event.title}: your wallet is short. Top up and pay before ${new Date(b.graceEndsAt).toLocaleString('en-GB')} or the booking lapses.`, type: 'TRAVEL_PAYMENT', data: { bookingId: b.id } })?.catch?.(() => {});
      }
    }
  }
  return paid;
};

/** true the first time a (booking, key) is seen, false afterwards. The unique key is the guard against sending twice. */
const once = async (prisma, bookingId, key) => {
  try { await prisma.travelReminderLog.create({ data: { bookingId, key } }); return true; }
  catch (e) { if (e?.code === 'P2002') return false; throw e; }
};

/** Which reminders are due for this booking now. Pure. Reminders that would be for a moment before the booking existed are skipped. */
const dueReminders = (b, { now, offset = 60 }) => {
  const out = []; const start = new Date(b.event.startAt); const created = +new Date(b.createdAt);
  const add = (key, at, text) => { if (+at >= created && +now >= +at && +now < +at + 36 * 3600000) out.push({ key, text }); };
  const cur = b.event.currency;
  if (b.status === 'RESERVED' && b.balanceDueAt) {
    const due = new Date(b.balanceDueAt); const owed = r2(num(b.total) - num(b.paidTotal));
    const when = due.toLocaleDateString('en-GB', { day: 'numeric', month: 'long', timeZone: 'Africa/Lagos' });
    add('due3', new Date(+due - 3 * 86400000), `${money(cur, owed)} for ${b.event.title} is due in 3 days (${when}).`);
    add('due1', new Date(+due - 86400000), `${money(cur, owed)} for ${b.event.title} is due tomorrow.`);
    add('dueDay', plan.localAt(due, 9, offset), `${money(cur, owed)} for ${b.event.title} is due today. After midnight you have ${num(b.planSnapshot?.graceHours, 24)} hours before the booking lapses.`);
    const mid = new Date(created + (+due - created) / 2);
    if (num(b.paidTotal) < num(b.total) / 2) add('mid', mid, `Halfway to the due date: aim to have paid half of ${b.event.title} by now. ${money(cur, owed)} still to pay.`);
  }
  if (['RESERVED', 'PAID'].includes(b.status)) add('event1', new Date(+start - 86400000), `${b.event.title} is tomorrow${b.status === 'RESERVED' ? `. ${money(cur, r2(num(b.total) - num(b.paidTotal)))} is still unpaid.` : '. See you there.'}`);
  return out;
};

const reminderSweep = async (prisma, { notify, settings = require('../countrySettings.service'), now = new Date(), limit = 300 } = {}) => {
  if (!notify) return 0;
  const rows = await prisma.travelBooking.findMany({ where: { status: { in: ['RESERVED', 'PAID'] }, event: { startAt: { gt: now } } }, take: limit, orderBy: { createdAt: 'asc' }, include: B.INCLUDE });
  let sent = 0;
  for (const b of rows) {
    const { values } = await settings.getEffectiveSettings(b.event.countryCode);
    for (const r of dueReminders(b, { now, offset: num(values.utc_offset_minutes, 60) })) {
      if (!(await once(prisma, b.id, r.key))) continue;
      notify({ userId: b.userId, title: 'Travel reminder', message: r.text, type: 'TRAVEL_REMINDER', data: { bookingId: b.id } }).catch(() => {});
      sent += 1;
    }
  }
  return sent;
};

/** Events that have ended: close them and mark paid bookings as completed. */
const completeSweep = async (prisma, deps = {}) => {
  const { now = new Date(), limit = 50 } = deps;
  const events = await prisma.travelEvent.findMany({ where: { status: { in: ['PUBLISHED', 'CLOSED'] }, OR: [{ endAt: { lt: new Date(+now - 6 * 3600000) } }, { endAt: null, startAt: { lt: new Date(+now - 24 * 3600000) } }] }, take: limit });
  let n = 0;
  for (const e of events) {
    const c = await prisma.travelEvent.updateMany({ where: { id: e.id, status: { in: ['PUBLISHED', 'CLOSED'] } }, data: { status: 'COMPLETED' } });
    if (c.count !== 1) continue;
    n += 1;
    await prisma.travelBooking.updateMany({ where: { eventId: e.id, status: 'PAID' }, data: { status: 'COMPLETED' } });
    try { await S.creditSweep(prisma, e.id, deps); } catch (_) { /* tried again by the credit sweep */ }
  }
  return n;
};

/** Credits that failed right after an event finished are retried for events that finished in the last 30 days. */
const creditCatchUp = async (prisma, deps = {}) => {
  const now = deps.now || new Date();
  const events = await prisma.travelEvent.findMany({ where: { status: 'COMPLETED', startAt: { gte: new Date(+now - 30 * 86400000) } }, take: 30 });
  let n = 0; for (const e of events) n += await S.creditSweep(prisma, e.id, deps);
  return n;
};

/** Money in each event's escrow must equal paid minus refunded across its bookings. */
const reconcile = async (prisma, { opsAlert, raise = true } = {}) => {
  const rows = await prisma.ledgerEntry.groupBy({ by: ['account', 'direction', 'currency'], where: { account: { startsWith: 'TRAVEL_ESCROW:' } }, _sum: { amount: true } });
  const minor = (v) => Math.round(num(v) * 100);
  const byEvent = {};
  for (const r of rows) { const id = r.account.slice('TRAVEL_ESCROW:'.length); const e = (byEvent[id] = byEvent[id] || { credit: 0, debit: 0, currency: r.currency }); e[r.direction === 'CREDIT' ? 'credit' : 'debit'] += minor(r._sum.amount); }
  const ids = Object.keys(byEvent); const held = {};
  for (let i = 0; i < ids.length; i += 500) {
    const bs = await prisma.travelBooking.findMany({ where: { eventId: { in: ids.slice(i, i + 500) } }, select: { eventId: true, paidTotal: true, refundedTotal: true, forfeitedTotal: true, status: true } });
    bs.forEach((b) => { held[b.eventId] = (held[b.eventId] || 0) + minor(b.paidTotal) - minor(b.refundedTotal); });
  }
  const settled = await require('./travelSettlement.service').settledAmounts(prisma, ids);
  ids.forEach((id) => { held[id] = (held[id] || 0) - (settled[id] || 0); });   // already moved to revenue / partner payable
  const openCodes = await S2.openValueByEvent(prisma, ids);
  ids.forEach((id) => { held[id] = (held[id] || 0) + (openCodes[id] || 0); });   // money held for company seats nobody has claimed yet
  const problems = [];
  for (const id of ids) { const e = byEvent[id]; const ledger = e.credit - e.debit; const expected = held[id] || 0; if (ledger !== expected) problems.push({ eventId: id, currency: e.currency, ledger: ledger / 100, expected: expected / 100, difference: (ledger - expected) / 100 }); }
  const result = { checkedAt: new Date(), events: ids.length, problems };
  last = result;
  if (raise && problems.length) {
    try { await (opsAlert || require('../opsAlert.service')).raiseAndDeliver({ kind: 'TRAVEL_ESCROW_MISMATCH', dedupeKey: 'travel-escrow-mismatch', severity: 'CRITICAL', title: 'Travel money does not add up', message: `${problems.length} event account(s) differ from what the bookings say is held. First: event ${problems[0].eventId}, ledger ${problems[0].ledger}, expected ${problems[0].expected}.`, data: { problems: problems.slice(0, 10) } }); } catch (_) { /* shown in admin too */ }
  }
  return result;
};
let last = null;
const lastReconcile = () => last;

const runAll = async (prisma, deps = {}) => {
  const out = {}; const log = deps.log || console;
  const steps = [
    ['holds', () => B.expireHolds(prisma, deps)], ['lapsed', () => W.lapseSweep(prisma, deps)], ['autopaid', () => autoPaySweep(prisma, deps)],
    ['reminders', () => reminderSweep(prisma, deps)], ['cancelled', () => W.decisionSweep(prisma, deps)], ['refunded', () => W.refundSweep(prisma, deps)],
    ['resale', () => W.resaleSweep(prisma, deps)], ['completed', () => completeSweep(prisma, deps)], ['credits', () => creditCatchUp(prisma, deps)], ['alerts', () => S.interestSweep(prisma, deps)], ['waitlist', () => S.waitlistSweep(prisma, deps)], ['travellerData', () => require('./travelTraveller.service').purgeSweep(prisma, deps)],
  ];
  for (const [k, fn] of steps) { try { out[k] = await fn(); } catch (e) { out[k] = 0; log.error?.(`[Cron] Travel ${k}: ${e.message}`); } }
  return out;
};

module.exports = { creditCatchUp, autoPaySweep, reminderSweep, dueReminders, completeSweep, reconcile, lastReconcile, runAll, once };
