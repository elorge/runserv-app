'use strict';
// Bill payments: money safety (atomic debit, idempotency, refund only on a definite failure, no double settlement),
// server-side price/biller checks, and the opt-in switch. Provider and database are in-memory fakes.

class AppError extends Error { constructor(m, c = 500) { super(m); this.statusCode = c; } }

const USER = { id: 'u1', countryCode: 'NG' };
const BILLERS = [{ code: 'BIL_MTN', name: 'MTN', logo: null }, { code: 'BIL_IKEDC', name: 'Ikeja Electric', logo: null }];
const ITEMS = {
  BIL_MTN: [{ code: 'AT_MTN', billerCode: 'BIL_MTN', name: 'MTN Airtime', amount: 0, fee: 0, labelName: 'Phone', resolvable: false }],
  BIL_IKEDC: [{ code: 'UB_PREP', billerCode: 'BIL_IKEDC', name: 'Prepaid', amount: 0, fee: 0, labelName: 'Meter', resolvable: true },
              { code: 'FIX_1', billerCode: 'BIL_IKEDC', name: 'Fixed 1000', amount: 1000, fee: 0, labelName: 'Meter', resolvable: true }],
};

const load = ({ enabled = true, balance = 10000, withdrawable = balance, adapter = {}, env = {} } = {}) => {
  jest.resetModules();
  ['AIRTIME', 'DATA', 'ELECTRICITY', 'CABLE_TV'].forEach((c) => delete process.env[`BILLS_FEE_${c}`]);
  Object.entries(env).forEach(([k, v]) => { process.env[k] = v; });
  process.env.BILLS_ENABLED = enabled ? 'true' : 'false';
  process.env.FLUTTERWAVE_SECRET_KEY = 'sk';
  const db = { orders: [], txs: [], balance, seq: 0 };
  const match = (o, where) => Object.entries(where).every(([k, v]) => (v && typeof v === 'object' && v.in ? v.in.includes(o[k]) : o[k] === v));
  const prisma = {
    billOrder: {
      create: jest.fn(async ({ data }) => { const o = { id: `o${++db.seq}`, createdAt: new Date(), updatedAt: new Date(), token: null, failureReason: null, ...data }; db.orders.push(o); return { ...o }; }),
      findUnique: jest.fn(async ({ where }) => {
        const o = where.id ? db.orders.find((x) => x.id === where.id)
          : db.orders.find((x) => x.userId === where.userId_idempotencyKey.userId && x.idempotencyKey === where.userId_idempotencyKey.idempotencyKey);
        return o ? { ...o } : null;
      }),
      update: jest.fn(async ({ where, data }) => { const o = db.orders.find((x) => x.id === where.id); Object.assign(o, data); return { ...o }; }),
      updateMany: jest.fn(async ({ where, data }) => { const hits = db.orders.filter((o) => match(o, where)); hits.forEach((o) => Object.assign(o, data)); return { count: hits.length }; }),
      findMany: jest.fn(async () => db.orders.filter((o) => ['PENDING', 'PROCESSING'].includes(o.status))),
      groupBy: jest.fn(async () => {
        const g = {};
        db.orders.forEach((o) => { const k = `${o.category}|${o.status}`; const e = (g[k] ||= { category: o.category, status: o.status, _sum: { amount: 0, fee: 0 }, _count: { _all: 0 } }); e._sum.amount += Number(o.amount); e._sum.fee += Number(o.fee || 0); e._count._all += 1; });
        return Object.values(g);
      }),
    },
    wallet: { findUnique: jest.fn(async () => ({ id: 'w1', userId: 'u1', balance: db.balance, currency: 'NGN' })) },
    walletTransaction: {
      create: jest.fn(async ({ data }) => { db.txs.push({ ...data }); return data; }),
      updateMany: jest.fn(async ({ where, data }) => { db.txs.filter((t) => t.reference === where.reference).forEach((t) => Object.assign(t, data)); return { count: 1 }; }),
    },
    systemSettings: {
      findUnique: jest.fn(async () => (db.settings ? { value: db.settings } : null)),
      upsert: jest.fn(async ({ create, update }) => { db.settings = (db.settings ? update : create).value; return {}; }),
    },
    $transaction: jest.fn(async (fn) => fn(prisma)),
  };
  prisma.__db = db;
  const walletOps = {
    debitWallet: jest.fn(async (tx, w, amount) => { if (db.balance < amount) throw new AppError('Insufficient wallet balance', 400); db.balance -= amount; }),
    creditWallet: jest.fn(async (tx, w, amount) => { db.balance += amount; }),
  };
  const fw = {
    isConfigured: () => true, supportsCategory: () => true,
    listBillers: jest.fn(async (c) => (c === 'ELECTRICITY' ? [BILLERS[1]] : [BILLERS[0]])),
    listItems: jest.fn(async (b) => ITEMS[b] || []),
    validate: jest.fn(async () => ({ customerName: 'ADA OBI', address: '1 Road', minimum: 500, maximum: 50000, fee: 0 })),
    pay: jest.fn(async () => ({ accepted: true, token: null })),
    status: jest.fn(async () => ({ state: 'COMPLETED', token: null })),
    ...adapter,
  };
  jest.doMock('../src/lib/prisma', () => prisma, { virtual: true });
  jest.doMock('../src/middleware/errorHandler', () => ({ AppError }), { virtual: true });
  jest.doMock('../src/services/walletOps', () => walletOps, { virtual: true });
  jest.doMock('../src/services/country.service', () => ({ getCountryByCode: async () => ({ currencyCode: 'NGN' }) }), { virtual: true });
  jest.doMock('../src/utils/walletHelpers', () => ({ getWithdrawableBalance: async () => withdrawable }), { virtual: true });
  jest.doMock('../src/utils/currency', () => ({ isWholeUnitCurrency: () => false }), { virtual: true });
  jest.doMock('../src/services/payments/providerConfig.service', () => ({ assertNotKilled: jest.fn(async () => {}) }), { virtual: true });
  jest.doMock('../src/services/bills/flutterwaveBills.adapter', () => fw, { virtual: true });
  const svc = require('../src/services/bills/bills.service');
  return { svc, db, prisma, walletOps, fw };
};

const { parseRule, feeFor } = require('../src/services/bills/billFees');

describe('fee rules', () => {
  test('parse: flat, percent, percent with min/max; junk and unset mean no fee', () => {
    expect(parseRule('50')).toEqual({ flat: 50, pct: 0, min: 0, max: 0 });
    expect(parseRule('1%')).toEqual({ flat: 0, pct: 1, min: 0, max: 0 });
    expect(parseRule('1%:20:200')).toEqual({ flat: 0, pct: 1, min: 20, max: 200 });
    for (const bad of [undefined, null, '', 'abc', '-5', '1%%', '5%x']) expect(parseRule(bad)).toEqual({ flat: 0, pct: 0, min: 0, max: 0 });
    expect(parseRule('90%').pct).toBe(25); // absurd percentages are capped
  });
  test('feeFor', () => {
    expect(feeFor(parseRule('50'), 2000)).toBe(50);
    expect(feeFor(parseRule('1%'), 2550)).toBe(25.5);
    expect(feeFor(parseRule('1%:20:200'), 500)).toBe(20);
    expect(feeFor(parseRule('1%:20:200'), 100000)).toBe(200);
    expect(feeFor(parseRule('1%:20:200'), 5000)).toBe(50);
    expect(feeFor(parseRule('0'), 500)).toBe(0);
    expect(feeFor(null, 500)).toBe(0);
    expect(feeFor(parseRule('50'), -1)).toBe(0);
  });
});

const AIRTIME = { category: 'AIRTIME', itemId: 'BIL_MTN~AT_MTN', customerRef: '08031234567', amount: 500 };
const KEY = 'idem-key-0001';

describe('availability', () => {
  test('off unless BILLS_ENABLED=true (opt-in)', async () => {
    const { svc } = load({ enabled: false });
    await expect(svc.getCatalog(USER)).rejects.toMatchObject({ statusCode: 404 });
    await expect(svc.pay(USER, AIRTIME, KEY)).rejects.toMatchObject({ statusCode: 404 });
  });
  test('catalog lists the enabled categories', async () => {
    const { svc } = load();
    expect(await svc.getCatalog(USER)).toMatchObject({ categories: ['AIRTIME', 'DATA', 'ELECTRICITY', 'CABLE_TV'], limits: { min: 50, max: 100000 } });
  });
  test('unsupported country is refused', async () => {
    const { svc } = load();
    await expect(svc.getCatalog({ id: 'u', countryCode: 'FR' })).rejects.toMatchObject({ statusCode: 404 });
  });
});

describe('admin master switch (Live / Off)', () => {
  test('never saved and BILLS_ENABLED unset: off', async () => {
    const { svc } = load({ enabled: false });
    delete process.env.BILLS_ENABLED;
    await expect(svc.getCatalog(USER)).rejects.toMatchObject({ statusCode: 404, code: 'BILLS_UNAVAILABLE' });
  });
  test('admin can switch bills Live without any environment change', async () => {
    const { svc } = load({ enabled: false });
    delete process.env.BILLS_ENABLED;
    const v = await svc.saveSettings('admin1', { enabled: true });
    expect(v).toMatchObject({ enabled: true, switchedOn: true, envLocked: false });
    expect((await svc.getCatalog(USER)).categories).toContain('AIRTIME');
  });
  test('admin can switch bills Off even though BILLS_ENABLED=true; paying and browsing stop at once', async () => {
    const { svc } = load();
    await svc.saveSettings('admin1', { enabled: false });
    await expect(svc.getCatalog(USER)).rejects.toMatchObject({ statusCode: 404 });
    await expect(svc.pay(USER, AIRTIME, KEY)).rejects.toMatchObject({ statusCode: 404, code: 'BILLS_UNAVAILABLE' });
    expect(await svc.adminSettings()).toMatchObject({ enabled: false, switchedOn: false });
  });
  test('an order already paid for still settles and can be read while the switch is Off', async () => {
    let state = { state: 'PENDING' };
    const timeoutErr = () => Object.assign(new Error('timeout'), { statusCode: 502 });
    const { svc, db } = load({ adapter: { pay: async () => { throw timeoutErr(); }, status: async () => state } });
    const r = await svc.pay(USER, AIRTIME, KEY);
    expect(db.orders[0].status).toBe('PROCESSING');
    await svc.saveSettings('admin1', { enabled: false });
    state = { state: 'COMPLETED', token: null };
    await svc.reconcile(r.orderId);
    expect(db.orders[0].status).toBe('COMPLETED');
    expect((await svc.getOrder(USER, r.orderId)).status).toBe('COMPLETED');
  });
  test('BILLS_ENABLED=false on the server is a hard lock the admin cannot override', async () => {
    const { svc, db } = load({ enabled: false });
    await expect(svc.saveSettings('a', { enabled: true })).rejects.toThrow(/locked off/);
    expect(db.settings).toBeUndefined();
    expect(await svc.adminSettings()).toMatchObject({ enabled: false, envLocked: true });
  });
  test('cannot go Live when the provider has no credentials', async () => {
    const { svc } = load({ adapter: { isConfigured: () => false } });
    await expect(svc.saveSettings('a', { enabled: true })).rejects.toThrow(/not set up/);
  });
  test('the switch must be a real on/off value', async () => {
    const { svc } = load();
    await expect(svc.saveSettings('a', { enabled: 'yes' })).rejects.toMatchObject({ statusCode: 400 });
  });
  test('saving fees does not flip the switch', async () => {
    const { svc, db } = load();
    await svc.saveSettings('a', { enabled: false });
    await svc.saveSettings('a', { fees: { AIRTIME: { flat: 5 } } });
    expect(db.settings.enabled).toBe(false);
  });
});

describe('catalog', () => {
  test('billers and items are neutral and carry composite item ids', async () => {
    const { svc } = load();
    expect(await svc.getBillers(USER, 'ELECTRICITY')).toEqual([{ id: 'BIL_IKEDC', name: 'Ikeja Electric', logo: null }]);
    const items = await svc.getItems(USER, 'ELECTRICITY', 'BIL_IKEDC');
    expect(items[1]).toMatchObject({ id: 'BIL_IKEDC~FIX_1', amount: 1000, fixedAmount: true });
    expect(items[0]).toMatchObject({ amount: null, fixedAmount: false, resolvable: true });
  });
  test('a biller outside the category is refused', async () => {
    const { svc } = load();
    await expect(svc.getItems(USER, 'AIRTIME', 'BIL_IKEDC')).rejects.toMatchObject({ statusCode: 404 });
  });
});

describe('pay', () => {
  test('happy path: debits once, calls the provider with our reference, completes', async () => {
    const { svc, db, walletOps, fw } = load({ adapter: { status: async () => ({ state: 'COMPLETED', token: '1234-5678' }) } });
    const r = await svc.pay(USER, AIRTIME, KEY);
    expect(r).toMatchObject({ status: 'COMPLETED', amount: 500, category: 'AIRTIME' });
    expect(r.customerRef).toBe('080••••567');
    expect(walletOps.debitWallet).toHaveBeenCalledTimes(1);
    expect(fw.pay).toHaveBeenCalledWith(expect.objectContaining({ billerCode: 'BIL_MTN', itemCode: 'AT_MTN', customer: '08031234567', amount: 500, reference: db.orders[0].reference, country: 'NG' }));
    expect(db.balance).toBe(9500);
    expect(db.txs[0]).toMatchObject({ type: 'DEBIT', status: 'COMPLETED' });
    expect(JSON.stringify(r)).not.toMatch(/flutterwave|paystack/i);
  });
  test('electricity token reaches the customer only when completed', async () => {
    const { svc } = load({ adapter: { status: async () => ({ state: 'COMPLETED', token: '1111-2222-3333' }) } });
    const r = await svc.pay(USER, { category: 'ELECTRICITY', itemId: 'BIL_IKEDC~UB_PREP', customerRef: '45012345678', amount: 2000 }, KEY);
    expect(r.token).toBe('1111-2222-3333');
  });
  test('a fixed-price item is charged its own price, never the client amount', async () => {
    const { svc, walletOps } = load();
    const r = await svc.pay(USER, { category: 'ELECTRICITY', itemId: 'BIL_IKEDC~FIX_1', customerRef: '45012345678', amount: 1 }, KEY);
    expect(r.amount).toBe(1000);
    expect(walletOps.debitWallet.mock.calls[0][2]).toBe(1000);
  });
  test('variable amount must be within limits', async () => {
    const { svc, walletOps } = load();
    await expect(svc.pay(USER, { ...AIRTIME, amount: 10 }, KEY)).rejects.toMatchObject({ statusCode: 400, code: 'AMOUNT_OUT_OF_RANGE' });
    await expect(svc.pay(USER, { ...AIRTIME, amount: 10000000 }, KEY)).rejects.toMatchObject({ statusCode: 400 });
    expect(walletOps.debitWallet).not.toHaveBeenCalled();
  });
  test('input checks: customer number, item id, idempotency key', async () => {
    const { svc } = load();
    await expect(svc.pay(USER, { ...AIRTIME, customerRef: "08; DROP" }, KEY)).rejects.toMatchObject({ statusCode: 400 });
    await expect(svc.pay(USER, { ...AIRTIME, itemId: 'BIL_MTN' }, KEY)).rejects.toMatchObject({ statusCode: 400 });
    await expect(svc.pay(USER, { ...AIRTIME, itemId: 'a~b~c' }, KEY)).rejects.toMatchObject({ statusCode: 400 });
    await expect(svc.pay(USER, AIRTIME, undefined)).rejects.toMatchObject({ statusCode: 400, code: 'IDEMPOTENCY_KEY_REQUIRED' });
  });
  test('refuses when withdrawable money does not cover it (onboarding bonus is not spendable)', async () => {
    const { svc, walletOps } = load({ balance: 10000, withdrawable: 300 });
    await expect(svc.pay(USER, AIRTIME, KEY)).rejects.toMatchObject({ statusCode: 400, code: 'INSUFFICIENT_FUNDS' });
    expect(walletOps.debitWallet).not.toHaveBeenCalled();
  });
  test('same key = same order, provider called once; same key with a different request is refused', async () => {
    const { svc, fw, db } = load();
    const a = await svc.pay(USER, AIRTIME, KEY);
    const b = await svc.pay(USER, AIRTIME, KEY);
    expect(b.orderId).toBe(a.orderId);
    expect(fw.pay).toHaveBeenCalledTimes(1);
    expect(db.balance).toBe(9500);
    await expect(svc.pay(USER, { ...AIRTIME, amount: 900 }, KEY)).rejects.toMatchObject({ statusCode: 409, code: 'IDEMPOTENCY_KEY_REUSED' });
  });
});

describe('failure handling', () => {
  const refused = () => Object.assign(new AppError('Insufficient merchant balance', 400), { definite: true });
  const timeout = () => Object.assign(new AppError('timeout', 502), { definite: false });

  test('a definite provider refusal refunds the wallet exactly once and says so', async () => {
    const { svc, db, walletOps } = load({ adapter: { pay: async () => { throw refused(); } } });
    const r = await svc.pay(USER, AIRTIME, KEY);
    expect(r.status).toBe('FAILED');
    expect(r.message).toBe('Insufficient merchant balance');
    expect(db.balance).toBe(10000);
    expect(walletOps.creditWallet).toHaveBeenCalledTimes(1);
    expect(db.txs.find((t) => t.reference.startsWith('BILL-'))).toMatchObject({ status: 'FAILED' });
    expect(db.txs.find((t) => t.type === 'REFUND')).toMatchObject({ amount: 500, status: 'COMPLETED' });
  });
  test('an uncertain outcome is NOT refunded: the order stays open as PENDING', async () => {
    const { svc, db, walletOps } = load({ adapter: { pay: async () => { throw timeout(); }, status: async () => ({ state: 'PENDING' }) } });
    const r = await svc.pay(USER, AIRTIME, KEY);
    expect(r.status).toBe('PENDING');
    expect(db.orders[0].status).toBe('PROCESSING');
    expect(db.balance).toBe(9500);
    expect(walletOps.creditWallet).not.toHaveBeenCalled();
  });
  test('reconcile: provider says FAILED -> refund; running it twice never refunds twice', async () => {
    let state = { state: 'PENDING' };
    const { svc, db, walletOps } = load({ adapter: { pay: async () => { throw timeout(); }, status: async () => state } });
    const r = await svc.pay(USER, AIRTIME, KEY);
    state = { state: 'FAILED', message: 'declined' };
    await Promise.all([svc.reconcile(r.orderId), svc.reconcile(r.orderId), svc.reconcile(r.orderId)]);
    expect(walletOps.creditWallet).toHaveBeenCalledTimes(1);
    expect(db.balance).toBe(10000);
    expect((await svc.getOrder(USER, r.orderId)).status).toBe('FAILED');
  });
  test('reconcile: provider says COMPLETED later -> completes, no refund', async () => {
    let state = { state: 'PENDING' };
    const { svc, db, walletOps } = load({ adapter: { pay: async () => { throw timeout(); }, status: async () => state } });
    const r = await svc.pay(USER, AIRTIME, KEY);
    state = { state: 'COMPLETED', token: null };
    expect((await svc.getOrder(USER, r.orderId)).status).toBe('COMPLETED');
    expect(walletOps.creditWallet).not.toHaveBeenCalled();
    expect(db.txs[0].status).toBe('COMPLETED');
  });
  test('"provider has no record" refunds only after the stale window', async () => {
    const { svc, db, walletOps } = load({ adapter: { pay: async () => { throw timeout(); }, status: async () => ({ state: 'NOT_FOUND' }) } });
    const r = await svc.pay(USER, AIRTIME, KEY);
    await svc.reconcile(r.orderId);
    expect(walletOps.creditWallet).not.toHaveBeenCalled();
    db.orders[0].createdAt = new Date(Date.now() - 3 * 3600 * 1000);
    await svc.reconcile(r.orderId);
    expect(walletOps.creditWallet).toHaveBeenCalledTimes(1);
  });
  test('provider status unreachable leaves the order open', async () => {
    const { svc, db } = load({ adapter: { pay: async () => { throw timeout(); }, status: async () => { throw new Error('down'); } } });
    const r = await svc.pay(USER, AIRTIME, KEY);
    await svc.reconcile(r.orderId);
    expect(db.orders[0].status).toBe('PROCESSING');
  });
});

describe('orders', () => {
  test('a customer cannot read someone else\'s order', async () => {
    const { svc } = load();
    const r = await svc.pay(USER, AIRTIME, KEY);
    await expect(svc.getOrder({ id: 'intruder' }, r.orderId)).rejects.toMatchObject({ statusCode: 404 });
  });
  test('reconcileOpen settles open orders for the job', async () => {
    let state = { state: 'PENDING' };
    const { svc, db } = load({ adapter: { pay: async () => { throw Object.assign(new AppError('t', 502), { definite: false }); }, status: async () => state } });
    await svc.pay(USER, AIRTIME, KEY);
    db.orders[0].updatedAt = new Date(Date.now() - 5 * 60 * 1000);
    state = { state: 'COMPLETED' };
    expect(await svc.reconcileOpen({ minAgeSec: 60 })).toEqual({ checked: 1, settled: 1 });
  });
});

describe('validate', () => {
  test('resolvable items return the customer name; airtime is not resolvable', async () => {
    const { svc, fw } = load();
    expect(await svc.validateCustomer(USER, { category: 'ELECTRICITY', itemId: 'BIL_IKEDC~UB_PREP', customerRef: '45012345678' })).toMatchObject({ customerName: 'ADA OBI', verified: true });
    expect(await svc.validateCustomer(USER, { category: 'AIRTIME', itemId: 'BIL_MTN~AT_MTN', customerRef: '08031234567' })).toEqual({ customerName: null, verified: false });
    expect(fw.validate).toHaveBeenCalledTimes(1);
  });
});

describe('service fee', () => {
  const ELEC = { category: 'ELECTRICITY', itemId: 'BIL_IKEDC~UB_PREP', customerRef: '45012345678', amount: 2000 };

  test('catalog publishes the rules so the app can show the fee before paying', async () => {
    const { svc } = load({ env: { BILLS_FEE_ELECTRICITY: '50', BILLS_FEE_CABLE_TV: '1%:20:200' } });
    const c = await svc.getCatalog(USER);
    expect(c.fees.ELECTRICITY).toEqual({ flat: 50, pct: 0, min: 0, max: 0 });
    expect(c.fees.CABLE_TV).toMatchObject({ pct: 1, min: 20, max: 200 });
    expect(c.fees.AIRTIME).toEqual({ flat: 0, pct: 0, min: 0, max: 0 });
  });
  test('customer is charged bill + fee; the provider is paid the bill only', async () => {
    const { svc, db, fw, walletOps } = load({ env: { BILLS_FEE_ELECTRICITY: '50' } });
    const r = await svc.pay(USER, { ...ELEC, expectedTotal: 2050 }, KEY);
    expect(r).toMatchObject({ amount: 2000, fee: 50, total: 2050, status: 'COMPLETED' });
    expect(walletOps.debitWallet.mock.calls[0][2]).toBe(2050);
    expect(fw.pay).toHaveBeenCalledWith(expect.objectContaining({ amount: 2000 }));
    expect(db.balance).toBe(7950);
    expect(db.orders[0].fee).toBe(50);
    expect(db.txs[0]).toMatchObject({ type: 'DEBIT', amount: 2050 });
  });
  test('a failed payment refunds bill AND fee', async () => {
    const refused = Object.assign(new AppError('declined', 400), { definite: true });
    const { svc, db, walletOps } = load({ env: { BILLS_FEE_ELECTRICITY: '50' }, adapter: { pay: async () => { throw refused; } } });
    const r = await svc.pay(USER, ELEC, KEY);
    expect(r).toMatchObject({ status: 'FAILED', fee: 50 });
    expect(walletOps.creditWallet.mock.calls[0][2]).toBe(2050);
    expect(db.balance).toBe(10000);
    expect(db.txs.find((t) => t.type === 'REFUND').amount).toBe(2050);
  });
  test('refused when the total the customer saw is no longer the total (fee changed)', async () => {
    const { svc, walletOps } = load({ env: { BILLS_FEE_ELECTRICITY: '75' } });
    await expect(svc.pay(USER, { ...ELEC, expectedTotal: 2050 }, KEY)).rejects.toMatchObject({ statusCode: 409, code: 'PRICE_CHANGED' });
    expect(walletOps.debitWallet).not.toHaveBeenCalled();
  });
  test('the fee counts towards the balance check', async () => {
    const { svc } = load({ env: { BILLS_FEE_ELECTRICITY: '50' }, balance: 2030, withdrawable: 2030 });
    await expect(svc.pay(USER, ELEC, KEY)).rejects.toMatchObject({ code: 'INSUFFICIENT_FUNDS' });
  });
  test('no fee configured = unchanged behaviour', async () => {
    const { svc, db } = load();
    const r = await svc.pay(USER, { ...ELEC, expectedTotal: 2000 }, KEY);
    expect(r).toMatchObject({ fee: 0, total: 2000 });
    expect(db.balance).toBe(8000);
  });
  test('earnings summary counts fees only on completed orders', async () => {
    const { svc, db } = load({ env: { BILLS_FEE_ELECTRICITY: '50' } });
    await svc.pay(USER, ELEC, 'idem-key-aaaa1');
    await svc.pay(USER, { ...ELEC, amount: 3000 }, 'idem-key-aaaa2');
    db.orders[1].status = 'FAILED';
    const e = await svc.earningsSummary();
    expect(e).toMatchObject({ completed: 1, failed: 1, volume: 2000, fees: 50 });
    expect(e.byCategory).toEqual([{ category: 'ELECTRICITY', orders: 1, volume: 2000, fees: 50 }]);
  });
});

describe('admin-editable settings', () => {
  const ELEC = { category: 'ELECTRICITY', itemId: 'BIL_IKEDC~UB_PREP', customerRef: '45012345678', amount: 2000 };

  test('saved fee rules win over the environment and apply to new payments immediately', async () => {
    const { svc, db } = load({ env: { BILLS_FEE_ELECTRICITY: '50' } });
    const v = await svc.saveSettings('admin1', { fees: { ELECTRICITY: { flat: 0, pct: 2, min: 30, max: 100 } } });
    expect(v.categories.find((c) => c.id === 'ELECTRICITY').fee).toEqual({ flat: 0, pct: 2, min: 30, max: 100 });
    expect((await svc.getCatalog(USER)).fees.ELECTRICITY).toMatchObject({ pct: 2 });
    expect((await svc.pay(USER, ELEC, KEY)).fee).toBe(40); // 2% of 2000
    expect(db.settings.fees.ELECTRICITY.pct).toBe(2);
  });
  test('categories without a saved rule keep the environment value', async () => {
    const { svc } = load({ env: { BILLS_FEE_CABLE_TV: '75' } });
    await svc.saveSettings('a', { fees: { ELECTRICITY: { flat: 10 } } });
    const c = await svc.getCatalog(USER);
    expect(c.fees.CABLE_TV.flat).toBe(75);
    expect(c.fees.ELECTRICITY.flat).toBe(10);
  });
  test('saving only fees does not touch categories, and vice versa', async () => {
    const { svc, db } = load();
    await svc.saveSettings('a', { categories: ['AIRTIME', 'ELECTRICITY'] });
    await svc.saveSettings('a', { fees: { AIRTIME: { flat: 5 } } });
    expect(db.settings.categories).toEqual(['AIRTIME', 'ELECTRICITY']);
    expect((await svc.getCatalog(USER)).categories).toEqual(['AIRTIME', 'ELECTRICITY']);
  });
  test('a switched-off category cannot be bought', async () => {
    const { svc } = load();
    await svc.saveSettings('a', { categories: ['AIRTIME'] });
    await expect(svc.pay(USER, ELEC, KEY)).rejects.toMatchObject({ statusCode: 404, code: 'CATEGORY_UNAVAILABLE' });
  });
  test('bad input is refused with a clear message and nothing is saved', async () => {
    const { svc, db } = load();
    await expect(svc.saveSettings('a', { fees: { ELECTRICITY: { flat: -5 } } })).rejects.toMatchObject({ statusCode: 400 });
    await expect(svc.saveSettings('a', { fees: { ELECTRICITY: { pct: 60 } } })).rejects.toMatchObject({ statusCode: 400 });
    await expect(svc.saveSettings('a', { fees: { ELECTRICITY: { pct: 1, min: 500, max: 100 } } })).rejects.toThrow(/minimum fee cannot be higher/);
    await expect(svc.saveSettings('a', { fees: { NOPE: { flat: 1 } } })).rejects.toThrow(/Unknown category/);
    await expect(svc.saveSettings('a', { fees: { ELECTRICITY: { flat: 'abc' } } })).rejects.toMatchObject({ statusCode: 400 });
    await expect(svc.saveSettings('a', { categories: ['AIRTIME', 'WAT'] })).rejects.toThrow(/Unknown category/);
    expect(db.settings).toBeUndefined();
  });
  test('admin view reports the master switch and every category', async () => {
    const { svc } = load();
    const v = await svc.adminSettings();
    expect(v).toMatchObject({ enabled: true, providerConfigured: true });
    expect(v.categories.map((c) => c.id)).toEqual(['AIRTIME', 'DATA', 'ELECTRICITY', 'CABLE_TV', 'INTERNET', 'EDUCATION']);
    expect(v.categories.find((c) => c.id === 'AIRTIME').enabled).toBe(true);
    expect(v.categories.find((c) => c.id === 'INTERNET').enabled).toBe(false);
  });
  test('a settings read failure never stops payments (falls back to env)', async () => {
    const { svc, prisma } = load({ env: { BILLS_FEE_ELECTRICITY: '50' } });
    prisma.systemSettings.findUnique.mockRejectedValue(new Error('db down'));
    expect((await svc.pay(USER, ELEC, KEY)).fee).toBe(50);
  });
});
