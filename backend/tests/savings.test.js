jest.mock('../src/services/walletOps', () => ({ walletRef: async () => ({ id: 'w1', currency: 'NGN' }), debitWallet: jest.fn(), creditWallet: jest.fn() }));
const ops = require('../src/services/walletOps');
const svc = require('../src/services/savings.service');

const pot = (over) => ({ id: 'p1', userId: 'u1', name: 'Trip', target: 1000, saved: 500, currency: 'NGN', status: 'ACTIVE', unlockAt: new Date(Date.now() + 86400000), ...over });
const db = (row) => {
  const tx = { savingsPot: { findUnique: async () => row, updateMany: async () => ({ count: 1 }) }, walletTransaction: { create: jest.fn() } };
  return { ...tx, $transaction: (fn) => fn(tx) };
};
beforeEach(() => { jest.clearAllMocks(); delete process.env.SAVINGS_ENABLED; });

test('a locked pot does not pay out', async () => {
  await expect(svc.release(db(pot()), 'u1', 'p1')).rejects.toThrow('locked');
  expect(ops.creditWallet).not.toHaveBeenCalled();
});
test('a reached target pays out, even with savings switched off', async () => {
  await expect(svc.release(db(pot({ saved: 1000 })), 'u1', 'p1')).resolves.toEqual({ released: 1000 });
  expect(ops.creditWallet).toHaveBeenCalledTimes(1);
});
test('another user cannot take the money', async () => {
  await expect(svc.release(db(pot({ saved: 1000 })), 'u2', 'p1')).rejects.toThrow('not found');
});
test('no new money while switched off', async () => {
  await expect(svc.add(db(pot()), 'u1', 'p1', { amount: 100, key: 'abcdefgh' })).rejects.toThrow('not open');
  expect(ops.debitWallet).not.toHaveBeenCalled();
});

test('an account with savings cannot be deleted', async () => {
  await expect(svc.assertNothingSaved({ savingsPot: { count: async () => 1 } }, 'u1')).rejects.toThrow('locked savings');
});
test('early release needs a reason', async () => {
  await expect(svc.adminRelease(db(pot()), 'p1', '')).rejects.toThrow('reason');
  await expect(svc.adminRelease(db(pot()), 'p1', 'account closure')).resolves.toMatchObject({ released: 500 });
});
