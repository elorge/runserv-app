// backend/src/services/payLater.service.js — "ride now, pay later" funded by a partner bank (rides and deliveries).
//
// The bank is the lender. Runserv only (1) asks the bank whether a customer is eligible (instantly, or later through the
// signed response box), (2) holds the fare at booking, (3) confirms the final fare at completion, (4) releases the hold if
// the trip is cancelled, and (5) records what each bank owes. Every bank-specific call goes through an adapter
// (services/payLater/adapters), so adding a bank never touches this file.
//
// SAFETY MODEL (fail closed everywhere):
//   * a bank with no exposure cap is never used; a bank past its cap, or overdue on settlement, takes no new bookings
//   * the intent is written BEFORE the bank is called, inside a per-bank lock, so the cap cannot be raced
//   * the hold is the fare plus a buffer (capped per trip), so a slightly higher final fare is still covered
//   * "mark paid" must match the amount, and the bank's own paid notice is matched trip by trip
'use strict';
const crypto = require('crypto');
const prisma = require('../lib/prisma');
const { AppError } = require('../middleware/errorHandler');
const { logger } = require('../utils/logger');
const bankOffers = require('./bankOffers.service');
const { normaliseAccount, isValidNuban, last4 } = require('../utils/nuban');
const adapters = require('./payLater/adapters');

const SETTING_KEY = 'bank_pay_later_enabled';
const CACHE_MS = 15 * 1000;
const ADAPTER_TIMEOUT_MS = 8000;
const ELIGIBILITY_TTL_MS = 24 * 3600 * 1000;
const PENDING_TTL_MS = 10 * 60 * 1000;
const INTENT_STALE_MS = 3 * 60 * 1000;
const STALE_UNATTACHED_MS = 10 * 60 * 1000;
const MAX_ATTEMPTS = 5;
const MAX_CODE_ATTEMPTS = 3;
const START_LIMIT = 5;                    // account checks per customer per bank per hour
const START_WINDOW_MS = 3600 * 1000;
const MAX_OPEN_PER_USER = 2;
const DEFAULT_PER_TRIP_CAP = 20000;
const DEFAULT_SETTLEMENT_DAYS = 7;

const reserveBuffer = () => { const b = Number(process.env.PAYLATER_RESERVE_BUFFER); return Number.isFinite(b) && b >= 1 && b <= 2 ? b : 1.2; };
const ENV_DEFAULT = String(process.env.PAYLATER_ENABLED) === 'true';           // used until an admin flips the switch
// Pay later has its OWN switch. The generic credit-offer flag (BANK_CREDIT_OFFERS_ENABLED) is never read or changed here.
const plEnv = () => ({ ...process.env, BANK_CREDIT_OFFERS_ENABLED: 'true' });
let cache = { at: 0, value: null };

const cents = (v) => Math.round(Number(v || 0) * 100);
const round2 = (v) => Math.round(Number(v) * 100) / 100;
const num = (v) => (v === null || v === undefined ? null : Number(v));
const fail = (code, message, status = 409) => { const e = new AppError(message, status); e.code = code; return e; };
const withTimeout = (p, ms = ADAPTER_TIMEOUT_MS) => {
  let t;
  const timeout = new Promise((_, rej) => { t = setTimeout(() => rej(new Error('ADAPTER_TIMEOUT')), ms); });
  return Promise.race([p, timeout]).finally(() => clearTimeout(t));
};

// ── Admin switch ─────────────────────────────────────────────────────────────
const isEnabled = async (force = false) => {
  if (!force && cache.value !== null && Date.now() - cache.at < CACHE_MS) return cache.value;
  let v = cache.value ?? ENV_DEFAULT;
  try {
    const row = await prisma.systemSettings.findUnique({ where: { key: SETTING_KEY } });
    v = row ? (row.value === true || row.value === 'true') : ENV_DEFAULT;
  } catch (err) { logger.warn(`[payLater] could not read the switch, keeping ${v}: ${err.message}`); }
  cache = { at: Date.now(), value: v };
  return v;
};
const setEnabled = async (value, actorId) => {
  const on = value === true;
  await prisma.systemSettings.upsert({
    where: { key: SETTING_KEY }, update: { value: on, updatedBy: actorId || null },
    create: { key: SETTING_KEY, value: on, category: 'bank', description: 'Ride now, pay later (customer-facing)', updatedBy: actorId || null },
  });
  cache = { at: Date.now(), value: on };
  return on;
};
const requireEnabled = async () => { if (!(await isEnabled())) throw fail('PAY_LATER_OFF', 'Pay later is not available right now.', 400); };

// ── Bank safety gate: cap, overdue settlement ────────────────────────────────
/** What the bank currently owes or holds for us, against its cap. `db` may be a transaction client. */
const bankGate = async (db, bank, extra = 0, now = new Date()) => {
  const cap = Number(bank.payLaterExposureCap || 0);
  const days = bank.payLaterSettlementDays || DEFAULT_SETTLEMENT_DAYS;
  const groups = await db.bankPayLaterReservation.groupBy({
    by: ['status'], where: { bankPartnerId: bank.id, status: { in: ['REQUESTED', 'RESERVED', 'REVIEW', 'CONFIRMED'] } }, _sum: { reservedAmount: true, finalAmount: true },
  });
  let exposure = 0;
  for (const g of groups) exposure += g.status === 'CONFIRMED' ? Number(g._sum?.finalAmount || 0) : Number(g._sum?.reservedAmount || 0);
  const oldest = await db.bankPayLaterReservation.findFirst({ where: { bankPartnerId: bank.id, status: 'CONFIRMED' }, orderBy: { confirmedAt: 'asc' }, select: { confirmedAt: true } });
  const oldestDays = oldest?.confirmedAt ? (now.getTime() - new Date(oldest.confirmedAt).getTime()) / 86400000 : 0;
  const overdue = oldestDays > days;
  let reason = null;
  if (cap <= 0) reason = 'NO_CAP'; else if (overdue) reason = 'OVERDUE'; else if (cents(exposure + extra) > cents(cap)) reason = 'CAP_REACHED';
  return { ok: !reason, reason, cap, exposure, utilisation: cap > 0 ? exposure / cap : null, oldestDays, overdue, days };
};

/** The amount the bank is asked to hold: the fare plus a buffer, never above the per-trip cap or the customer's available limit. */
const holdAmount = ({ fare, bank, line }) => {
  const perTrip = Number(bank.payLaterMaxPerTrip || DEFAULT_PER_TRIP_CAP);
  if (cents(fare) > cents(perTrip)) throw fail('PAY_LATER_DECLINED', 'This trip is above the pay-later limit per trip. Choose another way to pay.');
  let hold = Math.min(round2(Number(fare) * reserveBuffer()), perTrip);
  if (line.available !== null && line.available !== undefined) hold = Math.min(hold, Number(line.available));
  if (cents(hold) < cents(fare)) throw fail('PAY_LATER_DECLINED', 'This trip is above your available pay-later limit. Choose another way to pay.');
  return hold;
};

// ── Offers (what the Home banner shows) ──────────────────────────────────────
/** Best rate first: lowest fee, then the admin's priority, then bank name. Offers without a fee go last. */
const rankOffers = (list) => [...list].sort((a, b) => {
  const fa = a.feePercent ?? Infinity; const fb = b.feePercent ?? Infinity;
  if (fa !== fb) return fa - fb;
  if ((b.priority || 0) !== (a.priority || 0)) return (b.priority || 0) - (a.priority || 0);
  return String(a.bankName).localeCompare(String(b.bankName));
});

const lineState = (line, now = new Date()) => {
  if (!line) return 'UNCHECKED';
  if (line.status === 'PENDING') {
    if (new Date(line.checkedAt).getTime() + PENDING_TTL_MS <= now.getTime()) return 'UNCHECKED';
    return line.verificationRef ? 'OTP_REQUIRED' : 'PENDING';        // OTP_REQUIRED: the bank sent a code to the phone on the account
  }
  if (line.status === 'ELIGIBLE') return line.expiresAt && new Date(line.expiresAt) > now ? 'ELIGIBLE' : 'UNCHECKED';
  return line.status === 'INELIGIBLE' ? 'INELIGIBLE' : 'UNCHECKED';
};

const toPayLaterOffer = ({ offer, campaign, bank, line }, now) => {
  const state = lineState(line, now);
  return {
    offerId: offer.id, bankId: bank.id, bankName: bank.displayName, logoUrl: bank.logoUrl || null, isTest: bank.payLaterAdapter === 'TEST_BANK',
    title: offer.title, description: offer.shortDescription || null, terms: offer.termsAndConditions, disclaimer: bankOffers.disclaimerFor(offer),
    feePercent: num(offer.payLaterFeePercent), repayDays: offer.payLaterRepayDays ?? null, maxLimit: num(offer.payLaterMaxLimit),
    currency: campaign.currency || 'NGN', priority: offer.displayPriority || 0,
    verification: bank.payLaterVerification === 'NONE' ? 'NONE' : 'OTP', bankCode: bank.nubanBankCode || null,
    accountLast4: ['OTP_REQUIRED', 'ELIGIBLE'].includes(state) ? line.accountLast4 || null : null,
    state, available: state === 'ELIGIBLE' ? num(line.available) : null, creditLineId: state === 'ELIGIBLE' ? line.id : null,
    reason: state === 'INELIGIBLE' ? line.reason || null : null,
  };
};

const OFFER_WHERE = (now, countryCode) => ({
  offerType: 'DEFERRED_PAYMENT', isPublished: true,
  campaign: { status: { in: ['ACTIVE', 'SCHEDULED'] }, startsAt: { lte: now }, endsAt: { gt: now }, bankPartner: { status: 'ACTIVE', countryCode, payLaterAdapter: { not: null } } },
});

const listOffers = async (user, now = new Date()) => {
  if (!(await isEnabled())) return { enabled: false, offers: [] };
  const rows = await prisma.bankOffer.findMany({ where: OFFER_WHERE(now, user.countryCode || 'NG'), include: { campaign: { include: { bankPartner: true } } }, take: 50 });
  const lines = await prisma.bankCreditLine.findMany({ where: { userId: user.id } });
  const byBank = new Map(lines.map((l) => [l.bankPartnerId, l]));
  const gates = new Map();
  const out = [];
  for (const r of rows) {
    const { campaign, ...offer } = r; const { bankPartner: bank, ...c } = campaign;
    if (!adapters.get(bank.payLaterAdapter)) continue;
    if (!bankOffers.isDisplayable({ offer, campaign: c, bank }, now, plEnv()).ok) continue;
    if (!gates.has(bank.id)) gates.set(bank.id, await bankGate(prisma, bank, 0, now));
    if (!gates.get(bank.id).ok) continue;                      // paused for safety (no cap, cap reached, or overdue): not offered
    out.push(toPayLaterOffer({ offer, campaign: c, bank, line: byBank.get(bank.id) }, now));
  }
  return { enabled: true, offers: rankOffers(out) };
};

const loadPayLaterOffer = async (offerId, now = new Date()) => {
  const offer = offerId ? await prisma.bankOffer.findUnique({ where: { id: offerId }, include: { campaign: { include: { bankPartner: true } } } }) : null;
  if (!offer || offer.offerType !== 'DEFERRED_PAYMENT') throw new AppError('This offer is not available.', 404);
  const { campaign, ...o } = offer; const { bankPartner: bank, ...c } = campaign;
  if (!bankOffers.isDisplayable({ offer: o, campaign: c, bank }, now, plEnv()).ok) throw new AppError('This offer is not available.', 404);
  const adapter = adapters.get(bank.payLaterAdapter);
  if (!adapter) throw new AppError('This bank is not connected for pay later yet.', 503);
  return { offer: o, campaign: c, bank, adapter };
};

// ── Eligibility (customer taps "Check eligibility"; the bank may answer now or later) ──
const bankSafeUser = (u) => ({ id: u.id, email: u.email || null, phone: u.phone || null, firstName: u.firstName || null, lastName: u.lastName || null });

/** Max 5 account checks per customer per bank per hour, so account numbers and codes cannot be guessed at scale. */
const startWindow = (existing, now) => {
  const inWindow = existing?.startWindowAt && now.getTime() - new Date(existing.startWindowAt).getTime() < START_WINDOW_MS;
  if (inWindow && (existing.startCount || 0) >= START_LIMIT) throw fail('PAY_LATER_TOO_MANY', 'Too many attempts. Please try again in an hour.', 429);
  return inWindow ? { startCount: (existing.startCount || 0) + 1, startWindowAt: existing.startWindowAt } : { startCount: 1, startWindowAt: now };
};

/** Saves the bank's answer (instant, after the code, or "I will tell you later"). */
const saveDecision = async ({ user, offer, campaign, bank, res, requestRef, now, extra = {} }) => {
  const base = { offerId: offer.id, currency: res?.currency || campaign.currency || 'NGN', feePercent: num(offer.payLaterFeePercent), repayDays: offer.payLaterRepayDays ?? null, consentAt: now, checkedAt: now, verificationRef: null, verifyAttempts: 0, ...extra };
  let data;
  if (res?.pending === true) {
    data = { ...base, status: 'PENDING', pendingRef: requestRef, creditLimit: null, available: null, reason: null, externalRef: res.externalRef || null, expiresAt: new Date(now.getTime() + PENDING_TTL_MS) };
  } else {
    const eligible = res?.eligible === true;
    data = { ...base, status: eligible ? 'ELIGIBLE' : 'INELIGIBLE', pendingRef: null,
      creditLimit: eligible ? res.limit ?? null : null, available: eligible ? (res.available ?? res.limit ?? null) : null,
      externalRef: res?.externalRef || null, reason: eligible ? null : String(res?.reason || 'Not eligible at this time.').slice(0, 200),
      expiresAt: eligible ? (res.expiresAt ? new Date(res.expiresAt) : new Date(now.getTime() + ELIGIBILITY_TTL_MS)) : null };
  }
  const line = await prisma.bankCreditLine.upsert({ where: { userId_bankPartnerId: { userId: user.id, bankPartnerId: bank.id } }, update: data, create: { userId: user.id, bankPartnerId: bank.id, ...data } });
  return toPayLaterOffer({ offer, campaign, bank, line }, now);
};

/**
 * Step 1. The customer gives their account number at the partner bank (after agreeing to share it).
 *  - verification OTP (default): the bank texts a one-time code to the phone registered on that account; the customer enters it next.
 *  - verification NONE: the bank matches the account to the customer behind the scenes and answers straight away.
 * The full account number is sent to the bank and is NEVER stored or logged here (last 4 digits only, for display).
 * The bank owns proof of ownership: our check digit test only catches typing mistakes.
 */
const checkEligibility = async (user, offerId, input = {}, now = new Date()) => {
  await requireEnabled();
  const { offer, campaign, bank, adapter } = await loadPayLaterOffer(offerId, now);
  const account = normaliseAccount(input.accountNumber);
  if (!isValidNuban(account, bank.nubanBankCode)) throw new AppError('Enter a valid 10-digit account number.', 400);
  const where = { userId_bankPartnerId: { userId: user.id, bankPartnerId: bank.id } };
  const existing = await prisma.bankCreditLine.findUnique({ where });
  if (existing && lineState(existing, now) === 'PENDING') return toPayLaterOffer({ offer, campaign, bank, line: existing }, now);   // the bank is still reviewing
  const rate = startWindow(existing, now);
  const requestRef = `PLE-${crypto.randomUUID()}`;
  const me = bankSafeUser(user);
  const ctxOffer = { ...offer, campaign };

  if (bank.payLaterVerification !== 'NONE') {
    if (typeof adapter.startVerification !== 'function') throw fail('PAY_LATER_UNAVAILABLE', 'This bank is not ready for pay later yet.', 503);
    let started;
    try { started = await withTimeout(adapter.startVerification({ user: me, accountNumber: account, bank, offer: ctxOffer, requestRef, now })); }
    catch (err) { logger.warn(`[payLater] verification start failed (${bank.displayName}): ${err.message}`); throw fail('PAY_LATER_UNAVAILABLE', 'The bank could not be reached. Please try again in a moment.', 503); }
    // One generic answer for "no such account", "not yours" and "cannot send a code": never reveal which accounts exist.
    if (!started?.ok || !started.verificationRef) throw fail('PAY_LATER_ACCOUNT_REJECTED', 'We could not verify that account. Check the number and try again.', 422);
    const data = { offerId: offer.id, status: 'PENDING', verificationRef: started.verificationRef, verifyAttempts: 0, pendingRef: null, accountLast4: last4(account),
      currency: campaign.currency || 'NGN', feePercent: num(offer.payLaterFeePercent), repayDays: offer.payLaterRepayDays ?? null,
      creditLimit: null, available: null, reason: null, consentAt: now, checkedAt: now, expiresAt: new Date(now.getTime() + PENDING_TTL_MS), ...rate };
    const line = await prisma.bankCreditLine.upsert({ where, update: data, create: { userId: user.id, bankPartnerId: bank.id, ...data } });
    return toPayLaterOffer({ offer, campaign, bank, line }, now);
  }

  let res;
  try { res = await withTimeout(adapter.checkEligibility({ user: me, accountNumber: account, offer: ctxOffer, bank, requestRef, now })); }
  catch (err) { logger.warn(`[payLater] eligibility check failed (${bank.displayName}): ${err.message}`); throw fail('PAY_LATER_UNAVAILABLE', 'The bank could not be reached. Please try again in a moment.', 503); }
  return saveDecision({ user, offer, campaign, bank, res, requestRef, now, extra: { accountLast4: last4(account), ...rate } });
};

/** Step 2 (OTP banks). The customer types the code the bank texted. Three wrong tries and they must start again. */
const verifyCode = async (user, offerId, code, now = new Date()) => {
  await requireEnabled();
  const { offer, campaign, bank, adapter } = await loadPayLaterOffer(offerId, now);
  const where = { userId_bankPartnerId: { userId: user.id, bankPartnerId: bank.id } };
  const line = await prisma.bankCreditLine.findUnique({ where });
  if (!line || lineState(line, now) !== 'OTP_REQUIRED') throw fail('PAY_LATER_START_AGAIN', 'That code has expired. Please start again.', 409);
  if (typeof adapter.verifyCode !== 'function') throw fail('PAY_LATER_UNAVAILABLE', 'This bank is not ready for pay later yet.', 503);
  const requestRef = `PLE-${crypto.randomUUID()}`;
  let res;
  try { res = await withTimeout(adapter.verifyCode({ user: bankSafeUser(user), verificationRef: line.verificationRef, code: String(code), offer: { ...offer, campaign }, bank, requestRef, now })); }
  catch (err) { logger.warn(`[payLater] code check failed (${bank.displayName}): ${err.message}`); throw fail('PAY_LATER_UNAVAILABLE', 'The bank could not be reached. Please try again in a moment.', 503); }
  if (!res?.verified) {
    const attempts = (line.verifyAttempts || 0) + 1;
    if (attempts >= MAX_CODE_ATTEMPTS) {
      await prisma.bankCreditLine.update({ where: { id: line.id }, data: { status: 'INELIGIBLE', verificationRef: null, verifyAttempts: attempts, reason: 'Too many wrong codes. Please start again.', checkedAt: now, expiresAt: null } });
      throw fail('PAY_LATER_START_AGAIN', 'Too many wrong codes. Please start again.', 409);
    }
    await prisma.bankCreditLine.update({ where: { id: line.id }, data: { verifyAttempts: attempts } });
    throw fail('PAY_LATER_BAD_CODE', `That code is not right. ${MAX_CODE_ATTEMPTS - attempts} ${MAX_CODE_ATTEMPTS - attempts === 1 ? 'try' : 'tries'} left.`, 400);
  }
  return saveDecision({ user, offer, campaign, bank, res, requestRef, now, extra: { accountLast4: line.accountLast4 } });
};

/** Eligible lines the customer can pay with at booking (what the payment selector lists). */
const myLines = async (user, now = new Date()) => {
  if (!(await isEnabled())) return [];
  const lines = await prisma.bankCreditLine.findMany({ where: { userId: user.id, status: 'ELIGIBLE', expiresAt: { gt: now } } });
  const out = [];
  for (const line of lines) {
    try {
      const { offer, bank } = await loadPayLaterOffer(line.offerId, now);
      if (!(await bankGate(prisma, bank, 0, now)).ok) continue;
      out.push({ creditLineId: line.id, bankName: bank.displayName, isTest: bank.payLaterAdapter === 'TEST_BANK', available: num(line.available), currency: line.currency, feePercent: num(offer.payLaterFeePercent), repayDays: offer.payLaterRepayDays ?? null, priority: 0 });
    } catch { /* the offer or bank is no longer live: not offered */ }
  }
  return rankOffers(out).map(({ priority, ...l }) => l);
};

// ── Booking: intent → bank hold → (trip) → confirm | release ─────────────────
const settleIntent = (id, data) => prisma.bankPayLaterReservation.update({ where: { id }, data });

const reserveForBooking = async ({ user, creditLineId, idempotencyKey, amount, currency, now = new Date() }) => {
  await requireEnabled();
  const existing = await prisma.bankPayLaterReservation.findUnique({ where: { idempotencyKey } });
  if (existing) {
    if (existing.userId !== user.id) throw new AppError('Invalid request.', 400);
    if (existing.status === 'RESERVED' && !existing.rideId && !existing.deliveryId) return existing;     // the app retried the same booking
    throw fail('PAY_LATER_REUSED', 'This booking was already submitted. Please try again.');
  }
  const line = creditLineId ? await prisma.bankCreditLine.findUnique({ where: { id: creditLineId } }) : null;
  if (!line || line.userId !== user.id || line.status !== 'ELIGIBLE' || !line.expiresAt || new Date(line.expiresAt) <= now) {
    throw fail('PAY_LATER_NOT_ELIGIBLE', 'Please check your pay-later eligibility again, or choose another way to pay.');
  }
  if (line.currency !== currency) throw fail('PAY_LATER_NOT_ELIGIBLE', 'Pay later is not available in this currency.');
  const { bank, adapter } = await loadPayLaterOffer(line.offerId, now);
  const hold = holdAmount({ fare: amount, bank, line });
  const me = bankSafeUser(user);

  // Write the intent FIRST, inside a per-bank lock: the cap check and the row that uses it are one atomic step.
  let intent;
  try {
    intent = await prisma.$transaction(async (tx) => {
      await tx.$executeRaw`SELECT pg_advisory_xact_lock(hashtext(${bank.id}))`;
      const gate = await bankGate(tx, bank, hold, now);
      if (!gate.ok) {
        logger.warn(`[payLater] ${bank.displayName} refused new booking: ${gate.reason} (exposure ${gate.exposure} of cap ${gate.cap})`);
        throw fail('PAY_LATER_DECLINED', 'Pay later is not available for this trip right now. Choose another way to pay.');
      }
      const open = await tx.bankPayLaterReservation.count({ where: { userId: user.id, status: { in: ['REQUESTED', 'RESERVED'] } } });
      if (open >= MAX_OPEN_PER_USER) throw fail('PAY_LATER_DECLINED', 'You already have a trip waiting on pay later. Finish or cancel it first.');
      return tx.bankPayLaterReservation.create({ data: { userId: user.id, bankPartnerId: bank.id, creditLineId: line.id, offerId: line.offerId, idempotencyKey, reservedAmount: hold, currency, status: 'REQUESTED' } });
    });
  } catch (err) {
    if (err?.code === 'P2002') throw fail('PAY_LATER_REUSED', 'This booking was already submitted. Please try again.');
    throw err;
  }

  let res;
  try { res = await withTimeout(adapter.reserve({ user: me, creditLine: line, amount: hold, currency, reference: idempotencyKey })); }
  catch (err) {
    logger.warn(`[payLater] reserve failed: ${err.message}`);
    // The bank may or may not hold the fare. The reference is idempotent: ask it to let go; the reconcile job retries if this fails too.
    const undone = await Promise.resolve(adapter.release({ user: me, creditLine: line, reference: idempotencyKey, bankRef: null, reservedAmount: hold })).then((r) => r?.ok !== false).catch(() => false);
    await settleIntent(intent.id, undone ? { status: 'RELEASED', releasedAt: new Date(), failureReason: 'BANK_UNREACHABLE' } : { failureReason: 'BANK_UNREACHABLE' }).catch(() => {});
    throw fail('PAY_LATER_UNAVAILABLE', 'The bank could not be reached. Choose another way to pay, or try again.', 503);
  }
  if (!res?.ok) {
    await settleIntent(intent.id, { status: 'RELEASED', releasedAt: new Date(), failureReason: String(res?.reason || 'DECLINED').slice(0, 100) }).catch(() => {});
    throw fail('PAY_LATER_DECLINED', 'Your bank could not approve this trip on pay later. Choose another way to pay.');
  }
  const reservation = await settleIntent(intent.id, { status: 'RESERVED', bankRef: res.bankRef || null });
  if (res.remaining !== undefined && res.remaining !== null) await prisma.bankCreditLine.update({ where: { id: line.id }, data: { available: res.remaining } }).catch(() => {});
  return reservation;
};

/** Called by the booking endpoints. Returns null for any other payment method; { reservationId } for pay later. */
const prepareBooking = async ({ user, body, amount, currency, isOrg }) => {
  if (String(body?.paymentMethod || '').toUpperCase() !== 'BANK_PAY_LATER') return null;
  if (isOrg) throw new AppError('Pay later cannot be combined with a company-paid trip.', 400);   // deliberate: one payer per trip, never two
  const p = body.payLater || {};
  if (!p.creditLineId || !p.idempotencyKey) throw new AppError('Pay-later details are missing. Please check your eligibility and try again.', 400);
  const r = await reserveForBooking({ user, creditLineId: p.creditLineId, idempotencyKey: String(p.idempotencyKey), amount, currency });
  return { reservationId: r.id };
};

/** Runs the trip creation; if it fails the bank hold is released, if it works the hold is attached to the trip. */
const guard = async (plan, create, kind = 'ride') => {
  let result;
  try { result = await create(); }
  catch (err) { if (plan) await releaseReservation(plan.reservationId, 'TRIP_CREATE_FAILED').catch(() => {}); throw err; }
  if (plan) await prisma.bankPayLaterReservation.update({ where: { id: plan.reservationId }, data: kind === 'delivery' ? { deliveryId: result.id } : { rideId: result.id } });
  return result;
};

const ctx = async (r) => {
  const [line, bank, user] = await Promise.all([
    prisma.bankCreditLine.findUnique({ where: { id: r.creditLineId } }),
    prisma.bankPartner.findUnique({ where: { id: r.bankPartnerId } }),
    prisma.user.findUnique({ where: { id: r.userId }, select: { id: true, email: true, phone: true, firstName: true, lastName: true } }),
  ]);
  return { line, bank, user, adapter: adapters.get(bank?.payLaterAdapter) };
};

const noteFailure = async (r, reason) => {
  const attempts = (r.attempts || 0) + 1;
  const toReview = attempts >= MAX_ATTEMPTS;
  await prisma.bankPayLaterReservation.update({ where: { id: r.id }, data: { attempts, failureReason: String(reason).slice(0, 200), ...(toReview ? { status: 'REVIEW' } : {}) } }).catch(() => {});
  if (toReview) logger.error(`[payLater] reservation ${r.id} needs review after ${attempts} failed attempts: ${reason}`);
  return toReview;
};

const releaseReservation = async (id, reason = 'RELEASED') => {
  const r = await prisma.bankPayLaterReservation.findUnique({ where: { id } });
  if (!r || !['RESERVED', 'REQUESTED'].includes(r.status)) return r;
  const { line, user, adapter } = await ctx(r);
  if (!adapter) { await noteFailure(r, 'NO_ADAPTER'); return r; }
  let res;
  try { res = await withTimeout(adapter.release({ user, creditLine: line, bankRef: r.bankRef, reference: r.idempotencyKey, reservedAmount: Number(r.reservedAmount) })); }
  catch (err) { await noteFailure(r, err.message); return r; }      // stays open: the reconcile job retries
  if (res?.ok === false) { await noteFailure(r, res.reason || 'RELEASE_REFUSED'); return r; }
  const updated = await prisma.bankPayLaterReservation.update({ where: { id }, data: { status: 'RELEASED', releasedAt: new Date(), failureReason: reason === 'RELEASED' ? null : reason } });
  if (res?.remaining !== undefined && res.remaining !== null && line) await prisma.bankCreditLine.update({ where: { id: line.id }, data: { available: res.remaining } }).catch(() => {});
  return updated;
};
const releaseForRide = async (rideId) => { const r = await prisma.bankPayLaterReservation.findUnique({ where: { rideId } }); return r ? releaseReservation(r.id, 'TRIP_CANCELLED') : null; };
const releaseForDelivery = async (deliveryId) => { const r = await prisma.bankPayLaterReservation.findUnique({ where: { deliveryId } }); return r ? releaseReservation(r.id, 'TRIP_CANCELLED') : null; };

/** The bank is only ever asked for what it agreed to hold. A higher final fare is a recorded shortfall for staff, never a surprise debit. */
const confirmReservation = async (r, finalAmount) => {
  if (!r || r.status !== 'RESERVED') return r;
  const { line, user, adapter } = await ctx(r);
  if (!adapter) { await noteFailure(r, 'NO_ADAPTER'); return r; }
  const charge = Math.min(Number(finalAmount), Number(r.reservedAmount));
  const shortfall = round2(Math.max(0, Number(finalAmount) - Number(r.reservedAmount)));
  let res;
  try { res = await withTimeout(adapter.confirm({ user, creditLine: line, bankRef: r.bankRef, reference: r.idempotencyKey, reservedAmount: Number(r.reservedAmount), finalAmount: charge })); }
  catch (err) { await noteFailure(r, err.message); return r; }
  if (!res?.ok) { await noteFailure(r, res?.reason || 'CONFIRM_REFUSED'); return r; }
  if (shortfall > 0) logger.error(`[payLater] SHORTFALL of ${shortfall} on reservation ${r.id}: the fare exceeded the hold`);
  const updated = await prisma.bankPayLaterReservation.update({ where: { id: r.id }, data: { status: 'CONFIRMED', finalAmount: charge, confirmedAt: new Date(), failureReason: shortfall > 0 ? `SHORTFALL:${shortfall.toFixed(2)}` : null } });
  if (res.remaining !== undefined && res.remaining !== null && line) await prisma.bankCreditLine.update({ where: { id: line.id }, data: { available: res.remaining } }).catch(() => {});
  return updated;
};
const confirmForRide = async (rideId, finalAmount) => confirmReservation(await prisma.bankPayLaterReservation.findUnique({ where: { rideId } }), finalAmount);
const confirmForDelivery = async (deliveryId, finalAmount) => confirmReservation(await prisma.bankPayLaterReservation.findUnique({ where: { deliveryId } }), finalAmount);

/** Safety net (every couple of minutes): frees stale holds, finishes failed confirmations, flags what needs a person. */
const reconcile = async (now = new Date()) => {
  const out = { released: 0, confirmed: 0, retried: 0, review: 0 };
  const stale = await prisma.bankPayLaterReservation.findMany({ where: { OR: [
    { status: 'REQUESTED', createdAt: { lt: new Date(now.getTime() - INTENT_STALE_MS) } },
    { status: 'RESERVED', rideId: null, deliveryId: null, createdAt: { lt: new Date(now.getTime() - STALE_UNATTACHED_MS) } },
  ] }, take: 50 });
  for (const r of stale) { const u = await releaseReservation(r.id, 'NEVER_ATTACHED'); if (u?.status === 'RELEASED') out.released++; }

  const open = await prisma.bankPayLaterReservation.findMany({ where: { status: 'RESERVED', OR: [{ rideId: { not: null } }, { deliveryId: { not: null } }] }, take: 100 });
  const rideIds = open.map((r) => r.rideId).filter(Boolean); const deliveryIds = open.map((r) => r.deliveryId).filter(Boolean);
  const [rides, deliveries] = await Promise.all([
    rideIds.length ? prisma.ride.findMany({ where: { id: { in: rideIds } }, select: { id: true, status: true, actualFare: true, estimatedFare: true } }) : [],
    deliveryIds.length && prisma.delivery ? prisma.delivery.findMany({ where: { id: { in: deliveryIds } }, select: { id: true, status: true, actualFee: true, estimatedFee: true } }) : [],
  ]);
  const rideBy = new Map(rides.map((x) => [x.id, x])); const delBy = new Map(deliveries.map((x) => [x.id, x]));
  for (const r of open) {
    const ride = r.rideId ? rideBy.get(r.rideId) : null; const del = r.deliveryId ? delBy.get(r.deliveryId) : null;
    const status = ride?.status || del?.status;
    if (!status) continue;
    if (status === 'CANCELLED') { const u = await releaseReservation(r.id, 'TRIP_CANCELLED'); if (u?.status === 'RELEASED') out.released++; }
    else if (status === 'COMPLETED' || status === 'DELIVERED') {
      const fare = ride ? (ride.actualFare ?? ride.estimatedFare) : (del.actualFee ?? del.estimatedFee);
      const u = await confirmReservation(r, fare); out.retried++; if (u?.status === 'CONFIRMED') out.confirmed++;
    } else if (del && ['FAILED', 'RETURNED'].includes(status)) {      // who pays for a failed parcel is a business decision: a person decides
      await prisma.bankPayLaterReservation.update({ where: { id: r.id }, data: { status: 'REVIEW', failureReason: `DELIVERY_${status}` } }).catch(() => {}); out.review++;
    }
  }
  return out;
};

// ── Settlement: money coming back from the bank ──────────────────────────────
const markSettled = async (rows, reference, now) => {
  const rideIds = rows.map((r) => r.rideId).filter(Boolean); const deliveryIds = rows.map((r) => r.deliveryId).filter(Boolean);
  await prisma.$transaction([
    prisma.bankPayLaterReservation.updateMany({ where: { id: { in: rows.map((r) => r.id) }, status: 'CONFIRMED' }, data: { status: 'SETTLED', settledAt: now, settlementRef: String(reference).trim().slice(0, 100) } }),
    ...(rideIds.length ? [prisma.payment.updateMany({ where: { rideId: { in: rideIds }, method: 'BANK_PAY_LATER' }, data: { status: 'COMPLETED', settledAt: now } })] : []),
    ...(deliveryIds.length ? [prisma.payment.updateMany({ where: { deliveryId: { in: deliveryIds }, method: 'BANK_PAY_LATER' }, data: { status: 'COMPLETED', settledAt: now } })] : []),
  ]);
};

/** Staff records that a bank paid. The amount entered must equal what those trips add up to, and a reference can only be used once. */
const settle = async ({ bankPartnerId, reference, amount, upTo, actorId, now = new Date() }) => {
  if (!reference || String(reference).trim().length < 4) throw new AppError('Enter the bank payment reference.', 400);
  if (!Number.isFinite(Number(amount)) || Number(amount) <= 0) throw new AppError('Enter the amount the bank paid.', 400);
  if (await prisma.bankPayLaterReservation.findFirst({ where: { bankPartnerId, settlementRef: String(reference).trim() }, select: { id: true } })) throw new AppError('That payment reference was already used.', 409);
  const cutoff = upTo ? new Date(upTo) : now;
  const rows = await prisma.bankPayLaterReservation.findMany({ where: { bankPartnerId, status: 'CONFIRMED', confirmedAt: { lte: cutoff } }, select: { id: true, rideId: true, deliveryId: true, finalAmount: true } });
  const total = round2(rows.reduce((s, r) => s + Number(r.finalAmount || 0), 0));
  if (!rows.length) throw new AppError('There are no confirmed trips to settle for that period.', 409);
  if (cents(total) !== cents(amount)) throw new AppError(`The amount does not match: those ${rows.length} trips add up to ${total.toFixed(2)}, not ${Number(amount).toFixed(2)}.`, 409);
  await markSettled(rows, reference, now);
  logger.info(`[payLater] settled ${rows.length} trips (${total}) for bank ${bankPartnerId}, ref ${reference}, by ${actorId || 'system'}`);
  return { settled: rows.length, total };
};

// ── The response box: what a bank tells us, after its signature has been verified ─────
const notifyUser = (userId, title, message) =>
  Promise.resolve().then(() => require('./notification.service').notify({ userId, title, message, type: 'pay_later', data: { route: 'notifications' } })).catch(() => {});

const EVENTS = ['eligibility.decided', 'credit.revoked', 'settlement.paid'];

const applyBankEvent = async ({ bankPartnerId, body, now = new Date() }) => {
  const type = String(body?.event || ''); const eventId = String(body?.eventId || '');
  if (!EVENTS.includes(type)) throw new AppError(`event must be one of ${EVENTS.join(', ')}.`, 400);
  if (eventId.length < 8 || eventId.length > 100) throw new AppError('eventId must be 8 to 100 characters.', 400);
  try { await prisma.bankPayLaterEvent.create({ data: { bankPartnerId, eventId, type } }); }
  catch (err) { if (err?.code === 'P2002') return { duplicate: true }; throw err; }              // the same message twice: acknowledged, applied once
  try {
    if (type === 'eligibility.decided') return await applyEligibility({ bankPartnerId, body, now });
    if (type === 'credit.revoked') {
      if (!body.customerRef) throw new AppError('customerRef is required.', 400);
      const r = await prisma.bankCreditLine.updateMany({ where: { bankPartnerId, externalRef: String(body.customerRef) }, data: { status: 'REVOKED', available: null, expiresAt: now } });
      return { revoked: r.count };
    }
    return await applyPaidNotice({ bankPartnerId, body, now });
  } catch (err) {
    await prisma.bankPayLaterEvent.delete({ where: { bankPartnerId_eventId: { bankPartnerId, eventId } } }).catch(() => {});   // let the bank's retry through
    throw err;
  }
};

const applyEligibility = async ({ bankPartnerId, body, now }) => {
  const ref = String(body.requestRef || '');
  const line = ref ? await prisma.bankCreditLine.findUnique({ where: { pendingRef: ref } }) : null;
  if (!line || line.bankPartnerId !== bankPartnerId) throw new AppError('Unknown requestRef.', 404);     // a bank can only answer its own requests
  if (line.status !== 'PENDING') return { ignored: true, status: line.status };
  const decision = String(body.decision || '').toUpperCase();
  if (!['ELIGIBLE', 'DECLINED'].includes(decision)) throw new AppError('decision must be ELIGIBLE or DECLINED.', 400);
  if (decision === 'ELIGIBLE') {
    const limit = Number(body.limit);
    if (!Number.isFinite(limit) || limit <= 0) throw new AppError('limit must be a positive number for ELIGIBLE.', 400);
    const available = body.available === undefined ? limit : Number(body.available);
    if (!Number.isFinite(available) || available < 0 || available > limit) throw new AppError('available must be between 0 and the limit.', 400);
    await prisma.bankCreditLine.update({ where: { id: line.id }, data: { status: 'ELIGIBLE', creditLimit: limit, available, currency: body.currency || line.currency, externalRef: body.customerRef ? String(body.customerRef) : line.externalRef, reason: null, pendingRef: null, checkedAt: now, expiresAt: body.expiresAt ? new Date(body.expiresAt) : new Date(now.getTime() + ELIGIBILITY_TTL_MS) } });
    await notifyUser(line.userId, 'Pay later approved', 'Your bank approved you. Choose Pay later when you book a ride.');
    return { status: 'ELIGIBLE' };
  }
  await prisma.bankCreditLine.update({ where: { id: line.id }, data: { status: 'INELIGIBLE', reason: String(body.reason || 'The bank could not approve you at this time.').slice(0, 200), pendingRef: null, creditLimit: null, available: null, expiresAt: null, checkedAt: now } });
  await notifyUser(line.userId, 'Pay later', 'The bank could not approve pay later for you right now. You can still pay another way.');
  return { status: 'INELIGIBLE' };
};

const applyPaidNotice = async ({ bankPartnerId, body, now }) => {
  const refs = Array.isArray(body.tripRefs) ? [...new Set(body.tripRefs.map(String))] : [];
  if (!body.reference || !refs.length) throw new AppError('reference and tripRefs are required.', 400);
  const rows = await prisma.bankPayLaterReservation.findMany({ where: { bankPartnerId, status: 'CONFIRMED', bankRef: { in: refs } }, select: { id: true, rideId: true, deliveryId: true, finalAmount: true } });
  const total = round2(rows.reduce((s, r) => s + Number(r.finalAmount || 0), 0));
  if (rows.length !== refs.length || cents(total) !== cents(body.amount)) {
    logger.error(`[payLater] bank ${bankPartnerId} paid notice does not match (${rows.length}/${refs.length} trips, ${total} vs ${body.amount}); not applied`);
    throw new AppError('The paid notice does not match our records. It was not applied.', 422);
  }
  await markSettled(rows, body.reference, now);
  return { settled: rows.length, total };
};

// ── Admin: limits, exposure, Test Bank ───────────────────────────────────────
const setBankLimits = async ({ bankPartnerId, exposureCap, maxPerTrip, settlementDays, verification, nubanBankCode }) => {
  const cap = Number(exposureCap); const per = Number(maxPerTrip); const days = Number(settlementDays);
  if (!Number.isFinite(cap) || cap < 0) throw new AppError('The exposure cap must be 0 or more.', 400);
  if (!Number.isFinite(per) || per <= 0) throw new AppError('The per-trip limit must be more than 0.', 400);
  if (!Number.isInteger(days) || days < 1 || days > 60) throw new AppError('Settlement days must be between 1 and 60.', 400);
  const data = { payLaterExposureCap: cap, payLaterMaxPerTrip: per, payLaterSettlementDays: days };
  if (verification !== undefined && verification !== null && verification !== '') {
    if (!['OTP', 'NONE'].includes(verification)) throw new AppError('Verification must be OTP or NONE.', 400);
    data.payLaterVerification = verification;
  }
  if (nubanBankCode !== undefined && nubanBankCode !== null) {
    const c = String(nubanBankCode).trim();
    if (c && !/^\d{3}$/.test(c)) throw new AppError('The bank code must be 3 digits (or empty).', 400);
    data.nubanBankCode = c || null;
  }
  return prisma.bankPartner.update({ where: { id: bankPartnerId }, data, select: { id: true } });
};

const exposure = async (now = new Date()) => {
  const banks = await prisma.bankPartner.findMany({ where: { payLaterAdapter: { not: null } }, select: { id: true, displayName: true, payLaterAdapter: true, payLaterExposureCap: true, payLaterMaxPerTrip: true, payLaterSettlementDays: true, payLaterVerification: true, nubanBankCode: true } });
  const out = [];
  for (const b of banks) {
    const gate = await bankGate(prisma, b, 0, now);
    const groups = await prisma.bankPayLaterReservation.groupBy({ by: ['status'], where: { bankPartnerId: b.id }, _sum: { reservedAmount: true, finalAmount: true }, _count: { _all: true } });
    const row = { bankPartnerId: b.id, bank: b.displayName, isTest: b.payLaterAdapter === 'TEST_BANK', reserved: 0, owed: 0, review: 0, settled: 0, trips: 0,
      verification: b.payLaterVerification || 'OTP', nubanBankCode: b.nubanBankCode || null, cap: gate.cap, maxPerTrip: Number(b.payLaterMaxPerTrip || DEFAULT_PER_TRIP_CAP), settlementDays: gate.days, utilisation: gate.utilisation, oldestDays: Math.round(gate.oldestDays * 10) / 10, overdue: gate.overdue, paused: gate.reason, shortfalls: 0 };
    for (const g of groups) {
      if (['REQUESTED', 'RESERVED'].includes(g.status)) row.reserved += Number(g._sum?.reservedAmount || 0);
      if (g.status === 'CONFIRMED') { row.owed += Number(g._sum?.finalAmount || 0); row.trips += g._count._all; }
      if (g.status === 'REVIEW') row.review += g._count._all;
      if (g.status === 'SETTLED') row.settled += Number(g._sum?.finalAmount || 0);
    }
    row.shortfalls = await prisma.bankPayLaterReservation.count({ where: { bankPartnerId: b.id, failureReason: { startsWith: 'SHORTFALL' } } });
    out.push(row);
  }
  return out;
};

const ensureTestBank = async ({ actorId, active }) => {
  const now = new Date(); const day = 86400000;
  let bank = await prisma.bankPartner.findFirst({ where: { payLaterAdapter: 'TEST_BANK' } });
  const limits = { payLaterExposureCap: 500000, payLaterMaxPerTrip: 20000, payLaterSettlementDays: 7 };
  if (!bank) {
    bank = await prisma.bankPartner.create({ data: {
      legalName: 'Test Bank (simulation only)', displayName: 'Test Bank', countryCode: 'NG', status: active ? 'ACTIVE' : 'PAUSED',
      agreementReference: 'SIMULATION-ONLY', agreementStartAt: new Date(now.getTime() - day), agreementEndAt: new Date(now.getTime() + 365 * day), payLaterAdapter: 'TEST_BANK', ...limits,
    } });
  } else if (bank.status !== (active ? 'ACTIVE' : 'PAUSED')) {
    bank = await prisma.bankPartner.update({ where: { id: bank.id }, data: { status: active ? 'ACTIVE' : 'PAUSED' } });
  }
  let campaign = await prisma.bankCampaign.findUnique({ where: { campaignCode: 'RSC-TESTBANK' } });
  if (!campaign) {
    campaign = await prisma.bankCampaign.create({ data: {
      bankPartnerId: bank.id, name: 'Test Bank: ride now, pay later (simulation)', campaignCode: 'RSC-TESTBANK', status: 'ACTIVE',
      startsAt: new Date(now.getTime() - day), endsAt: new Date(now.getTime() + 365 * day), createdById: actorId, approvedById: actorId, approvedAt: now,
    } });
  }
  let offer = await prisma.bankOffer.findFirst({ where: { campaignId: campaign.id, offerType: 'DEFERRED_PAYMENT' } });
  if (!offer) {
    offer = await prisma.bankOffer.create({ data: {
      campaignId: campaign.id, title: 'Ride now, pay later', shortDescription: 'Simulation only. No real credit is given.',
      termsAndConditions: 'This is a Test Bank simulation used to test the pay-later flow. No real money is borrowed or owed.',
      offerType: 'DEFERRED_PAYMENT', eligibilityType: 'PUBLIC', requiresBankApproval: false, isPublished: true, displayPriority: 0,
      payLaterFeePercent: 2.5, payLaterRepayDays: 30, payLaterMaxLimit: 50000,
    } });
  }
  return { bankId: bank.id, status: bank.status, offerId: offer.id };
};
const testBankStatus = async () => {
  const bank = await prisma.bankPartner.findFirst({ where: { payLaterAdapter: 'TEST_BANK' }, select: { id: true, status: true } });
  return bank ? { exists: true, active: bank.status === 'ACTIVE', bankId: bank.id } : { exists: false, active: false, bankId: null };
};

module.exports = {
  isEnabled, setEnabled, rankOffers, listOffers, checkEligibility, verifyCode, myLines, reserveForBooking, prepareBooking, guard, holdAmount, bankGate,
  releaseReservation, releaseForRide, releaseForDelivery, confirmForRide, confirmForDelivery, reconcile, applyBankEvent,
  exposure, settle, setBankLimits, ensureTestBank, testBankStatus, lineState,
};
