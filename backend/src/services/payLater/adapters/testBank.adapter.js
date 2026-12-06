// backend/src/services/payLater/adapters/testBank.adapter.js
// "Test Bank": a simulated lender so the whole pay-later flow can be tested end to end without a real bank.
// It is also the reference for the adapter contract.
//
// ADAPTER CONTRACT (every call returns a plain object; throw only for a technical failure such as a timeout):
//   startVerification({ user, accountNumber, bank, offer, requestRef }) -> { ok, verificationRef?, maskedPhone? }   // OTP banks: texts a code to the phone ON THAT ACCOUNT; never reveal whether an account exists
//   verifyCode({ user, verificationRef, code, bank, offer, requestRef })  -> { verified: false } | { verified: true, ...same fields as checkEligibility }
//   checkEligibility({ user, accountNumber, offer, bank, requestRef })          -> { eligible, limit?, available?, currency?, externalRef?, expiresAt?, reason? }  OR { pending: true }
//        (pending: the bank will POST the decision to /api/bank-webhooks/:bankId/pay-later, echoing requestRef)
//   reserve({ user, creditLine, amount, currency, reference })   -> { ok, bankRef?, remaining?, reason? }   // `reference` = idempotency key: the same reference must never reserve twice
//   confirm({ bankRef, reference, reservedAmount, finalAmount, creditLine, user }) -> { ok, remaining?, reason? }
//   release({ bankRef, reference, reservedAmount, creditLine, user })              -> { ok, remaining? }
//
// Test accounts (use plus-addressing on the customer's email, e.g. ada+decline@gmail.com):
//   +decline  not eligible          +limited  limit of 10,000       +error  the bank is "down" (every call throws)
//   +async    the bank answers ~6 s later through the response box (eligibility.decided), like a real bank that reviews first
//   anything else: eligible, limit = the offer's max limit (default 50,000)
// Account step: any 10-digit number is accepted, except one starting 000 ("no such account"). The one-time code is always 123456.
'use strict';
const prisma = require('../../../lib/prisma');

const DEFAULT_LIMIT = 50000;
const TEST_CODE = '123456';
const TTL_MS = 24 * 3600 * 1000;
const tagged = (user, tag) => String(user?.email || '').toLowerCase().includes(`+${tag}`);
const outage = (user) => { if (tagged(user, 'error')) throw new Error('TEST_BANK_OUTAGE'); };
const n = (v) => Number(v || 0);

// What this customer currently owes Test Bank: unsettled reservations (held at their reserved amount) and confirmed fares.
const used = async (userId, bankPartnerId, excludeReference) => {
  const where = (status) => ({ userId, bankPartnerId, status, ...(excludeReference ? { idempotencyKey: { not: excludeReference } } : {}) });
  const [held, owed] = await Promise.all([
    prisma.bankPayLaterReservation.aggregate({ _sum: { reservedAmount: true }, where: where('RESERVED') }),
    prisma.bankPayLaterReservation.aggregate({ _sum: { finalAmount: true }, where: where('CONFIRMED') }),
  ]);
  return n(held?._sum?.reservedAmount) + n(owed?._sum?.finalAmount);
};

exports.key = 'TEST_BANK';

const decide = async ({ user, offer, bank, now }) => {
  if (tagged(user, 'decline')) return { eligible: false, reason: 'Test Bank could not approve you for credit right now.' };
  const cap = n(offer?.payLaterMaxLimit) || DEFAULT_LIMIT;
  const limit = tagged(user, 'limited') ? Math.min(10000, cap) : cap;
  const taken = await used(user.id, bank.id);
  return {
    eligible: true, limit, available: Math.max(0, limit - taken), currency: 'NGN',
    externalRef: `TB-CUST-${String(user.id).slice(0, 8)}`, expiresAt: new Date(now.getTime() + TTL_MS).toISOString(),
  };
};

exports.checkEligibility = async ({ user, offer, bank, requestRef, now = new Date() }) => {
  outage(user);
  const r = await decide({ user, offer, bank, now });
  if (!tagged(user, 'async')) return r;
  // A real bank POSTs a signed message to the response box. Here the verified inner step is called directly after a delay.
  const timer = setTimeout(() => {
    // Promise.resolve().then(...) turns a synchronous failure (e.g. the service is not loaded, as when a test replaces it) into a caught
    // rejection; a throw straight out of a timer callback would crash the whole process.
    Promise.resolve().then(() => require('../../payLater.service').applyBankEvent({ bankPartnerId: bank.id, body: {
      event: 'eligibility.decided', eventId: `TB-${requestRef}`, requestRef, decision: r.eligible ? 'ELIGIBLE' : 'DECLINED',
      limit: r.limit, available: r.available, currency: 'NGN', customerRef: r.externalRef, expiresAt: r.expiresAt, reason: r.reason,
    } })).catch(() => {});
  }, 6000);
  if (timer.unref) timer.unref();
  return { pending: true, requestRef };
};

exports.startVerification = async ({ user, accountNumber, requestRef }) => {
  outage(user);
  if (String(accountNumber).startsWith('000')) return { ok: false };
  return { ok: true, verificationRef: `TBV-${requestRef}`, maskedPhone: '•••• ••• ' + String(user.phone || '').slice(-3) };
};

exports.verifyCode = async ({ user, code, offer, bank, requestRef, now = new Date() }) => {
  outage(user);
  if (String(code) !== TEST_CODE) return { verified: false };
  return { verified: true, ...(await exports.checkEligibility({ user, offer, bank, requestRef, now })) };
};

exports.reserve = async ({ user, creditLine, amount, reference }) => {
  outage(user);
  const available = n(creditLine.creditLimit) - await used(user.id, creditLine.bankPartnerId, reference);
  if (n(amount) > available) return { ok: false, reason: 'INSUFFICIENT_LIMIT' };
  return { ok: true, bankRef: `TB-${reference}`, remaining: Math.max(0, available - n(amount)) };
};

exports.confirm = async ({ user, creditLine, reference, reservedAmount, finalAmount }) => {
  outage(user);
  const available = n(creditLine.creditLimit) - await used(user.id, creditLine.bankPartnerId, reference);
  // The fare can differ a little from the estimate; the bank accepts it while the customer is still within their limit.
  if (n(finalAmount) > available) return { ok: false, reason: 'LIMIT_EXCEEDED' };
  return { ok: true, remaining: Math.max(0, available - n(finalAmount)) };
};

exports.release = async ({ user, creditLine, reference }) => {
  outage(user);
  const available = n(creditLine.creditLimit) - await used(user.id, creditLine.bankPartnerId, reference);
  return { ok: true, remaining: Math.max(0, available) };
};
