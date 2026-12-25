'use strict';
// Login PIN + transaction PIN: format/weakness rules, hashing, owner proof, lockout, and the money-route guard.
const bcrypt = require('bcryptjs');

const store = {};
jest.mock('../src/lib/prisma', () => ({
  userPin: {
    findUnique: async ({ where }) => store[where.userId] || null,
    upsert: async ({ where, create, update }) => { store[where.userId] = { ...(store[where.userId] || { loginPinFailed: 0, txnPinFailed: 0 }), ...(store[where.userId] ? update : create) }; return store[where.userId]; },
    update: async ({ where, data }) => { Object.assign(store[where.userId], data); return store[where.userId]; },
    updateMany: async ({ where, data }) => { if (store[where.userId]) Object.assign(store[where.userId], data); return { count: 1 }; },
  },
}));

const pin = require('../src/services/pin.service');
const { requireTxnPin } = require('../src/middleware/txnPin.middleware');

const U = 'user-1';
let user;
beforeAll(async () => { user = { id: U, email: 'a@b.com', phone: '+2348110252143', authProvider: 'PASSWORD', password: await bcrypt.hash('Passw0rd!', 4) }; });
beforeEach(() => { Object.keys(store).forEach((k) => delete store[k]); delete process.env.TXN_PIN_REQUIRED; });

describe('PIN rules', () => {
  test('exact length per type', () => {
    expect(() => pin.validatePin('1357', 'login')).toThrow(/exactly 6/);
    expect(() => pin.validatePin('135792', 'transaction')).toThrow(/exactly 4/);
    expect(() => pin.validatePin('13a7', 'transaction')).toThrow(/digits/);
  });
  test('guessable PINs are refused', () => {
    ['1111', '1234', '4321', '0000', '2580'].forEach((p) => expect(() => pin.validatePin(p, 'transaction')).toThrow(/too easy/));
    ['123456', '111111', '654321', '121212'].forEach((p) => expect(() => pin.validatePin(p, 'login')).toThrow(/too easy/));
    expect(() => pin.validatePin('2143', 'transaction', { phone: '+2348110252143' })).toThrow(/too easy/);
    expect(() => pin.validatePin('7291', 'transaction')).not.toThrow();
    expect(() => pin.validatePin('482915', 'login')).not.toThrow();
  });
});

describe('set / verify / lockout', () => {
  test('first PIN needs the password; hash is stored, not the PIN', async () => {
    await expect(pin.setPin(user, 'transaction', '7291', {})).rejects.toMatchObject({ code: 'PIN_PROOF_REQUIRED' });
    await expect(pin.setPin(user, 'transaction', '7291', { password: 'wrong' })).rejects.toMatchObject({ code: 'PIN_PROOF_INVALID' });
    const st = await pin.setPin(user, 'transaction', '7291', { password: 'Passw0rd!' });
    expect(st.hasTransactionPin).toBe(true);
    expect(JSON.stringify(store[U])).not.toContain('7291');
    await expect(pin.verify(U, 'transaction', '7291')).resolves.toBe(true);
  });
  test('change with the current PIN', async () => {
    await pin.setPin(user, 'transaction', '7291', { password: 'Passw0rd!' });
    await expect(pin.setPin(user, 'transaction', '8352', { currentPin: '0000' })).rejects.toMatchObject({ code: 'PIN_WRONG' });
    await pin.setPin(user, 'transaction', '8352', { currentPin: '7291' });
    await expect(pin.verify(U, 'transaction', '7291')).rejects.toMatchObject({ code: 'PIN_WRONG' });
    await expect(pin.verify(U, 'transaction', '8352')).resolves.toBe(true);
  });
  test('5 wrong tries lock it; the right PIN is then refused until the lock ends', async () => {
    await pin.setPin(user, 'transaction', '7291', { password: 'Passw0rd!' });
    for (let i = 1; i <= 4; i += 1) await expect(pin.verify(U, 'transaction', '1357')).rejects.toMatchObject({ code: 'PIN_WRONG', details: { attemptsLeft: 5 - i } });
    await expect(pin.verify(U, 'transaction', '1357')).rejects.toMatchObject({ code: 'PIN_LOCKED' });
    await expect(pin.verify(U, 'transaction', '7291')).rejects.toMatchObject({ code: 'PIN_LOCKED' });
    store[U].txnPinLockedUntil = new Date(Date.now() - 1000);          // lock expires
    await expect(pin.verify(U, 'transaction', '7291')).resolves.toBe(true);
    expect(store[U].txnPinFailed).toBe(0);
  });
  test('login and transaction PINs must differ and are independent', async () => {
    await pin.setPin(user, 'login', '482915', { password: 'Passw0rd!' });
    await pin.setPin(user, 'transaction', '7291', { password: 'Passw0rd!' });
    await expect(pin.verify(U, 'transaction', '482915')).rejects.toMatchObject({ code: 'PIN_WRONG' });
    await expect(pin.verify(U, 'login', '482915')).resolves.toBe(true);
  });
  test('remove needs proof', async () => {
    await pin.setPin(user, 'login', '482915', { password: 'Passw0rd!' });
    await expect(pin.removePin(user, 'login', {})).rejects.toMatchObject({ code: 'PIN_PROOF_REQUIRED' });
    const st = await pin.removePin(user, 'login', { currentPin: '482915' });
    expect(st.hasLoginPin).toBe(false);
  });
  test('Google accounts cannot use a password as proof', async () => {
    await expect(pin.setPin({ ...user, authProvider: 'GOOGLE' }, 'login', '482915', { password: 'Passw0rd!' })).rejects.toMatchObject({ code: 'PIN_PROOF_REQUIRED' });
  });
});

describe('requireTxnPin guard', () => {
  const run = async (body = {}, headers = {}) => {
    const req = { user: { id: U }, body, get: (h) => headers[h.toLowerCase()] };
    const out = { status: 0, json: null, next: false };
    const res = { status(c) { out.status = c; return this; }, json(j) { out.json = j; return this; } };
    await requireTxnPin(req, res, (e) => { out.next = true; out.err = e; });
    return { out, req };
  };
  test('off by default: nothing changes for old app builds', async () => {
    expect((await run()).out.next).toBe(true);
  });
  describe('when required', () => {
    beforeEach(() => { process.env.TXN_PIN_REQUIRED = 'true'; });
    test('no PIN set yet -> TXN_PIN_NOT_SET', async () => {
      const { out } = await run({ amount: 5 });
      expect(out.status).toBe(403); expect(out.json.code).toBe('TXN_PIN_NOT_SET'); expect(out.next).toBe(false);
    });
    test('PIN missing / wrong / right', async () => {
      await pin.setPin(user, 'transaction', '7291', { password: 'Passw0rd!' });
      expect((await run({ amount: 5 })).out.json.code).toBe('TXN_PIN_REQUIRED');
      const bad = (await run({ amount: 5, txnPin: '1357' })).out;
      expect(bad.json.code).toBe('TXN_PIN_INVALID'); expect(bad.json.attemptsLeft).toBe(4);
      const good = await run({ amount: 5, txnPin: '7291' });
      expect(good.out.next).toBe(true);
      expect(good.req.body.txnPin).toBeUndefined();      // never left in the body for later code or logs
    });
    test('header works too, and a locked PIN answers 423', async () => {
      await pin.setPin(user, 'transaction', '7291', { password: 'Passw0rd!' });
      expect((await run({}, { 'x-txn-pin': '7291' })).out.next).toBe(true);
      for (let i = 0; i < 5; i += 1) await run({ txnPin: '1357' });
      const locked = (await run({ txnPin: '7291' })).out;
      expect(locked.status).toBe(423); expect(locked.json.code).toBe('TXN_PIN_LOCKED');
    });
  });
});
