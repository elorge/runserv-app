'use strict';
// Company-sponsored seats. A company buys seats for an event from its Runserv WALLET (never on credit): the money moves company wallet ->
// TRAVEL_ESCROW:<eventId> and the seats are taken at once. Each seat gets a code. A staff member who belongs to the company claims a code in
// the app and gets a fully paid booking. Refunds always go back to the COMPANY wallet. Same escrow account as normal bookings, so the
// daily "check the money" still adds up (it counts unclaimed codes as money held).
const crypto = require('crypto');
const plan = require('./travelPlan');
const B = require('./travelBooking.service');
const terms = require('./travelTerms.service');
const { err, addEvent, releaseSeats, escrowAccount, money } = B;
const num = plan.num; const r2 = plan.r2;
const str = (v, n) => String(v ?? '').trim().slice(0, n);
const newCode = () => `TS-${crypto.randomBytes(4).toString('hex').toUpperCase()}`;
const newRef = () => `TSP-${crypto.randomBytes(3).toString('hex').toUpperCase()}`;
const notifySafe = async (notify, p) => { try { await notify?.(p); } catch (_) { /* never blocks the work */ } };

/** Company wallet movements, each with its ledger legs and a company wallet history line. Injectable for tests. */
const companyOps = {
  debit: async (tx, { companyId, amount, currency, memo, reference, counter, refType, refId, actorId }) => {
    const ledger = require('../ledger.service');
    const taken = await tx.company.updateMany({ where: { id: companyId, status: 'ACTIVE', walletBalance: { gte: amount } }, data: { walletBalance: { decrement: amount } } });
    if (taken.count !== 1) throw err('Your company wallet does not have enough money for this. Top it up and try again.', 402, 'TRAVEL_COMPANY_FUNDS');
    const co = await tx.company.findUnique({ where: { id: companyId }, select: { walletBalance: true } });
    await tx.orgWalletTx.create({ data: { companyId, type: 'TRIP_CHARGE', amount: -amount, balanceAfter: r2(co.walletBalance), description: memo, reference, createdById: actorId || null } });
    await ledger.move(tx, { account: `COMPANY_WALLET:${companyId}`, direction: 'DEBIT', amount, currency, refType, refId, memo, actor: actorId || null, idempotencyKey: reference, counter });
  },
  credit: async (tx, { companyId, amount, currency, memo, reference, counter, refType, refId }) => {
    const ledger = require('../ledger.service');
    if (await tx.orgWalletTx.findUnique({ where: { reference } })) return 0;   // already paid back once
    const co = await tx.company.update({ where: { id: companyId }, data: { walletBalance: { increment: amount } }, select: { walletBalance: true } });
    await tx.orgWalletTx.create({ data: { companyId, type: 'REFUND', amount, balanceAfter: r2(co.walletBalance), description: memo, reference } });
    await ledger.move(tx, { account: `COMPANY_WALLET:${companyId}`, direction: 'CREDIT', amount, currency, refType, refId, memo, actor: null, idempotencyKey: reference, counter });
    return amount;
  },
};

const codeView = (c) => ({ id: c.id, code: c.code, status: c.status, label: c.label, claimedAt: c.claimedAt, claimedByName: c.claimedByName || null });
const sponsorView = (sp, codes = [], ev) => ({
  id: sp.id, ref: sp.ref, eventId: sp.eventId, qty: sp.qty, unitPrice: num(sp.unitPrice), total: num(sp.total), currency: sp.currency, createdAt: sp.createdAt,
  event: ev ? { id: ev.id, title: ev.title, startAt: ev.startAt, city: ev.city, status: ev.status } : undefined,
  claimed: codes.filter((c) => c.status === 'CLAIMED').length, open: codes.filter((c) => c.status === 'AVAILABLE').length, returned: codes.filter((c) => c.status === 'VOID').length,
  codes: codes.map(codeView),
});

/** Buy seats. Repeating the same idempotencyKey returns the first purchase and charges nothing more. */
const buy = async (prisma, user, company, eventId, { qty, idempotencyKey, labels } = {}, { settings = require('../countrySettings.service'), ops = companyOps, now = new Date() } = {}) => {
  const key = str(idempotencyKey, 80);
  if (!/^[A-Za-z0-9_.:-]{8,80}$/.test(key)) throw err('A purchase key is needed so a repeated tap cannot charge twice.', 400, 'TRAVEL_NEED_KEY');
  const done = await prisma.travelSponsorship.findFirst({ where: { companyId: company.id, purchaseKey: key } });
  if (done) return { ...(await detail(prisma, company, done.id)), repeated: true };
  const e = await prisma.travelEvent.findFirst({ where: { id: eventId, status: 'PUBLISHED' } });
  if (!e) throw err('That event is not open for booking.', 404, 'TRAVEL_NOT_FOUND');
  if (+new Date(e.startAt) <= +now) throw err('That event has already started.', 409, 'TRAVEL_STARTED');
  if ((company.currency || 'NGN') !== e.currency) throw err('This event is priced in a different currency from your company wallet.', 409, 'TRAVEL_CURRENCY');
  const { values } = await settings.getEffectiveSettings(e.countryCode);
  const max = Math.round(num(values.travel_sponsor_max_seats, 100));
  const q = Math.round(num(qty, NaN));
  if (!(q >= 1 && q <= max)) throw err(`You can buy 1 to ${max} seats at a time.`, 400, 'TRAVEL_BAD_QTY');
  const left = e.capacity - e.seatsTaken;
  if (q > left) throw err(left <= 0 ? 'Sold out.' : `Only ${left} seat${left === 1 ? '' : 's'} left.`, 409, left <= 0 ? 'TRAVEL_SOLD_OUT' : 'TRAVEL_NOT_ENOUGH_SEATS', { left });
  const unit = r2(num(e.price)); const total = r2(unit * q);
  const names = Array.isArray(labels) ? labels.map((l) => str(l, 60)) : [];
  let sp;
  try {
    sp = await prisma.$transaction(async (tx) => {
      const seat = await tx.travelEvent.updateMany({ where: { id: e.id, status: 'PUBLISHED', seatsTaken: { lte: e.capacity - q } }, data: { seatsTaken: { increment: q } } });
      if (seat.count !== 1) throw err('Those seats were just taken. Please try again.', 409, 'TRAVEL_SOLD_OUT');
      const row = await tx.travelSponsorship.create({ data: { id: crypto.randomUUID(), ref: newRef(), companyId: company.id, eventId: e.id, qty: q, unitPrice: unit, total, currency: e.currency, purchaseKey: key, createdById: user.id, createdAt: now } });
      await ops.debit(tx, { companyId: company.id, amount: total, currency: e.currency, memo: `Travel seats ${row.ref} ${e.title}`.slice(0, 120), reference: `TRVSPON-${row.id}`, counter: escrowAccount(e.id), refType: 'TRAVEL_SPONSOR', refId: row.id, actorId: user.id });
      for (let i = 0; i < q; i++) await tx.travelSponsorCode.create({ data: { sponsorshipId: row.id, companyId: company.id, eventId: e.id, code: newCode(), unitPrice: unit, label: names[i] || null } });
      return row;
    });
  } catch (x) {
    if (x?.code === 'P2002') { const again = await prisma.travelSponsorship.findFirst({ where: { companyId: company.id, purchaseKey: key } }); if (again) return { ...(await detail(prisma, company, again.id)), repeated: true }; }
    throw x;
  }
  return detail(prisma, company, sp.id);
};

const claimedNames = async (prisma, codes) => {
  const ids = [...new Set(codes.filter((c) => c.claimedById).map((c) => c.claimedById))];
  const users = ids.length ? await prisma.user.findMany({ where: { id: { in: ids } }, select: { id: true, firstName: true, lastName: true } }) : [];
  const by = new Map(users.map((u) => [u.id, `${u.firstName} ${u.lastName || ''}`.trim()]));
  return codes.map((c) => ({ ...c, claimedByName: c.claimedById ? by.get(c.claimedById) || null : null }));
};
const detail = async (prisma, company, id) => {
  const sp = await prisma.travelSponsorship.findFirst({ where: { id, companyId: company.id } });
  if (!sp) throw err('Purchase not found.', 404, 'TRAVEL_NOT_FOUND');
  const [codes, ev] = await Promise.all([prisma.travelSponsorCode.findMany({ where: { sponsorshipId: id }, orderBy: { createdAt: 'asc' } }), prisma.travelEvent.findUnique({ where: { id: sp.eventId } })]);
  return sponsorView(sp, await claimedNames(prisma, codes), ev);
};
const list = async (prisma, company) => {
  const rows = await prisma.travelSponsorship.findMany({ where: { companyId: company.id }, orderBy: { createdAt: 'desc' }, take: 100 });
  const out = [];
  for (const sp of rows) out.push(await detail(prisma, company, sp.id));
  return out;
};

/** Give unused seats back to the company wallet (until the cutoff before the event). Only AVAILABLE codes; claimed ones stay with the person. */
const returnCodes = async (prisma, user, company, sponsorshipId, { codeIds } = {}, { ops = companyOps, now = new Date(), settings = require('../countrySettings.service') } = {}) => {
  const sp = await prisma.travelSponsorship.findFirst({ where: { id: sponsorshipId, companyId: company.id } });
  if (!sp) throw err('Purchase not found.', 404, 'TRAVEL_NOT_FOUND');
  const e = await prisma.travelEvent.findUnique({ where: { id: sp.eventId } });
  const { values } = await settings.getEffectiveSettings(e.countryCode);
  const hours = Math.round(num(values.travel_sponsor_release_hours, 72));
  if (e.status !== 'CANCELLED' && +now > +new Date(e.startAt) - hours * 3600000) throw err(`Unused seats can be handed back until ${hours} hours before the event. That time has passed.`, 409, 'TRAVEL_SPONSOR_LOCKED');
  const open = await prisma.travelSponsorCode.findMany({ where: { sponsorshipId, status: 'AVAILABLE', ...(Array.isArray(codeIds) && codeIds.length ? { id: { in: codeIds } } : {}) } });
  let n = 0; let back = 0;
  for (const c of open) { const r = await voidCode(prisma, c, { company, e, ops, now, actorId: user.id, why: 'returned' }); if (r) { n += 1; back = r2(back + r); } }
  return { returned: n, refunded: back };
};

/** One code: void it first (claim), then refund the company and free the seat in the same transaction. */
const voidCode = (prisma, c, { e, ops, now, actorId, why }) => prisma.$transaction(async (tx) => {
  const claim = await tx.travelSponsorCode.updateMany({ where: { id: c.id, status: 'AVAILABLE' }, data: { status: 'VOID', voidedAt: now } });
  if (claim.count !== 1) return 0;
  const amt = r2(num(c.unitPrice));
  await ops.credit(tx, { companyId: c.companyId, amount: amt, currency: e.currency, memo: `Travel seat ${why} ${e.title}`.slice(0, 120), reference: `TRVSPONREF-${c.id}`, counter: escrowAccount(e.id), refType: 'TRAVEL_SPONSOR_REFUND', refId: c.id });
  await releaseSeats(tx, e.id, 1);
  return amt;
});

/** Event cancelled: every unclaimed code goes back to its company. Safe to repeat. */
const refundOpenCodes = async (prisma, eventId, { ops = companyOps, notify, now = new Date() } = {}) => {
  const e = await prisma.travelEvent.findUnique({ where: { id: eventId } });
  if (!e) return { returned: 0, refunded: 0 };
  const open = await prisma.travelSponsorCode.findMany({ where: { eventId, status: 'AVAILABLE' }, take: 1000 });
  let n = 0; let total = 0; const per = new Map();
  for (const c of open) { const r = await voidCode(prisma, c, { e, ops, now, why: 'refund, event cancelled' }); if (r) { n += 1; total = r2(total + r); per.set(c.companyId, r2((per.get(c.companyId) || 0) + r)); } }
  for (const [companyId, amount] of per) {
    const co = await prisma.company.findUnique({ where: { id: companyId }, select: { ownerUserId: true } }).catch(() => null);
    if (co?.ownerUserId) await notifySafe(notify, { userId: co.ownerUserId, title: 'Event cancelled', message: `${e.title} was cancelled. ${money(e.currency, amount)} for unused seats went back to your company wallet.`, type: 'TRAVEL', data: { eventId } });
  }
  return { returned: n, refunded: total };
};
/** Money held for unclaimed codes, per event (the daily money check adds this to what bookings hold). */
const openValueByEvent = async (prisma, ids) => {
  const out = {};
  const rows = await prisma.travelSponsorCode.findMany({ where: { eventId: { in: ids }, status: 'AVAILABLE' }, select: { eventId: true, unitPrice: true }, take: 100000 });
  rows.forEach((r) => { out[r.eventId] = (out[r.eventId] || 0) + Math.round(num(r.unitPrice) * 100); });
  return out;
};

// ── staff side: claim ──
const memberOf = (prisma, userId, companyId) => prisma.companyEmployee.findFirst({ where: { userId, companyId, isActive: true, inviteStatus: 'ACTIVE' }, select: { id: true } });
const normCode = (c) => str(c, 20).toUpperCase();

/** What a person sees after typing a code: the event, and whether they can use it. Never reveals anything about other companies' staff. */
const preview = async (prisma, user, code) => {
  const c = await prisma.travelSponsorCode.findUnique({ where: { code: normCode(code) } });
  if (!c) throw err('That code is not valid.', 404, 'TRAVEL_CODE_BAD');
  const [e, co, mem] = await Promise.all([prisma.travelEvent.findUnique({ where: { id: c.eventId } }), prisma.company.findUnique({ where: { id: c.companyId }, select: { name: true } }), memberOf(prisma, user.id, c.companyId)]);
  return { code: c.code, status: c.status, company: co?.name || 'Your company', eventId: e.id, title: e.title, startAt: e.startAt, city: e.city, canClaim: !!mem && c.status === 'AVAILABLE' && ['PUBLISHED', 'CLOSED'].includes(e.status) && +new Date(e.startAt) > Date.now(), notMember: !mem };
};

const claim = async (prisma, user, code, { now = new Date() } = {}) => {
  const c = await prisma.travelSponsorCode.findUnique({ where: { code: normCode(code) } });
  if (!c) throw err('That code is not valid.', 404, 'TRAVEL_CODE_BAD');
  if (c.status === 'CLAIMED' && c.claimedById === user.id) { const b = await prisma.travelBooking.findFirst({ where: { sponsorCodeId: c.id, userId: user.id, status: { in: B.LIVE } }, include: B.INCLUDE }); if (b) return { ...B.view(b, { now }), repeated: true }; }
  if (c.status !== 'AVAILABLE') throw err('That code has already been used or handed back.', 409, 'TRAVEL_CODE_USED');
  if (!(await memberOf(prisma, user.id, c.companyId))) throw err('This code belongs to a company you are not an active member of.', 403, 'TRAVEL_CODE_NOT_MEMBER');
  const e = await prisma.travelEvent.findUnique({ where: { id: c.eventId } });
  if (!['PUBLISHED', 'CLOSED'].includes(e.status) || +new Date(e.startAt) <= +now) throw err('This event is no longer open.', 409, 'TRAVEL_BAD_STATUS');
  await terms.requireAccepted(prisma, user.id);
  const me = await prisma.user.findUnique({ where: { id: user.id }, select: { id: true, firstName: true, lastName: true } });
  if (await prisma.travelBooking.findFirst({ where: { eventId: e.id, userId: user.id, status: { in: B.LIVE } }, select: { id: true } })) throw err('You already have a booking for this event.', 409, 'TRAVEL_ALREADY_BOOKED');
  const unit = num(c.unitPrice);
  const snap = { sponsored: true, companyId: c.companyId, qty: 1, unitPrice: unit, extrasTotal: 0, total: unit, planAvailable: false, depositAmount: unit, minPart: 0, balanceDueAt: null, graceHours: 0, tiers: [], startAt: new Date(e.startAt).toISOString(), transferCutoffHours: num(e.transferCutoffHours, 48), resaleFeePercent: 0, forfeitRunservSharePercent: 0, termsVersion: terms.VERSION, acceptedAt: now.toISOString() };
  let booking;
  try {
    booking = await prisma.$transaction(async (tx) => {
      const k = await tx.travelSponsorCode.updateMany({ where: { id: c.id, status: 'AVAILABLE' }, data: { status: 'CLAIMED', claimedById: user.id, claimedAt: now } });
      if (k.count !== 1) throw err('That code has already been used or handed back.', 409, 'TRAVEL_CODE_USED');
      const b = await tx.travelBooking.create({ data: { id: crypto.randomUUID(), ref: `TRV-${crypto.randomBytes(3).toString('hex').toUpperCase()}`, createdAt: now, eventId: e.id, userId: user.id, qty: 1, unitPrice: unit, extrasTotal: 0, total: unit, paidTotal: unit, status: 'PAID', planSnapshot: snap, attendees: [{ name: `${me.firstName} ${me.lastName || ''}`.trim() }], extras: [], source: 'SPONSORED', companyId: c.companyId, sponsorCodeId: c.id } });
      await tx.travelPayment.create({ data: { bookingId: b.id, userId: user.id, amount: unit, kind: 'SPONSOR', method: 'COMPANY', reference: `TRVSPONCLAIM-${c.id}-${b.id}`, status: 'SUCCESS' } });
      await tx.travelSponsorCode.updateMany({ where: { id: c.id }, data: { bookingId: b.id } });
      await addEvent(tx, b.id, 'SPONSOR_CLAIMED', { code: c.code, companyId: c.companyId }, user.id);
      return b;
    });
  } catch (x) {
    if (x?.code === 'P2002') throw err('You already have a booking for this event.', 409, 'TRAVEL_ALREADY_BOOKED');
    throw x;
  }
  return B.view({ ...booking, event: e }, { now });
};

/** The person hands the seat back (before the cutoff). No money moves: the code becomes available again for the company to reuse. */
const releaseClaimed = async (prisma, b, { actorId, now = new Date() }) => prisma.$transaction(async (tx) => {
  const c = await tx.travelBooking.updateMany({ where: { id: b.id, status: b.status, sponsorCodeId: b.sponsorCodeId }, data: { status: 'CANCELLED_BY_USER', withdrawnAt: now, endReason: 'SPONSOR_RELEASED', autoPay: false } });
  if (c.count !== 1) return false;
  await tx.travelSponsorCode.updateMany({ where: { id: b.sponsorCodeId, status: 'CLAIMED' }, data: { status: 'AVAILABLE', claimedById: null, claimedAt: null, bookingId: null } });
  await addEvent(tx, b.id, 'SPONSOR_RELEASED', null, actorId);
  return true;
});

// ── team outing quotes ──
const requestQuote = async (prisma, user, company, input = {}) => {
  const title = str(input.title, 120); const people = Math.round(num(input.people, NaN));
  if (title.length < 3) throw err('Say what you have in mind.', 400, 'TRAVEL_INVALID');
  if (!(people >= 2 && people <= 5000)) throw err('Tell us how many people (2 or more).', 400, 'TRAVEL_INVALID');
  const when = input.preferredDate ? new Date(input.preferredDate) : null;
  if (when && Number.isNaN(+when)) throw err('That date does not look right.', 400, 'TRAVEL_INVALID');
  const open = await prisma.travelQuoteRequest.count({ where: { companyId: company.id, status: 'OPEN' } });
  if (open >= 10) throw err('You already have 10 open requests. We will reply to those first.', 409, 'TRAVEL_QUOTE_LIMIT');
  const quote = await prisma.travelQuoteRequest.create({ data: { companyId: company.id, requestedById: user.id, eventId: input.eventId ? str(input.eventId, 60) : null, title, people, preferredDate: when, notes: str(input.notes, 1000) || null } });
  require('../staffAlert').staffAlert({ type: 'travel_quote_request', title: 'New company outing request', message: `${title}, ${people} people`, path: `/travel/quotes?focus=${quote.id}` });
  return quote;
};
const myQuotes = (prisma, company) => prisma.travelQuoteRequest.findMany({ where: { companyId: company.id }, orderBy: { createdAt: 'desc' }, take: 50 });
const adminQuotes = async (prisma, { status } = {}) => {
  const rows = await prisma.travelQuoteRequest.findMany({ where: status ? { status } : {}, orderBy: { createdAt: 'desc' }, take: 200 });
  const ids = [...new Set(rows.map((r) => r.companyId))];
  const cos = ids.length ? await prisma.company.findMany({ where: { id: { in: ids } }, select: { id: true, name: true, email: true, phone: true } }) : [];
  return rows.map((r) => ({ ...r, company: cos.find((c) => c.id === r.companyId) || null }));
};
const respondQuote = async (prisma, staff, id, { response, quoteAmount, close } = {}, { notify } = {}) => {
  const q = await prisma.travelQuoteRequest.findUnique({ where: { id } });
  if (!q) throw err('Request not found.', 404, 'TRAVEL_NOT_FOUND');
  const text = str(response, 2000);
  if (!close && text.length < 5) throw err('Write your reply to the company.', 400, 'TRAVEL_INVALID');
  const amt = quoteAmount === undefined || quoteAmount === null || quoteAmount === '' ? null : r2(num(quoteAmount, NaN));
  if (amt !== null && !(amt >= 0)) throw err('Quote amount must be zero or more.', 400, 'TRAVEL_INVALID');
  const c = await prisma.travelQuoteRequest.updateMany({ where: { id, status: { in: ['OPEN', 'QUOTED'] } }, data: { status: close ? 'CLOSED' : 'QUOTED', response: text || q.response, quoteAmount: amt, respondedById: staff.id, respondedAt: new Date() } });
  if (c.count !== 1) throw err('This request is already closed.', 409, 'TRAVEL_QUOTE_CLOSED');
  const co = await prisma.company.findUnique({ where: { id: q.companyId }, select: { ownerUserId: true } }).catch(() => null);
  if (!close && co?.ownerUserId) await notifySafe(notify, { userId: co.ownerUserId, title: 'Reply to your outing request', message: `${q.title}: ${text.slice(0, 120)}`, type: 'TRAVEL', data: { quoteId: id } });
  return prisma.travelQuoteRequest.findUnique({ where: { id } });
};

// ── receipt (not a tax invoice: VAT treatment is for the accountant to confirm) ──
const esc = (v) => String(v ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const receiptHtml = (company, sp) => {
  const d = new Date(sp.createdAt).toLocaleDateString('en-GB', { day: 'numeric', month: 'long', year: 'numeric', timeZone: 'Africa/Lagos' });
  return `<!doctype html><html lang="en"><head><meta charset="utf-8"><title>Receipt ${esc(sp.ref)}</title><style>body{font-family:Arial,sans-serif;max-width:640px;margin:30px auto;color:#111}h1{font-size:22px}table{width:100%;border-collapse:collapse;margin-top:14px}td,th{padding:8px;border-bottom:1px solid #ddd;text-align:left}.r{text-align:right}small{color:#666}</style></head><body>
<h1>Runserv Travel: receipt for company seats</h1><p><b>${esc(company.name)}</b><br>${esc(company.address || '')}</p>
<p>Receipt ${esc(sp.ref)} · ${esc(d)}</p>
<table><tr><th>Event</th><th class="r">Seats</th><th class="r">Each</th><th class="r">Total</th></tr><tr><td>${esc(sp.event?.title)}</td><td class="r">${sp.qty}</td><td class="r">${esc(sp.currency)} ${sp.unitPrice.toLocaleString('en-US')}</td><td class="r">${esc(sp.currency)} ${sp.total.toLocaleString('en-US')}</td></tr></table>
<p>Paid from the company's Runserv wallet. Unused seats can be handed back for a refund to the wallet until the cutoff before the event.</p>
<p><small>Elorge Technologies Limited (Runserv), RC 9521453. This is a payment receipt, not a tax invoice.</small></p></body></html>`;
};

module.exports = { companyOps, buy, detail, list, returnCodes, refundOpenCodes, openValueByEvent, preview, claim, releaseClaimed, requestQuote, myQuotes, adminQuotes, respondQuote, receiptHtml };
