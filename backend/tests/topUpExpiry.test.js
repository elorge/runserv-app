'use strict';
const { expireStale } = require('../src/services/topUpExpiry.job');

const H = 3600 * 1000;
const NOW = new Date('2026-12-23T22:00:00Z');
const mk = (id, ageH, provider = 'flutterwave') => ({ id, reference: `R-${id}`, provider, status: 'PENDING', type: 'CREDIT', amount: 100, description: 'Wallet top-up', createdAt: new Date(NOW - ageH * H), wallet: { user: { id: 'u', countryCode: 'NG' } } });

const fakePrisma = (rows) => ({
  walletTransaction: {
    findMany: async ({ where }) => rows.filter((r) => r.status === where.status && r.createdAt < where.createdAt.lt),
    updateMany: async ({ where, data }) => { const r = rows.find((x) => x.id === where.id && x.status === where.status); if (!r) return { count: 0 }; Object.assign(r, data); return { count: 1 }; },
  },
});

describe('abandoned top-up clean-up', () => {
  test('closes an old unpaid top-up, leaves a recent one alone', async () => {
    const rows = [mk('old', 30), mk('new', 2)];
    const r = await expireStale({ prisma: fakePrisma(rows), checkPaid: async () => false, now: NOW, hours: 24, log: {} });
    expect(r.expired).toBe(1);
    expect(rows[0].status).toBe('FAILED');
    expect(rows[0].description).toMatch(/not completed/);
    expect(rows[1].status).toBe('PENDING');
  });
  test('never touches a payment the provider says was paid', async () => {
    const rows = [mk('paid', 48)];
    const r = await expireStale({ prisma: fakePrisma(rows), checkPaid: async () => true, now: NOW, hours: 24, log: { warn() {} } });
    expect(r).toMatchObject({ expired: 0, paidStillPending: 1 });
    expect(rows[0].status).toBe('PENDING');
  });
  test('leaves it pending when the provider cannot be reached', async () => {
    const rows = [mk('unsure', 48)];
    const r = await expireStale({ prisma: fakePrisma(rows), checkPaid: async () => { throw new Error('timeout'); }, now: NOW, hours: 24, log: {} });
    expect(r).toMatchObject({ expired: 0, unsure: 1 });
    expect(rows[0].status).toBe('PENDING');
  });
});
