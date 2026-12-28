jest.mock('../src/lib/prisma', () => ({}));
const { makeDb } = require('./helpers/travelFake');
const B = require('../src/services/travel/travelBooking.service');
const W = require('../src/services/travel/travelWithdraw.service');
const J = require('../src/services/travel/travelJobs.service');
const SP = require('../src/services/travel/travelSponsor.service');
const ST = require('../src/services/travel/travelSettlement.service');
const terms = require('../src/services/travel/travelTerms.service');

const DAY = 86400000;
const NOW = new Date('2027-03-01T09:00:00Z');
const at = (d) => new Date(+NOW + d * DAY);
const VALUES = { utc_offset_minutes: 60, travel_hold_minutes: 10, travel_max_seats_per_booking: 10, travel_min_part_payment: 2000, travel_pay_full_days: 7, travel_short_notice_days: 14, travel_short_notice_deposit_percent: 50, travel_short_notice_due_days: 3, travel_staff_refund_limit: 50000, travel_sponsor_max_seats: 20, travel_sponsor_release_hours: 72 };
const settings = { getEffectiveSettings: async () => ({ values: VALUES, currency: 'NGN' }) };

const setup = async ({ partner = true, margin = 10 } = {}) => {
  const d = makeDb(); const { prisma, T } = d;
  T.partners.push({ id: 'p1', name: 'Movejeje', status: 'ACTIVE', marginPercent: margin, forfeitRunservSharePercent: 40 });
  T.events.push({ id: 'ev1', slug: 'trip', title: 'Cape Coast', status: 'PUBLISHED', countryCode: 'NG', currency: 'NGN', startAt: at(5), endAt: at(6), capacity: 20, seatsTaken: 0, minParticipants: 0, price: 20000, planEnabled: false, depositPercent: 25, finalDueDaysBefore: 7, graceHours: 24, tiers: [{ minDaysBefore: 0, type: 'ALL_PAID' }], transferCutoffHours: 48, resaleFeePercent: 10, forfeitRunservSharePercent: 40, isInternational: false, extras: [], partnerId: partner ? 'p1' : null });
  for (let i = 1; i <= 4; i++) { T.users.push({ id: `u${i}`, firstName: `User${i}`, lastName: 'T', countryCode: 'NG', phoneVerifiedAt: NOW }); T.wallets.push({ id: `w${i}`, userId: `u${i}`, balance: 100000, currency: 'NGN' }); await terms.accept(prisma, `u${i}`, { version: terms.VERSION }); }
  T.companies.push({ id: 'co1', name: 'Acme', status: 'ACTIVE', currency: 'NGN', walletBalance: 500000 });
  const ctx = (x = {}) => ({ settings, walletOps: d.walletOps, companyOps: d.companyOps, ops: d.companyOps, notify: async () => {}, now: NOW, ...x });
  let k = 0; const key = () => `k-${++k}-abcdefgh`;
  const u = (i) => ({ id: `u${i}`, countryCode: 'NG' });
  const book = async (i) => { const b = await B.hold(prisma, u(i), 'ev1', { qty: 1 }, ctx()); return B.pay(prisma, u(i), b.id, { amount: 20000, idempotencyKey: key() }, ctx()); };
  const finish = () => { T.events[0].status = 'COMPLETED'; T.events[0].resaleEvaluatedAt = NOW; T.bookings.filter((b) => b.status === 'PAID').forEach((b) => { b.status = 'COMPLETED'; }); };
  const bal = (acct) => T.ledger.filter((l) => l.account === acct).reduce((a, l) => a + (l.direction === 'CREDIT' ? l.amount : -l.amount), 0);
  const deps = { ledger: d.ledger, escrowBalance: d.escrowBalance, now: NOW, staff: { id: 'staff1' } };
  return { ...d, ctx, key, u, book, finish, bal, deps, prisma, T };
};
const rejects = async (p, code) => { try { await p; } catch (e) { expect(e.code).toBe(code); return e; } throw new Error(`expected ${code}`); };

test('splits the event account: margin on tickets + 40% of forfeits to Runserv, the rest to the partner; escrow ends at zero', async () => {
  const s = await setup();
  await s.book(1); await s.book(2); const b3 = await s.book(3);
  const q = await W.quote(s.prisma, s.u(3), b3.id, s.ctx());           // 5 days out, ALL_PAID tier: whole 20,000 forfeited
  await W.cancel(s.prisma, s.u(3), b3.id, { expectedRefund: q.refund, expectedForfeit: q.forfeit }, s.ctx());
  s.finish();
  const p = await ST.preview(s.prisma, 'ev1', { escrowBalance: s.escrowBalance });
  expect(p).toMatchObject({ ticketIncome: 40000, forfeitIncome: 20000, poolTotal: 60000, marginAmount: 4000, forfeitShare: 8000, revenueAmount: 12000, partnerAmount: 48000, blockers: [] });
  const r = await ST.settle(s.prisma, 'ev1', s.deps);
  expect(r).toMatchObject({ revenueAmount: 12000, partnerAmount: 48000, status: 'PENDING' });
  expect(s.bal('TRAVEL_ESCROW:ev1')).toBe(0);
  expect(s.bal('PLATFORM:TRAVEL_REVENUE')).toBe(12000);
  expect(s.bal('TRAVEL_PARTNER_PAYABLE:p1')).toBe(48000);
  expect((await J.reconcile(s.prisma, { raise: false })).problems).toEqual([]);
  await rejects(ST.settle(s.prisma, 'ev1', s.deps), 'TRAVEL_SETTLE_BLOCKED');   // cannot settle twice
});

test('mark paid closes the payable once, with a reference', async () => {
  const s = await setup(); await s.book(1); s.finish();
  const r = await ST.settle(s.prisma, 'ev1', s.deps);
  await rejects(ST.markPaid(s.prisma, r.id, { ...s.deps, transferRef: 'ab' }), 'TRAVEL_INVALID');
  const paid = await ST.markPaid(s.prisma, r.id, { ...s.deps, transferRef: 'FBN-12345' });
  expect(paid).toMatchObject({ status: 'PAID', transferRef: 'FBN-12345' });
  expect(s.bal('TRAVEL_PARTNER_PAYABLE:p1')).toBe(0);
  await rejects(ST.markPaid(s.prisma, r.id, { ...s.deps, transferRef: 'FBN-12345' }), 'TRAVEL_ALREADY_PAID');
  expect((await ST.list(s.prisma, { partnerId: 'p1' }))[0].status).toBe('PAID');
});

test('an event with no partner: everything is Runserv revenue and nothing is owed', async () => {
  const s = await setup({ partner: false }); await s.book(1); await s.book(2); s.finish();
  const r = await ST.settle(s.prisma, 'ev1', s.deps);
  expect(r).toMatchObject({ revenueAmount: 40000, partnerAmount: 0, status: 'PAID' });
  expect(s.bal('PLATFORM:TRAVEL_REVENUE')).toBe(40000);
});

test('blocked until finished, resale checked and nothing left open; refuses when the account does not match', async () => {
  const s = await setup(); await s.book(1);
  await rejects(ST.settle(s.prisma, 'ev1', s.deps), 'TRAVEL_SETTLE_BLOCKED');   // not finished
  s.T.events[0].status = 'COMPLETED';
  expect((await ST.preview(s.prisma, 'ev1', { escrowBalance: s.escrowBalance })).blockers.join(' ')).toMatch(/still open|resale/);
  s.finish();
  s.T.ledger.push({ account: 'TRAVEL_ESCROW:ev1', direction: 'CREDIT', amount: 5, currency: 'NGN' });
  const e = await rejects(ST.settle(s.prisma, 'ev1', s.deps), 'TRAVEL_SETTLE_BLOCKED');
  expect(e.details.blockers.join(' ')).toMatch(/does not match/);
  expect(s.T.settlements).toHaveLength(0);
});

test('company seats nobody used become income; claimed ones count as tickets', async () => {
  const s = await setup({ margin: 0 });
  const p = await SP.buy(s.prisma, { id: 'u1' }, s.T.companies[0], 'ev1', { qty: 3, idempotencyKey: s.key() }, s.ctx());
  s.T.employees.push({ id: 'e1', userId: 'u2', companyId: 'co1', isActive: true, inviteStatus: 'ACTIVE' });
  await SP.claim(s.prisma, { id: 'u2' }, p.codes[0].code, { now: NOW });
  s.finish();
  const r = await ST.settle(s.prisma, 'ev1', s.deps);
  expect(r).toMatchObject({ ticketIncome: 60000, poolTotal: 60000, partnerAmount: 60000 });
  expect(s.T.sponsorCodes.filter((c) => c.status === 'VOID')).toHaveLength(2);
  expect((await J.reconcile(s.prisma, { raise: false })).problems).toEqual([]);
});

test('supplier costs come off ticket income before the commission; settles to the same total; too-high costs block', async () => {
  const s = await setup({ margin: 10 });
  await s.book(1); await s.book(2);
  s.finish();
  s.T.events[0].supplierCosts = [{ label: 'Flights', amount: 25000 }, { label: 'Visas', amount: 5000 }];
  const p = await ST.preview(s.prisma, 'ev1', { escrowBalance: s.escrowBalance });
  expect(p).toMatchObject({ ticketIncome: 40000, supplierCosts: 30000, marginAmount: 1000, revenueAmount: 1000, partnerAmount: 39000, blockers: [] });   // 10% of (40,000 - 30,000)
  s.T.events[0].supplierCosts = [{ label: 'Flights', amount: 50000 }];
  expect((await ST.preview(s.prisma, 'ev1', { escrowBalance: s.escrowBalance })).blockers[0]).toMatch(/Supplier costs/);
  s.T.events[0].supplierCosts = [{ label: 'Flights', amount: 25000 }];
  const row = await ST.settle(s.prisma, 'ev1', s.deps);
  expect(row).toMatchObject({ supplierCosts: 25000, marginAmount: 1500, partnerAmount: 38500 });
});

test('no partner: supplier costs are ignored, everything is Runserv revenue', async () => {
  const s = await setup();
  s.T.events[0].partnerId = null; s.T.events[0].supplierCosts = [{ label: 'x', amount: 5000 }];
  await s.book(1); s.finish();
  expect(await ST.preview(s.prisma, 'ev1', { escrowBalance: s.escrowBalance })).toMatchObject({ supplierCosts: 0, revenueAmount: 20000, partnerAmount: 0 });
});
