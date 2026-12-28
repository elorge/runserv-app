'use strict';
// Settlement of a finished event. The event account (TRAVEL_ESCROW:<eventId>) is split ONCE:
//   Runserv revenue  = partner margin % of ticket income + Runserv share of forfeited charges   -> PLATFORM:TRAVEL_REVENUE
//   Partner payable  = the rest                                                                   -> TRAVEL_PARTNER_PAYABLE:<partnerId>
// An event with no partner: everything is Runserv revenue (Runserv pays its own suppliers). Staff then pay the partner by bank transfer
// outside the app and record the reference, which closes the payable. The app never says "settled" before the ledger entry exists.
const plan = require('./travelPlan');
const B = require('./travelBooking.service');
const { err, escrowAccount, money } = B;
const num = plan.num;
const minor = (v) => Math.round(num(v) * 100);
const REVENUE = 'PLATFORM:TRAVEL_REVENUE';
const payable = (partnerId) => `TRAVEL_PARTNER_PAYABLE:${partnerId}`;
const KEPT = ['COMPLETED', 'NO_SHOW'];
const LIVE = ['HELD', 'RESERVED', 'PAID'];

/** What would be settled now. Pure read; also the check the Settle button runs again inside the transaction. */
const compute = async (prisma, eventId, { escrowBalance } = {}) => {
  const e = await prisma.travelEvent.findUnique({ where: { id: eventId } });
  if (!e) throw err('Event not found.', 404, 'TRAVEL_NOT_FOUND');
  const partner = e.partnerId ? await prisma.travelPartner.findUnique({ where: { id: e.partnerId } }) : null;
  const bs = await prisma.travelBooking.findMany({ where: { eventId }, take: 20000 });
  const blockers = [];
  if (e.status !== 'COMPLETED') blockers.push('The event is not finished yet.');
  if (e.settledAt) blockers.push('This event has already been settled.');
  if (bs.some((b) => LIVE.includes(b.status))) blockers.push('Some bookings are still open (held, reserved or paid but not completed).');
  if (e.status === 'COMPLETED' && !e.resaleEvaluatedAt) blockers.push('The resale check has not run yet.');
  let ticket = 0; let forfeit = 0; let forfeitShare = 0;
  for (const b of bs) {
    const held = minor(b.paidTotal) - minor(b.refundedTotal);
    if (KEPT.includes(b.status)) ticket += held;
    else if (held > 0) { forfeit += held; const pct = num(b.planSnapshot?.forfeitRunservSharePercent, num(e.forfeitRunservSharePercent, 40)); forfeitShare += Math.round(held * pct / 100); }
  }
  const codes = await prisma.travelSponsorCode.findMany({ where: { eventId, status: 'AVAILABLE' }, select: { id: true, unitPrice: true } });
  const expired = codes.reduce((a, c) => a + minor(c.unitPrice), 0);   // company seats nobody used: not refundable after the event
  const ticketIncome = ticket + expired;
  const bookingsAmount = ticket + forfeit;
  const pool = bookingsAmount + expired;
  const marginPct = partner ? num(partner.marginPercent) : 0;
  // Supplier costs (flights, visas, hotels the partner pays) come off ticket income BEFORE the commission. With no partner, Runserv pays its own suppliers.
  const costs = partner && Array.isArray(e.supplierCosts) ? e.supplierCosts.reduce((a, x) => a + minor(x.amount), 0) : 0;
  if (costs > ticketIncome) blockers.push(`Supplier costs (${costs / 100}) are more than the ticket income (${ticketIncome / 100}). Check the costs on the event.`);
  const commissionBase = Math.max(0, ticketIncome - costs);
  const margin = partner ? Math.round(commissionBase * marginPct / 100) : ticketIncome;
  const share = partner ? forfeitShare : forfeit;
  const revenue = margin + share;
  const lg = escrowBalance ? await escrowBalance(prisma, eventId) : null;
  if (lg !== null && lg !== pool) blockers.push(`The event account (${lg / 100}) does not match the bookings (${pool / 100}). Run "Check the money" and fix this first.`);
  return { event: { id: e.id, title: e.title, currency: e.currency, status: e.status, partnerId: e.partnerId, partnerName: partner?.name || null }, expiredCodeIds: codes.map((c) => c.id), blockers,
    ticketIncome: ticketIncome / 100, forfeitIncome: forfeit / 100, poolTotal: pool / 100, bookingsAmount: bookingsAmount / 100, marginPercent: marginPct, supplierCosts: costs / 100, marginAmount: margin / 100, forfeitShare: share / 100,
    revenueAmount: revenue / 100, partnerAmount: (pool - revenue) / 100, currency: e.currency, ledgerBalance: lg === null ? null : lg / 100 };
};
const ledgerBalance = async (prisma, eventId) => {
  const rows = await prisma.ledgerEntry.groupBy({ by: ['direction'], where: { account: escrowAccount(eventId) }, _sum: { amount: true } });
  const s = (d) => minor(rows.find((r) => r.direction === d)?._sum.amount ?? 0);
  return s('CREDIT') - s('DEBIT');
};

const view = (s) => s && ({ id: s.id, eventId: s.eventId, partnerId: s.partnerId, currency: s.currency, ticketIncome: num(s.ticketIncome), forfeitIncome: num(s.forfeitIncome), poolTotal: num(s.poolTotal), marginAmount: num(s.marginAmount), supplierCosts: num(s.supplierCosts), forfeitShare: num(s.forfeitShare), revenueAmount: num(s.revenueAmount), partnerAmount: num(s.partnerAmount), status: s.status, transferRef: s.transferRef, settledAt: s.settledAt, paidAt: s.paidAt, note: s.note });

const preview = async (prisma, eventId, { escrowBalance = ledgerBalance } = {}) => { const { expiredCodeIds, ...p } = await compute(prisma, eventId, { escrowBalance }); return p; };

/** Press Settle. Everything happens in one transaction; the event is claimed first so it can never be settled twice. */
const settle = async (prisma, eventId, { staff, note, ledger = require('../ledger.service'), now = new Date(), escrowBalance = ledgerBalance } = {}) => {
  const c = await compute(prisma, eventId, { escrowBalance });
  if (c.blockers.length) throw err(c.blockers[0], 409, 'TRAVEL_SETTLE_BLOCKED', { blockers: c.blockers });
  const done = await prisma.$transaction(async (tx) => {
    const claim = await tx.travelEvent.updateMany({ where: { id: eventId, status: 'COMPLETED', settledAt: null }, data: { settledAt: now } });
    if (claim.count !== 1) throw err('This event has already been settled.', 409, 'TRAVEL_ALREADY_SETTLED');
    if (c.expiredCodeIds.length) await tx.travelSponsorCode.updateMany({ where: { id: { in: c.expiredCodeIds }, status: 'AVAILABLE' }, data: { status: 'VOID', voidedAt: now } });
    const row = await tx.travelSettlement.create({ data: { eventId, partnerId: c.event.partnerId, currency: c.currency, ticketIncome: c.ticketIncome, forfeitIncome: c.forfeitIncome, poolTotal: c.poolTotal, bookingsAmount: c.bookingsAmount, marginAmount: c.marginAmount, supplierCosts: c.supplierCosts, forfeitShare: c.forfeitShare, revenueAmount: c.revenueAmount, partnerAmount: c.partnerAmount, status: c.partnerAmount > 0 ? 'PENDING' : 'PAID', note: String(note || '').slice(0, 300) || null, settledById: staff?.id || null, settledAt: now, paidAt: c.partnerAmount > 0 ? null : now } });
    const move = (account, amount, memo) => amount > 0 && ledger.post(tx, { refType: 'TRAVEL_SETTLEMENT', refId: row.id, memo, actor: staff?.id || null, currency: c.currency, idempotencyKey: `travel-settle:${row.id}:${account}`, legs: [{ account: escrowAccount(eventId), direction: 'DEBIT', amount }, { account, direction: 'CREDIT', amount }] });
    await move(REVENUE, c.revenueAmount, `Travel revenue ${c.event.title}`.slice(0, 120));
    if (c.partnerAmount > 0) await move(payable(c.event.partnerId), c.partnerAmount, `Travel partner payable ${c.event.title}`.slice(0, 120));
    return row;
  });
  return view(done);
};

/** Staff paid the partner by bank transfer: record the reference. This closes the payable. */
const markPaid = async (prisma, settlementId, { staff, transferRef, ledger = require('../ledger.service'), now = new Date() } = {}) => {
  const ref = String(transferRef || '').trim();
  if (ref.length < 4) throw err('Enter the bank transfer reference.', 400, 'TRAVEL_INVALID');
  const s = await prisma.travelSettlement.findUnique({ where: { id: settlementId } });
  if (!s) throw err('Settlement not found.', 404, 'TRAVEL_NOT_FOUND');
  await prisma.$transaction(async (tx) => {
    const c = await tx.travelSettlement.updateMany({ where: { id: settlementId, status: 'PENDING' }, data: { status: 'PAID', transferRef: ref.slice(0, 80), paidById: staff?.id || null, paidAt: now } });
    if (c.count !== 1) throw err('This settlement is already paid.', 409, 'TRAVEL_ALREADY_PAID');
    await ledger.post(tx, { refType: 'TRAVEL_PARTNER_PAYOUT', refId: s.id, memo: `Travel partner payout ${ref}`.slice(0, 120), actor: staff?.id || null, currency: s.currency, idempotencyKey: `travel-payout:${s.id}`, legs: [{ account: payable(s.partnerId), direction: 'DEBIT', amount: num(s.partnerAmount) }, { account: 'PLATFORM:CLEARING', direction: 'CREDIT', amount: num(s.partnerAmount) }] });
  });
  return view(await prisma.travelSettlement.findUnique({ where: { id: settlementId } }));
};

/** Finished events waiting for staff to press Settle. */
const due = async (prisma) => {
  const evs = await prisma.travelEvent.findMany({ where: { status: 'COMPLETED', settledAt: null }, orderBy: { startAt: 'asc' }, take: 100, select: { id: true, title: true, startAt: true, partnerId: true, currency: true } });
  return evs;
};
const list = async (prisma, { partnerId, status } = {}) => {
  const rows = await prisma.travelSettlement.findMany({ where: { ...(partnerId ? { partnerId } : {}), ...(status ? { status } : {}) }, orderBy: { settledAt: 'desc' }, take: 200 });
  const evs = rows.length ? await prisma.travelEvent.findMany({ where: { id: { in: rows.map((r) => r.eventId) } }, select: { id: true, title: true, startAt: true } }) : [];
  const ps = rows.length ? await prisma.travelPartner.findMany({ where: { id: { in: [...new Set(rows.map((r) => r.partnerId).filter(Boolean))] } }, select: { id: true, name: true } }) : [];
  return rows.map((r) => ({ ...view(r), event: evs.find((e) => e.id === r.eventId) || null, partnerName: ps.find((p) => p.id === r.partnerId)?.name || null }));
};
/** For the daily money check: how much of each event's bookings was already moved out of the event account. */
const settledAmounts = async (prisma, ids) => {
  const rows = ids.length ? await prisma.travelSettlement.findMany({ where: { eventId: { in: ids } }, select: { eventId: true, bookingsAmount: true } }) : [];
  const out = {}; rows.forEach((r) => { out[r.eventId] = minor(r.bookingsAmount); }); return out;
};

module.exports = { preview, settle, markPaid, due, list, settledAmounts, compute, REVENUE, payable };
