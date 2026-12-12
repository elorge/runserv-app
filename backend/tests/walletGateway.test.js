'use strict';
// Provider-neutral wallet endpoints: rail choice + failover, ownership-checked confirm, and the month/week summary.

class AppError extends Error { constructor(m, c = 500) { super(m); this.statusCode = c; } }

const mkRes = () => { const r = { code: 200, body: undefined }; r.status = (c) => { r.code = c; return r; }; r.json = (b) => { r.body = b; return r; }; return r; };
const send = (res, code, body) => res.status(code).json(body);

const load = ({ creditMethods = ['PAYSTACK', 'FLUTTERWAVE'], currencyCode = 'NGN', tx = null, grouped = [], week = [], legacy = {} } = {}) => {
  jest.resetModules();
  const prisma = {
    walletTransaction: {
      findUnique: jest.fn(async () => tx),
      groupBy: jest.fn(async () => grouped),
      findMany: jest.fn(async () => week),
    },
  };
  const handlers = {
    initializeTopUp: jest.fn(async (req, res) => send(res, 200, { success: true, data: { authorizationUrl: 'https://pay/ps', reference: 'TOPUP-1', limits: { min: 100, max: 1e6 } } })),
    flutterwaveTopup: jest.fn(async (req, res) => send(res, 200, { success: true, data: { paymentLink: 'https://pay/flw', txRef: 'WALLET-FLW-1' } })),
    orangeTopup: jest.fn(async (req, res) => send(res, 200, { success: true, data: { paymentUrl: 'https://pay/om', orderId: 'OM-1' } })),
    verifyPaystackTopup: jest.fn(async (req, res) => send(res, 200, { success: true })),
    verifyFlutterwaveTopup: jest.fn(async (req, res) => send(res, 200, { success: true })),
    verifyOrangeTopup: jest.fn(async (req, res) => send(res, 200, { success: true })),
    ...legacy,
  };
  jest.doMock('../src/lib/prisma', () => prisma, { virtual: true });
  jest.doMock('../src/middleware/errorHandler', () => ({ AppError }), { virtual: true });
  jest.doMock('../src/controllers/wallet.controller', () => handlers, { virtual: true });
  jest.doMock('../src/services/country.service', () => ({ getPaymentConfigForUser: async () => ({ creditMethods, currencyCode }) }), { virtual: true });
  jest.doMock('../src/utils/walletHelpers', () => ({ ensureWallet: async () => ({ id: 'w1', balance: 500 }) }), { virtual: true });
  jest.doMock('../src/utils/currency', () => ({ isWholeUnitCurrency: (c) => ['XOF', 'XAF', 'GNF'].includes(c) }), { virtual: true });
  const gw = require('../src/controllers/walletGateway.controller');
  return { gw, prisma, handlers };
};

const req = (body, query) => ({ user: { id: 'u1' }, body, query, headers: {} });

describe('POST /topup/start', () => {
  test('uses the country primary rail and returns a provider-neutral payload', async () => {
    const { gw, handlers } = load();
    const res = mkRes();
    await gw.startTopUp(req({ amount: 5000 }), res);
    expect(handlers.initializeTopUp).toHaveBeenCalledTimes(1);
    expect(handlers.flutterwaveTopup).not.toHaveBeenCalled();
    expect(res.body).toEqual({ success: true, data: { checkoutUrl: 'https://pay/ps', reference: 'TOPUP-1', amount: 5000, method: 'PAYSTACK', limits: { min: 100, max: 1e6 } } });
    // Everything the app could DISPLAY is provider-free; `method` is the internal id the booking API records.
    const { method, ...display } = res.body.data;
    expect(JSON.stringify(display)).not.toMatch(/paystack|flutterwave|orange/i);
  });

  test('country ranking decides the rail', async () => {
    const { gw, handlers } = load({ creditMethods: ['FLUTTERWAVE', 'PAYSTACK'] });
    const res = mkRes();
    await gw.startTopUp(req({ amount: 2000 }), res);
    expect(handlers.flutterwaveTopup).toHaveBeenCalled();
    expect(res.body.data.reference).toBe('WALLET-FLW-1');
  });

  test('legacy handlers receive the same user, with our body', async () => {
    const { gw, handlers } = load();
    await gw.startTopUp(req({ amount: 5000, junk: 'x' }), mkRes());
    const seen = handlers.initializeTopUp.mock.calls[0][0];
    expect(seen.user.id).toBe('u1');
    expect(seen.body).toEqual({ amount: 5000 });
  });

  test('a switched-off rail (thrown 503) fails over to the next one', async () => {
    const { gw, handlers } = load({ legacy: { initializeTopUp: jest.fn(async () => { throw new AppError('temporarily unavailable', 503); }) } });
    const res = mkRes();
    await gw.startTopUp(req({ amount: 3000 }), res);
    expect(handlers.flutterwaveTopup).toHaveBeenCalled();
    expect(res.body.data.checkoutUrl).toBe('https://pay/flw');
  });

  test('a captured 503 response also fails over, and an unusable answer (502) too', async () => {
    const { gw, handlers } = load({
      creditMethods: ['PAYSTACK', 'FLUTTERWAVE', 'ORANGE_MONEY'],
      legacy: {
        initializeTopUp: jest.fn(async (r, res) => send(res, 503, { success: false, message: 'off' })),
        flutterwaveTopup: jest.fn(async (r, res) => send(res, 200, { success: true, data: {} })),
      },
    });
    const res = mkRes();
    await gw.startTopUp(req({ amount: 1000 }), res);
    expect(handlers.orangeTopup).toHaveBeenCalled();
    expect(res.body.data.reference).toBe('OM-1');
  });

  test("the customer's choice is honoured: CARD never lands on mobile money, ORANGE_MONEY never on a card rail", async () => {
    const all = ['ORANGE_MONEY', 'PAYSTACK', 'FLUTTERWAVE'];
    const a = load({ creditMethods: all });
    await a.gw.startTopUp(req({ amount: 1000, method: 'CARD' }), mkRes());
    expect(a.handlers.orangeTopup).not.toHaveBeenCalled();
    expect(a.handlers.initializeTopUp).toHaveBeenCalled();
    const b = load({ creditMethods: all });
    const res = mkRes();
    await b.gw.startTopUp(req({ amount: 1000, method: 'ORANGE_MONEY' }), res);
    expect(b.handlers.initializeTopUp).not.toHaveBeenCalled();
    expect(res.body.data.method).toBe('ORANGE_MONEY');
    await expect(load({ creditMethods: ['ORANGE_MONEY'] }).gw.startTopUp(req({ amount: 1000, method: 'CARD' }), mkRes())).rejects.toMatchObject({ statusCode: 400 });
  });

  test('card choice fails over between card processors only', async () => {
    const { gw, handlers } = load({
      creditMethods: ['PAYSTACK', 'ORANGE_MONEY', 'FLUTTERWAVE'],
      legacy: { initializeTopUp: jest.fn(async () => { throw new AppError('off', 503); }) },
    });
    const res = mkRes();
    await gw.startTopUp(req({ amount: 1000, method: 'CARD' }), res);
    expect(handlers.orangeTopup).not.toHaveBeenCalled();
    expect(res.body.data.method).toBe('FLUTTERWAVE');
  });

  test('customer errors (limits, validation) are NOT failed over', async () => {
    const { gw, handlers } = load({ legacy: { initializeTopUp: jest.fn(async () => { throw new AppError('Minimum top-up is ₦100', 400); }) } });
    await expect(gw.startTopUp(req({ amount: 5 }), mkRes())).rejects.toThrow('Minimum top-up is ₦100');
    expect(handlers.flutterwaveTopup).not.toHaveBeenCalled();
  });

  test('every rail down -> the last error', async () => {
    const down = (m) => jest.fn(async () => { throw new AppError(m, 503); });
    const { gw } = load({ legacy: { initializeTopUp: down('a'), flutterwaveTopup: down('b') } });
    await expect(gw.startTopUp(req({ amount: 1000 }), mkRes())).rejects.toThrow('b');
  });

  test('no top-up rail for the country, or a bad amount', async () => {
    await expect(load({ creditMethods: ['CASH', 'WALLET'] }).gw.startTopUp(req({ amount: 1000 }), mkRes())).rejects.toMatchObject({ statusCode: 400 });
    await expect(load().gw.startTopUp(req({ amount: 'abc' }), mkRes())).rejects.toMatchObject({ statusCode: 400 });
    await expect(load().gw.startTopUp(req({ amount: -5 }), mkRes())).rejects.toMatchObject({ statusCode: 400 });
  });

  test('whole-unit currencies are rounded for every rail', async () => {
    const { gw, handlers } = load({ creditMethods: ['ORANGE_MONEY'], currencyCode: 'XOF' });
    const res = mkRes();
    await gw.startTopUp(req({ amount: 1500.6 }), res);
    expect(handlers.orangeTopup.mock.calls[0][0].body).toEqual({ amount: 1501 });
    expect(res.body.data.amount).toBe(1501);
  });
});

describe('POST /topup/confirm', () => {
  const pending = (provider, over = {}) => ({ id: 't1', walletId: 'w1', status: 'PENDING', provider, reference: 'REF', ...over });

  test.each([
    ['paystack', 'verifyPaystackTopup', { reference: 'REF' }],
    ['flutterwave', 'verifyFlutterwaveTopup', { transactionId: 'REF' }],
    ['orange', 'verifyOrangeTopup', { orderId: 'REF' }],
  ])('%s: routes to the right verifier with the right shape', async (provider, fn, bodyShape) => {
    const { gw, handlers } = load({ tx: pending(provider) });
    const res = mkRes();
    await gw.confirmTopUp(req({ reference: 'REF' }), res);
    expect(handlers[fn].mock.calls[0][0].body).toEqual(bodyShape);
    expect(res.body.data.status).toBe('COMPLETED');
    expect(res.body.data.wallet).toMatchObject({ id: 'w1' });
  });

  test("another customer's reference, or an unknown one, is a 404", async () => {
    await expect(load({ tx: pending('paystack', { walletId: 'someone-else' }) }).gw.confirmTopUp(req({ reference: 'REF' }), mkRes())).rejects.toMatchObject({ statusCode: 404 });
    await expect(load({ tx: null }).gw.confirmTopUp(req({ reference: 'REF' }), mkRes())).rejects.toMatchObject({ statusCode: 404 });
  });

  test('an already-completed top-up never calls the provider again', async () => {
    const { gw, handlers } = load({ tx: pending('paystack', { status: 'COMPLETED' }) });
    const res = mkRes();
    await gw.confirmTopUp(req({ reference: 'REF' }), res);
    expect(res.body.data.status).toBe('COMPLETED');
    expect(handlers.verifyPaystackTopup).not.toHaveBeenCalled();
  });

  test('failed / rejected rows answer FAILED without a provider call', async () => {
    const { gw, handlers } = load({ tx: pending('flutterwave', { status: 'REJECTED' }) });
    const res = mkRes();
    await gw.confirmTopUp(req({ reference: 'REF' }), res);
    expect(res.body.data.status).toBe('FAILED');
    expect(handlers.verifyFlutterwaveTopup).not.toHaveBeenCalled();
  });

  test('a provider that is still pending (202) answers PENDING, not an error', async () => {
    const { gw } = load({ tx: pending('orange'), legacy: { verifyOrangeTopup: jest.fn(async (r, res) => send(res, 202, { success: false, pending: true })) } });
    const res = mkRes();
    await gw.confirmTopUp(req({ reference: 'REF' }), res);
    expect(res.code).toBe(200);
    expect(res.body.data.status).toBe('PENDING');
  });

  test('a provider "not yet" surfaces as an error the app can show', async () => {
    const { gw } = load({ tx: pending('paystack'), legacy: { verifyPaystackTopup: jest.fn(async () => { throw new AppError('Payment verification failed', 400); }) } });
    await expect(gw.confirmTopUp(req({ reference: 'REF' }), mkRes())).rejects.toThrow('Payment verification failed');
  });

  test('missing reference -> 400; response never names a provider', async () => {
    await expect(load().gw.confirmTopUp(req({}), mkRes())).rejects.toMatchObject({ statusCode: 400 });
    const { gw } = load({ tx: pending('paystack') });
    const res = mkRes();
    await gw.confirmTopUp(req({ reference: 'REF' }), res);
    expect(JSON.stringify(res.body)).not.toMatch(/paystack|flutterwave|orange/i);
  });
});

describe('GET /summary', () => {
  test('sums completed money in (CREDIT+REFUND) and out (DEBIT+WITHDRAWAL) from the database, not from a page of rows', async () => {
    const { gw, prisma } = load({
      grouped: [
        { type: 'CREDIT', _sum: { amount: '15000.50' } },
        { type: 'REFUND', _sum: { amount: 500 } },
        { type: 'DEBIT', _sum: { amount: 9000 } },
        { type: 'WITHDRAWAL', _sum: { amount: 2000 } },
      ],
      week: [{ amount: '2450', createdAt: new Date('2026-12-11T19:24:00Z') }],
    });
    const res = mkRes();
    await gw.getSummary(req({}, { monthStart: '2026-12-01T00:00:00+01:00' }), res);
    expect(res.body.data.month).toMatchObject({ in: 15500.5, out: 11000, net: 4500.5 });
    expect(res.body.data.week).toEqual([{ amount: 2450, createdAt: new Date('2026-12-11T19:24:00Z') }]);
    const where = prisma.walletTransaction.groupBy.mock.calls[0][0].where;
    expect(where).toMatchObject({ walletId: 'w1', status: 'COMPLETED' });
    expect(where.createdAt.gte.toISOString()).toBe('2026-11-30T23:00:00.000Z');   // the customer's own midnight
  });

  test('only settled outflows are fetched for the week', async () => {
    const { gw, prisma } = load();
    await gw.getSummary(req({}, {}), mkRes());
    const where = prisma.walletTransaction.findMany.mock.calls[0][0].where;
    expect(where).toMatchObject({ status: 'COMPLETED', type: { in: ['DEBIT', 'WITHDRAWAL'] } });
  });

  test('a bad date is a 400; an absurdly old one is clamped', async () => {
    await expect(load().gw.getSummary(req({}, { monthStart: 'not-a-date' }), mkRes())).rejects.toMatchObject({ statusCode: 400 });
    const { gw, prisma } = load();
    await gw.getSummary(req({}, { monthStart: '1999-01-01T00:00:00Z' }), mkRes());
    const gte = prisma.walletTransaction.groupBy.mock.calls[0][0].where.createdAt.gte;
    expect(Date.now() - gte.getTime()).toBeLessThan(401 * 86400000);
  });
});
