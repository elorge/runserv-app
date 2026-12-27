'use strict';
// A company-paid Tag Along seat. The company's own rules apply exactly as they do for company rides (active membership, trip cap,
// personal allowance, department budget, manager approval, weekend policy, overdue invoice). The seat is paid from the company's
// Runserv WALLET only (never on credit): the money moves company wallet -> trip escrow, and any refund goes back to the company wallet.
const { AppError } = require('../../middleware/errorHandler');
const ledger = require('../ledger.service');

const err = (msg, status, code, details) => Object.assign(new AppError(msg, status), { code, ...(details && { details }) });
const escrowAccount = (tripId) => `TAG_ESCROW:${tripId}`;
const r2 = (n) => Math.round(Number(n) * 100) / 100;

/** Check the company's rules for a seat of `total`. Throws a readable ORG_/TAG_ error, otherwise returns the evaluation. */
const evaluate = async (userId, total, { purpose, purposeCategory, approvalId, now = new Date(), corporate = require('../corporate.service'), orgWallet = require('../orgWallet.service') } = {}) => {
  const ev = await corporate.evaluateBooking({ userId, estimatedFare: total, serviceType: 'TAG', purpose, purposeCategory, approvalId, now });
  const f = await orgWallet.getFundingState(ev.company);
  if (!orgWallet.usesWallet(ev.company.billingMode) || f.walletAvailable < total) {
    throw err('Your company’s Runserv wallet cannot cover this seat. Company-paid Tag along seats come from the wallet only. Please pay yourself or ask your finance team to top up.', 403, 'TAG_COMPANY_FUNDS');
  }
  return ev;
};

/** Inside the booking transaction: take the money from the company wallet into escrow and record a company trip. */
const charge = async (tx, ev, { booking, tripId, total, currency, actorId }) => {
  const company = ev.company;
  const taken = await tx.company.updateMany({ where: { id: company.id, walletBalance: { gte: total } }, data: { walletBalance: { decrement: total } } });
  if (taken.count !== 1) throw err('Your company’s wallet was just used up. Please pay yourself.', 402, 'TAG_COMPANY_FUNDS');
  const co = await tx.company.findUnique({ where: { id: company.id }, select: { walletBalance: true } });
  const ct = await tx.corporateTrip.create({ data: {
    serviceType: 'TAG', companyId: company.id, employeeId: ev.employee.id, departmentId: ev.department?.id ?? null, costCenter: ev.department?.costCenter ?? null,
    supervisorEmployeeId: ev.employee.supervisorId ?? null, status: 'REQUESTED', purpose: ev.purpose, purposeCategory: ev.purposeCategory,
    fare: total, currency, commissionAmount: 0, driverEarnings: 0, walletPaid: total, weekendTrip: ev.weekendTrip, weekendRequestId: ev.weekendRequestId,
    approvalRequestId: ev.approvalId, tripAt: new Date(),
  } });
  if (ev.approvalId) await tx.approvalRequest.update({ where: { id: ev.approvalId }, data: { status: 'USED' } });
  await tx.orgWalletTx.create({ data: { companyId: company.id, type: 'TRIP_CHARGE', amount: -total, balanceAfter: r2(co.walletBalance), description: `Tag Along seat ${booking.reference}`, reference: `TAGBK-${booking.id}`, tripId: ct.id, createdById: actorId } });
  await ledger.move(tx, { account: `COMPANY_WALLET:${company.id}`, direction: 'DEBIT', amount: total, currency, refType: 'TAG_BOOKING', refId: booking.id, memo: `Tag Along seat ${booking.reference}`, actor: actorId, idempotencyKey: `tag-book:${booking.id}`, counter: escrowAccount(tripId) });
  await tx.tagBooking.update({ where: { id: booking.id }, data: { companyId: company.id, corporateTripId: ct.id } });
  return { companyId: company.id, corporateTripId: ct.id };
};

/** Refund part of a company-paid seat back to the company wallet, out of the trip's escrow. Safe to repeat. */
const refund = async (tx, { booking, tripId, amount, memo, refSuffix = 'REF', idempotencyKey, counter }) => {
  const amt = r2(amount);
  if (!(amt > 0)) return 0;
  const reference = `TAGREF-${booking.id}-${refSuffix}`;
  if (await tx.orgWalletTx.findUnique({ where: { reference } })) return 0;
  const co = await tx.company.update({ where: { id: booking.companyId }, data: { walletBalance: { increment: amt } }, select: { walletBalance: true, currency: true } });
  await tx.orgWalletTx.create({ data: { companyId: booking.companyId, type: 'REFUND', amount: amt, balanceAfter: r2(co.walletBalance), description: memo || `Tag Along refund ${booking.reference}`, reference, tripId: booking.corporateTripId || null } });
  await ledger.move(tx, { account: `COMPANY_WALLET:${booking.companyId}`, direction: 'CREDIT', amount: amt, currency: booking.currency, refType: 'TAG_REFUND', refId: booking.id, memo: memo || `Tag Along refund ${booking.reference}`, actor: null, idempotencyKey: idempotencyKey || `tag-refund:${booking.id}:${refSuffix}`, counter: counter || escrowAccount(tripId) });
  if (booking.corporateTripId) {
    const ct = await tx.corporateTrip.findUnique({ where: { id: booking.corporateTripId }, select: { fare: true, walletPaid: true } });
    if (ct) {
      const left = r2(Number(ct.fare) - amt);
      await tx.corporateTrip.update({ where: { id: booking.corporateTripId }, data: left <= 0 ? { fare: 0, walletPaid: 0, status: 'CANCELLED' } : { fare: left, walletPaid: left } });
    }
  }
  return amt;
};

/** The seat was driven and paid out: the company trip is done. Never throws. */
const markDone = async (prisma, booking, now = new Date()) => {
  if (!booking?.corporateTripId) return;
  try { await prisma.corporateTrip.updateMany({ where: { id: booking.corporateTripId, status: 'REQUESTED' }, data: { status: 'COMPLETED', completedAt: now } }); } catch (_) { /* cosmetic */ }
};

module.exports = { evaluate, charge, refund, markDone };
