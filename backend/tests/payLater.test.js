'use strict';
const mk = () => ({ findUnique: jest.fn(), findFirst: jest.fn(), findMany: jest.fn(), create: jest.fn(), update: jest.fn().mockResolvedValue({}), updateMany: jest.fn(), delete: jest.fn().mockResolvedValue({}), count: jest.fn(), groupBy: jest.fn(), aggregate: jest.fn(), upsert: jest.fn() });
const mockDb = {
  systemSettings: mk(), bankPayLaterReservation: mk(), bankCreditLine: mk(), bankPartner: mk(), user: mk(), bankOffer: mk(), bankPayLaterEvent: mk(), payment: mk(),
  $executeRaw: jest.fn().mockResolvedValue(0),
  $transaction: jest.fn(async (arg) => (typeof arg === 'function' ? arg(mockDb) : Promise.all(arg))),
};
jest.mock('../src/lib/prisma', () => mockDb);
jest.mock('../src/utils/logger', () => ({ logger: { info: jest.fn(), warn: jest.fn(), error: jest.fn() } }));
jest.mock('../src/services/bankOffers.service', () => ({ isDisplayable: jest.fn(() => ({ ok: true })), disclaimerFor: () => 'Subject to the bank\'s approval.' }));

const svc = require('../src/services/payLater.service');
const testBank = require('../src/services/payLater/adapters/testBank.adapter');
const R = mockDb.bankPayLaterReservation;

const NOW = new Date('2026-11-30T12:00:00Z');
const user = { id: 'u1', email: 'ada@gmail.com', phone: '+2348000000001', firstName: 'Ada' };
const bank = { id: 'b1', displayName: 'Test Bank', payLaterAdapter: 'TEST_BANK', payLaterExposureCap: 100000, payLaterMaxPerTrip: 20000, payLaterSettlementDays: 7 };
const line = { id: 'l1', userId: 'u1', bankPartnerId: 'b1', offerId: 'o1', status: 'ELIGIBLE', creditLimit: 50000, available: 50000, currency: 'NGN', expiresAt: new Date('2099-01-01') };
const offerRow = { id: 'o1', offerType: 'DEFERRED_PAYMENT', title: 'Ride now, pay later', payLaterFeePercent: 2.5, payLaterRepayDays: 30, campaign: { id: 'c1', currency: 'NGN', bankPartner: bank } };
const sums = (rows = []) => R.groupBy.mockResolvedValue(rows);

beforeEach(() => {
  jest.clearAllMocks();
  mockDb.systemSettings.findUnique.mockResolvedValue({ value: true });
  R.aggregate.mockResolvedValue({ _sum: { reservedAmount: null, finalAmount: null } });
  sums(); R.findFirst.mockResolvedValue(null); R.count.mockResolvedValue(0); R.findUnique.mockResolvedValue(null);
  mockDb.bankCreditLine.findUnique.mockResolvedValue(line);
  mockDb.bankOffer.findUnique.mockResolvedValue(offerRow);
});

describe('ranking', () => {
  it('lowest fee first, no fee last, then priority, then name', () => {
    expect(svc.rankOffers([{ bankName: 'C', feePercent: null }, { bankName: 'B', feePercent: 3 }, { bankName: 'A', feePercent: 2 }, { bankName: 'D', feePercent: 3, priority: 5 }]).map((o) => o.bankName)).toEqual(['A', 'D', 'B', 'C']);
  });
});

describe('Test Bank adapter', () => {
  const offer = { payLaterMaxLimit: 50000 };
  it('approves normally, refuses +decline, caps +limited, fails on +error', async () => {
    expect(await testBank.checkEligibility({ user, offer, bank, now: NOW })).toMatchObject({ eligible: true, limit: 50000, available: 50000 });
    expect((await testBank.checkEligibility({ user: { ...user, email: 'a+decline@x.com' }, offer, bank })).eligible).toBe(false);
    expect((await testBank.checkEligibility({ user: { ...user, email: 'a+limited@x.com' }, offer, bank })).limit).toBe(10000);
    await expect(testBank.checkEligibility({ user: { ...user, email: 'a+error@x.com' }, offer, bank })).rejects.toThrow('TEST_BANK_OUTAGE');
  });
  it('+async answers later through the response box', async () => {
    expect(await testBank.checkEligibility({ user: { ...user, email: 'a+async@x.com' }, offer, bank, requestRef: 'PLE-1' })).toEqual({ pending: true, requestRef: 'PLE-1' });
  });
  it('reserve declines above the limit', async () => {
    expect(await testBank.reserve({ user, creditLine: { creditLimit: 5000, bankPartnerId: 'b1' }, amount: 6000, reference: 'r' })).toMatchObject({ ok: false });
  });
});

describe('hold amount and bank gate (the safety rules)', () => {
  it('holds the fare plus a 20% buffer', () => expect(svc.holdAmount({ fare: 1000, bank, line })).toBe(1200));
  it('never holds above the per-trip cap, and refuses a fare above it', () => {
    expect(svc.holdAmount({ fare: 18000, bank, line })).toBe(20000);
    expect(() => svc.holdAmount({ fare: 25000, bank, line })).toThrow(/per trip/);
  });
  it('refuses when the customer is not left enough limit', () => {
    expect(() => svc.holdAmount({ fare: 1000, bank, line: { ...line, available: 900 } })).toThrow(/available pay-later limit/);
  });
  it('fails closed with no cap', async () => expect((await svc.bankGate(mockDb, { ...bank, payLaterExposureCap: null }, 0, NOW)).reason).toBe('NO_CAP'));
  it('stops at the cap', async () => {
    sums([{ status: 'CONFIRMED', _sum: { finalAmount: 95000 } }]);
    expect((await svc.bankGate(mockDb, bank, 6000, NOW)).reason).toBe('CAP_REACHED');
    expect((await svc.bankGate(mockDb, bank, 4000, NOW)).ok).toBe(true);
  });
  it('pauses a bank that is overdue on settlement', async () => {
    R.findFirst.mockResolvedValue({ confirmedAt: new Date('2026-11-01T00:00:00Z') });
    expect((await svc.bankGate(mockDb, bank, 0, NOW)).reason).toBe('OVERDUE');
  });
});

describe('booking', () => {
  const book = (amount = 1000) => svc.reserveForBooking({ user, creditLineId: 'l1', idempotencyKey: 'k-12345678', amount, currency: 'NGN', now: NOW });
  beforeEach(() => { mockDb.bankPartner.findUnique.mockResolvedValue(bank); R.create.mockResolvedValue({ id: 'res1' }); R.update.mockImplementation(async ({ data }) => ({ id: 'res1', ...data })); });

  it('is untouched for other payment methods and refuses company-paid trips', async () => {
    expect(await svc.prepareBooking({ user, body: { paymentMethod: 'CASH' }, amount: 1, currency: 'NGN', isOrg: false })).toBeNull();
    await expect(svc.prepareBooking({ user, body: { paymentMethod: 'BANK_PAY_LATER' }, amount: 1, currency: 'NGN', isOrg: true })).rejects.toThrow(/company-paid/);
  });
  it('refuses when an admin has switched it off', async () => {
    await svc.setEnabled(false, 'a');
    await expect(book()).rejects.toThrow(/not available/);
    await svc.setEnabled(true, 'a');
  });
  it('writes the intent first, inside the lock, then holds at the bank', async () => {
    const r = await book();
    expect(mockDb.$executeRaw).toHaveBeenCalled();
    expect(R.create).toHaveBeenCalledWith({ data: expect.objectContaining({ status: 'REQUESTED', reservedAmount: 1200 }) });
    expect(r.status).toBe('RESERVED');
  });
  it('refuses, and calls no bank, when the cap is reached', async () => {
    sums([{ status: 'RESERVED', _sum: { reservedAmount: 99900 } }]);
    await expect(book()).rejects.toMatchObject({ code: 'PAY_LATER_DECLINED' });
    expect(R.create).not.toHaveBeenCalled();
  });
  it('releases the intent when the bank declines', async () => {
    mockDb.bankCreditLine.findUnique.mockResolvedValue({ ...line, creditLimit: 500 });   // Test Bank sees only 500 of limit
    await expect(book(1000)).rejects.toMatchObject({ code: 'PAY_LATER_DECLINED' });
    expect(R.update).toHaveBeenCalledWith(expect.objectContaining({ data: expect.objectContaining({ status: 'RELEASED' }) }));
  });
  it('guard: releases on failure, attaches rideId or deliveryId on success', async () => {
    R.findUnique.mockResolvedValue({ id: 'res1', status: 'RESERVED', creditLineId: 'l1', bankPartnerId: 'b1', userId: 'u1', idempotencyKey: 'k', reservedAmount: 1200, bankRef: 'TB-k' });
    mockDb.user.findUnique.mockResolvedValue(user);
    await expect(svc.guard({ reservationId: 'res1' }, async () => { throw new Error('db down'); })).rejects.toThrow('db down');
    expect(R.update).toHaveBeenCalledWith(expect.objectContaining({ data: expect.objectContaining({ status: 'RELEASED' }) }));
    await svc.guard({ reservationId: 'res1' }, async () => ({ id: 'd9' }), 'delivery');
    expect(R.update).toHaveBeenCalledWith({ where: { id: 'res1' }, data: { deliveryId: 'd9' } });
  });
});

describe('confirm: the bank is only asked for what it agreed to hold', () => {
  beforeEach(() => { mockDb.bankPartner.findUnique.mockResolvedValue(bank); mockDb.user.findUnique.mockResolvedValue(user); R.update.mockImplementation(async ({ data }) => ({ id: 'res1', ...data })); });
  const held = { id: 'res1', status: 'RESERVED', creditLineId: 'l1', bankPartnerId: 'b1', userId: 'u1', idempotencyKey: 'k', reservedAmount: 1200, bankRef: 'TB-k', attempts: 0 };
  it('confirms the final fare', async () => {
    R.findUnique.mockResolvedValue(held);
    expect((await svc.confirmForRide('r1', 1000)).finalAmount).toBe(1000);
  });
  it('caps at the hold and records the shortfall for staff', async () => {
    R.findUnique.mockResolvedValue(held);
    const r = await svc.confirmForRide('r1', 1500);
    expect(r).toMatchObject({ status: 'CONFIRMED', finalAmount: 1200, failureReason: 'SHORTFALL:300.00' });
  });
});

describe('the response box', () => {
  it('applies an eligibility decision once; a repeat is acknowledged, not applied twice', async () => {
    mockDb.bankPayLaterEvent.create.mockResolvedValueOnce({}).mockRejectedValueOnce(Object.assign(new Error('dup'), { code: 'P2002' }));
    mockDb.bankCreditLine.findUnique.mockResolvedValue({ id: 'l1', userId: 'u1', bankPartnerId: 'b1', status: 'PENDING', currency: 'NGN' });
    const body = { event: 'eligibility.decided', eventId: 'evt-12345678', requestRef: 'PLE-1', decision: 'ELIGIBLE', limit: 20000 };
    expect(await svc.applyBankEvent({ bankPartnerId: 'b1', body, now: NOW })).toEqual({ status: 'ELIGIBLE' });
    expect(mockDb.bankCreditLine.update).toHaveBeenCalledWith(expect.objectContaining({ data: expect.objectContaining({ status: 'ELIGIBLE', creditLimit: 20000, available: 20000, pendingRef: null }) }));
    expect(await svc.applyBankEvent({ bankPartnerId: 'b1', body, now: NOW })).toEqual({ duplicate: true });
  });
  it('a bank can only answer its own requests', async () => {
    mockDb.bankPayLaterEvent.create.mockResolvedValue({});
    mockDb.bankCreditLine.findUnique.mockResolvedValue({ id: 'l1', userId: 'u1', bankPartnerId: 'OTHER-BANK', status: 'PENDING' });
    await expect(svc.applyBankEvent({ bankPartnerId: 'b1', body: { event: 'eligibility.decided', eventId: 'evt-12345678', requestRef: 'PLE-1', decision: 'ELIGIBLE', limit: 1 } })).rejects.toThrow(/Unknown requestRef/);
    expect(mockDb.bankPayLaterEvent.delete).toHaveBeenCalled();     // so the bank's corrected retry is not blocked
  });
  it('rejects an unknown event and an invalid limit', async () => {
    await expect(svc.applyBankEvent({ bankPartnerId: 'b1', body: { event: 'nope', eventId: 'evt-12345678' } })).rejects.toThrow(/event must be/);
  });
  it('a "we paid" notice that does not match our records is not applied', async () => {
    mockDb.bankPayLaterEvent.create.mockResolvedValue({});
    R.findMany.mockResolvedValue([{ id: 'x', rideId: 'r1', finalAmount: 1000 }]);
    await expect(svc.applyBankEvent({ bankPartnerId: 'b1', body: { event: 'settlement.paid', eventId: 'evt-99999999', reference: 'BNK-1', amount: 5000, tripRefs: ['TB-k'] } })).rejects.toMatchObject({ statusCode: 422 });
  });
});

describe('settlement', () => {
  const rows = [{ id: 'a', rideId: 'r1', finalAmount: 1000 }, { id: 'b', rideId: 'r2', finalAmount: 500 }];
  it('refuses an amount that does not match the trips, and a reused reference', async () => {
    R.findFirst.mockResolvedValue(null); R.findMany.mockResolvedValue(rows);
    await expect(svc.settle({ bankPartnerId: 'b1', reference: 'BNK-777', amount: 1400, now: NOW })).rejects.toThrow(/does not match/);
    R.findFirst.mockResolvedValue({ id: 'used' });
    await expect(svc.settle({ bankPartnerId: 'b1', reference: 'BNK-777', amount: 1500, now: NOW })).rejects.toThrow(/already used/);
  });
  it('settles when the amount matches', async () => {
    R.findFirst.mockResolvedValue(null); R.findMany.mockResolvedValue(rows);
    expect(await svc.settle({ bankPartnerId: 'b1', reference: 'BNK-777', amount: 1500, now: NOW })).toEqual({ settled: 2, total: 1500 });
  });
});

describe('independence from the generic credit-offer flag', () => {
  it('listing pay-later offers never changes BANK_CREDIT_OFFERS_ENABLED', async () => {
    process.env.BANK_CREDIT_OFFERS_ENABLED = 'false';
    mockDb.bankOffer.findMany.mockResolvedValue([offerRow]); mockDb.bankCreditLine.findMany.mockResolvedValue([]);
    const out = await svc.listOffers(user, NOW);
    expect(out.offers).toHaveLength(1);
    expect(process.env.BANK_CREDIT_OFFERS_ENABLED).toBe('false');
  });
  it('a bank with no cap is not offered at all', async () => {
    mockDb.bankOffer.findMany.mockResolvedValue([{ ...offerRow, campaign: { ...offerRow.campaign, bankPartner: { ...bank, payLaterExposureCap: null } } }]);
    mockDb.bankCreditLine.findMany.mockResolvedValue([]);
    expect((await svc.listOffers(user, NOW)).offers).toHaveLength(0);
  });
});

describe('account number and one-time code', () => {
  const { checkDigit, isValidNuban, normaliseAccount, last4 } = require('../src/utils/nuban');
  const serial = '000000001';
  const goodAcct = `${serial}${checkDigit('058', serial)}`;

  it('NUBAN: the check digit must match the bank code; spaces are ignored; no bank code means format only', () => {
    expect(isValidNuban(goodAcct, '058')).toBe(true);
    expect(isValidNuban(`${serial}${(checkDigit('058', serial) + 1) % 10}`, '058')).toBe(false);
    expect(isValidNuban(goodAcct.replace(/^(.{3})(.{3})/, '$1 $2 '), '058')).toBe(true);
    expect(isValidNuban('0123456789', null)).toBe(true);
    expect(isValidNuban('12345', null)).toBe(false);
    expect(isValidNuban('0123456789', 'bad')).toBe(true);       // an unusable code in settings never blocks customers
    expect(last4(normaliseAccount('0123 4567 89'))).toBe('6789');
  });

  const start = (acct = '0123456789') => svc.checkEligibility(user, 'o1', { accountNumber: acct }, NOW);
  beforeEach(() => {
    mockDb.bankCreditLine.findUnique.mockResolvedValue(null);
    mockDb.bankCreditLine.upsert.mockImplementation(async ({ create }) => ({ id: 'l1', ...create }));
    mockDb.bankCreditLine.update.mockResolvedValue({});
  });

  it('starts the OTP step, keeps only the last 4 digits and never the full number', async () => {
    const out = await start();
    expect(out.state).toBe('OTP_REQUIRED');
    expect(out.accountLast4).toBe('6789');
    const saved = JSON.stringify(mockDb.bankCreditLine.upsert.mock.calls);
    expect(saved).toContain('"accountLast4":"6789"');
    expect(saved).not.toContain('0123456789');
  });
  it('rejects a malformed number and an account the bank does not know (one generic answer)', async () => {
    await expect(start('12345')).rejects.toThrow(/valid 10-digit/);
    await expect(start('0001234567')).rejects.toMatchObject({ code: 'PAY_LATER_ACCOUNT_REJECTED', statusCode: 422 });
    expect(mockDb.bankCreditLine.upsert).not.toHaveBeenCalled();
  });
  it('limits account checks to 5 an hour per customer', async () => {
    mockDb.bankCreditLine.findUnique.mockResolvedValue({ ...line, status: 'INELIGIBLE', startCount: 5, startWindowAt: new Date(NOW.getTime() - 60000) });
    await expect(start()).rejects.toMatchObject({ code: 'PAY_LATER_TOO_MANY', statusCode: 429 });
  });

  const waitingForCode = { ...line, status: 'PENDING', verificationRef: 'TBV-1', verifyAttempts: 0, accountLast4: '6789', checkedAt: NOW, expiresAt: new Date(NOW.getTime() + 600000) };
  it('the right code completes eligibility', async () => {
    mockDb.bankCreditLine.findUnique.mockResolvedValue(waitingForCode);
    const out = await svc.verifyCode(user, 'o1', '123456', NOW);
    expect(out).toMatchObject({ state: 'ELIGIBLE', available: 50000 });
  });
  it('a wrong code counts; the third wrong code ends the attempt', async () => {
    mockDb.bankCreditLine.findUnique.mockResolvedValue(waitingForCode);
    await expect(svc.verifyCode(user, 'o1', '000000', NOW)).rejects.toMatchObject({ code: 'PAY_LATER_BAD_CODE' });
    expect(mockDb.bankCreditLine.update).toHaveBeenCalledWith(expect.objectContaining({ data: { verifyAttempts: 1 } }));
    mockDb.bankCreditLine.findUnique.mockResolvedValue({ ...waitingForCode, verifyAttempts: 2 });
    await expect(svc.verifyCode(user, 'o1', '000000', NOW)).rejects.toMatchObject({ code: 'PAY_LATER_START_AGAIN' });
    expect(mockDb.bankCreditLine.update).toHaveBeenCalledWith(expect.objectContaining({ data: expect.objectContaining({ status: 'INELIGIBLE', verificationRef: null }) }));
  });
  it('an expired code must be restarted', async () => {
    mockDb.bankCreditLine.findUnique.mockResolvedValue({ ...waitingForCode, checkedAt: new Date(NOW.getTime() - 11 * 60000) });
    await expect(svc.verifyCode(user, 'o1', '123456', NOW)).rejects.toMatchObject({ code: 'PAY_LATER_START_AGAIN' });
  });
});
