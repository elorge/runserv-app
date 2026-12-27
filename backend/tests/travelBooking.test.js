jest.mock('../src/lib/prisma', () => ({}));
const { makeDb } = require('./helpers/travelFake');
const B = require('../src/services/travel/travelBooking.service');
const W = require('../src/services/travel/travelWithdraw.service');
const J = require('../src/services/travel/travelJobs.service');
const X = require('../src/services/travel/travelTransfer.service');
const terms = require('../src/services/travel/travelTerms.service');
const plan = require('../src/services/travel/travelPlan');

const DAY = 86400000;
const NOW = new Date('2027-03-01T09:00:00Z');
const VALUES = { utc_offset_minutes: 60, travel_hold_minutes: 10, travel_max_seats_per_booking: 10, travel_min_part_payment: 2000, travel_pay_full_days: 7, travel_short_notice_days: 14, travel_short_notice_deposit_percent: 50, travel_short_notice_due_days: 3, travel_staff_refund_limit: 50000 };
const settings = { getEffectiveSettings: async () => ({ values: VALUES, currency: 'NGN' }) };
const at = (days) => new Date(+NOW + days * DAY);
const TIERS = [{ minDaysBefore: 14, type: 'DEPOSIT' }, { minDaysBefore: 7, type: 'PRICE_PERCENT', value: 50 }, { minDaysBefore: 0, type: 'ALL_PAID' }];

const setup = async ({ startInDays = 40, capacity = 10, price = 45000, users = 3, balance = 200000, event = {} } = {}) => {
  const { prisma, T, walletOps } = makeDb();
  T.events.push({ id: 'ev1', slug: 'trip', title: 'Cape Coast', status: 'PUBLISHED', countryCode: 'NG', currency: 'NGN', startAt: at(startInDays), endAt: at(startInDays + 2), capacity, seatsTaken: 0, minParticipants: 0, price, planEnabled: true, depositPercent: 25, finalDueDaysBefore: 7, graceHours: 24, tiers: TIERS, transferCutoffHours: 48, resaleFeePercent: 10, forfeitRunservSharePercent: 40, isInternational: false, extras: [{ name: 'Transport', price: 5000 }], ...event });
  for (let i = 1; i <= users; i++) {
    T.users.push({ id: `u${i}`, firstName: `User${i}`, lastName: 'Test', countryCode: 'NG', phoneVerifiedAt: NOW, isSuspended: false, email: `u${i}@x.com`, phone: `080${i}` });
    T.wallets.push({ id: `w${i}`, userId: `u${i}`, balance, currency: 'NGN' });
    await terms.accept(prisma, `u${i}`, { version: terms.VERSION });
  }
  const sent = []; const notify = async (m) => { sent.push(m); };
  const ctx = (extra = {}) => ({ settings, walletOps, notify, now: NOW, ...extra });
  const u = (i = 1) => ({ id: `u${i}`, countryCode: 'NG' });
  let k = 0; const key = () => `key-${++k}-abcdefgh`;
  const escrow = () => T.ledger.filter((l) => l.account === 'TRAVEL_ESCROW:ev1').reduce((a, l) => a + (l.direction === 'CREDIT' ? l.amount : -l.amount), 0);
  return { prisma, T, walletOps, sent, ctx, u, key, escrow };
};
const rejects = async (p, code) => { try { await p; } catch (e) { expect(e.code).toBe(code); return e; } throw new Error(`expected ${code}`); };

describe('plan rules', () => {
  const e = { price: 45000, planEnabled: true, depositPercent: 25, finalDueDaysBefore: 7, graceHours: 24, isInternational: false };
  test('normal: 25% deposit, balance due end of day 7 days before', () => {
    const p = plan.planFor({ ...e, startAt: at(40) }, { values: VALUES, now: NOW });
    expect(p).toMatchObject({ available: true, deposit: 11250, balance: 33750 });
    expect(p.balanceDueAt.toISOString()).toBe(new Date(Date.UTC(2027, 3, 3, 22, 59, 59)).toISOString());   // 10 Apr start -> 3 Apr 23:59:59 Lagos
  });
  test('under 14 days: 50% and due 3 days before; under 7 days: pay in full; plan off: pay in full', () => {
    expect(plan.planFor({ ...e, startAt: at(10) }, { values: VALUES, now: NOW })).toMatchObject({ available: true, deposit: 22500, dueDaysBefore: 3 });
    expect(plan.planFor({ ...e, startAt: at(5) }, { values: VALUES, now: NOW })).toMatchObject({ available: false, reason: 'TOO_CLOSE', deposit: 45000 });
    expect(plan.planFor({ ...e, startAt: at(40), planEnabled: false }, { values: VALUES, now: NOW }).available).toBe(false);
  });
  test('international events do not use the short-notice rule', () => {
    expect(plan.planFor({ ...e, isInternational: true, depositPercent: 30, finalDueDaysBefore: 30, startAt: at(60) }, { values: VALUES, now: NOW })).toMatchObject({ deposit: 13500 });
  });
  test('extras are per person and paid by the due date, deposit is on the ticket only', () => {
    const p = plan.planFor({ ...e, startAt: at(40) }, { qty: 2, extrasTotal: 10000, values: VALUES, now: NOW });
    expect(p).toMatchObject({ total: 100000, deposit: 22500, balance: 77500 });
  });
});

describe('hold', () => {
  test('holds seats, freezes the plan, no money moves', async () => {
    const s = await setup();
    const b = await B.hold(s.prisma, s.u(), 'ev1', { qty: 2, attendees: [{ name: 'Ada Obi' }, { name: 'Bayo Obi' }], extras: [{ name: 'Transport' }] }, s.ctx());
    expect(b).toMatchObject({ status: 'HELD', qty: 2, total: 100000, depositAmount: 22500 });
    expect(s.T.events[0].seatsTaken).toBe(2); expect(s.T.wallets[0].balance).toBe(200000);
    expect(s.T.bookings[0].planSnapshot.tiers).toHaveLength(3);
    expect(new Date(b.holdExpiresAt)).toEqual(new Date(+NOW + 600000));
  });
  test('rules: terms, phone, quantity, names, extras, own double booking', async () => {
    const s = await setup();
    s.T.terms.length = 0; await rejects(B.hold(s.prisma, s.u(), 'ev1', { qty: 1 }, s.ctx()), 'TRAVEL_TERMS_REQUIRED');
    await terms.accept(s.prisma, 'u1', { version: terms.VERSION });
    s.T.users[0].phoneVerifiedAt = null; await rejects(B.hold(s.prisma, s.u(), 'ev1', { qty: 1 }, s.ctx()), 'TRAVEL_PHONE_REQUIRED'); s.T.users[0].phoneVerifiedAt = NOW;
    await rejects(B.hold(s.prisma, s.u(), 'ev1', { qty: 0 }, s.ctx()), 'TRAVEL_BAD_QTY');
    await rejects(B.hold(s.prisma, s.u(), 'ev1', { qty: 11 }, s.ctx()), 'TRAVEL_BAD_QTY');
    await rejects(B.hold(s.prisma, s.u(), 'ev1', { qty: 2, attendees: [{ name: 'Only One' }] }, s.ctx()), 'TRAVEL_BAD_ATTENDEES');
    await rejects(B.hold(s.prisma, s.u(), 'ev1', { qty: 1, extras: [{ name: 'Jet ski' }] }, s.ctx()), 'TRAVEL_BAD_EXTRA');
    await B.hold(s.prisma, s.u(), 'ev1', { qty: 1 }, s.ctx());
    const e = await rejects(B.hold(s.prisma, s.u(), 'ev1', { qty: 1 }, s.ctx()), 'TRAVEL_ALREADY_HELD'); expect(e.details.bookingId).toBeTruthy();
    s.T.events[0].status = 'CLOSED'; await rejects(B.hold(s.prisma, s.u(2), 'ev1', { qty: 1 }, s.ctx()), 'TRAVEL_CLOSED');
  });
  test('an expired hold is released by the sweep and the person can book again at once', async () => {
    const s = await setup(); await B.hold(s.prisma, s.u(), 'ev1', { qty: 3 }, s.ctx());
    const later = new Date(+NOW + 11 * 60000);
    expect(await B.expireHolds(s.prisma, { now: later })).toBe(1);
    expect(s.T.events[0].seatsTaken).toBe(0); expect(s.T.bookings[0].status).toBe('EXPIRED');
    expect(await B.expireHolds(s.prisma, { now: later })).toBe(0);
    await B.hold(s.prisma, s.u(), 'ev1', { qty: 1 }, s.ctx({ now: later }));   // fresh hold works
    // and without the sweep: booking over an expired hold releases it in the same step
    const s2 = await setup(); await B.hold(s2.prisma, s2.u(), 'ev1', { qty: 2 }, s2.ctx());
    await B.hold(s2.prisma, s2.u(), 'ev1', { qty: 1 }, s2.ctx({ now: later }));
    expect(s2.T.events[0].seatsTaken).toBe(1);
  });
});

describe('paying', () => {
  test('deposit reserves, part payments add up, final payment completes; escrow equals paid', async () => {
    const s = await setup(); const h = await B.hold(s.prisma, s.u(), 'ev1', { qty: 1 }, s.ctx());
    await rejects(B.pay(s.prisma, s.u(), h.id, { amount: 5000, idempotencyKey: s.key() }, s.ctx()), 'TRAVEL_BELOW_MINIMUM');
    let r = await B.pay(s.prisma, s.u(), h.id, { amount: 11250, idempotencyKey: s.key() }, s.ctx());
    expect(r).toMatchObject({ status: 'RESERVED', paidTotal: 11250, outstanding: 33750 }); expect(r.balanceDueAt).toBeTruthy(); expect(r.holdExpiresAt).toBeNull();
    await rejects(B.pay(s.prisma, s.u(), h.id, { amount: 1000, idempotencyKey: s.key() }, s.ctx()), 'TRAVEL_BELOW_MINIMUM');
    r = await B.pay(s.prisma, s.u(), h.id, { amount: 10000, idempotencyKey: s.key() }, s.ctx()); expect(r.paidTotal).toBe(21250);
    await rejects(B.pay(s.prisma, s.u(), h.id, { amount: 99999, idempotencyKey: s.key() }, s.ctx()), 'TRAVEL_OVERPAY');
    r = await B.pay(s.prisma, s.u(), h.id, { amount: 23750, idempotencyKey: s.key() }, s.ctx());
    expect(r).toMatchObject({ status: 'PAID', paidTotal: 45000, outstanding: 0 }); expect(r.balanceDueAt).toBeNull();
    expect(s.escrow()).toBe(45000); expect(s.T.wallets[0].balance).toBe(155000); expect(s.T.payments.map((p) => p.kind)).toEqual(['DEPOSIT', 'PART', 'BALANCE']);
    await rejects(B.pay(s.prisma, s.u(), h.id, { amount: 2000, idempotencyKey: s.key() }, s.ctx()), 'TRAVEL_BAD_STATE');
  });
  test('paying in full straight away; and no plan means full price is the minimum', async () => {
    const s = await setup({ startInDays: 5 }); const h = await B.hold(s.prisma, s.u(), 'ev1', { qty: 1 }, s.ctx());
    expect(h.planAvailable).toBe(false);
    await rejects(B.pay(s.prisma, s.u(), h.id, { amount: 20000, idempotencyKey: s.key() }, s.ctx()), 'TRAVEL_BELOW_MINIMUM');
    expect((await B.pay(s.prisma, s.u(), h.id, { amount: 45000, idempotencyKey: s.key() }, s.ctx())).status).toBe('PAID');
  });
  test('the same payment key charges once, even sent twice at the same time', async () => {
    const s = await setup(); const h = await B.hold(s.prisma, s.u(), 'ev1', { qty: 1 }, s.ctx()); const key = 'same-key-123456';
    const [a, b] = await Promise.allSettled([B.pay(s.prisma, s.u(), h.id, { amount: 11250, idempotencyKey: key }, s.ctx()), B.pay(s.prisma, s.u(), h.id, { amount: 11250, idempotencyKey: key }, s.ctx())]);
    expect(s.T.payments).toHaveLength(1); expect(s.T.wallets[0].balance).toBe(200000 - 11250);
    const again = await B.pay(s.prisma, s.u(), h.id, { amount: 11250, idempotencyKey: key }, s.ctx()); expect(again.repeated).toBe(true); expect(s.T.payments).toHaveLength(1);
    expect([a.status, b.status].filter((x) => x === 'fulfilled').length).toBeGreaterThanOrEqual(1);
  });
  test('different keys at the same moment cannot overpay: one wins, the other asks to retry', async () => {
    const s = await setup(); const h = await B.hold(s.prisma, s.u(), 'ev1', { qty: 1 }, s.ctx());
    const rs = await Promise.allSettled([B.pay(s.prisma, s.u(), h.id, { amount: 45000, idempotencyKey: s.key() }, s.ctx()), B.pay(s.prisma, s.u(), h.id, { amount: 45000, idempotencyKey: s.key() }, s.ctx())]);
    expect(rs.filter((x) => x.status === 'fulfilled')).toHaveLength(1); expect(s.T.bookings[0].paidTotal).toBe(45000); expect(s.escrow()).toBe(45000);
  });
  test('a short wallet rolls everything back: still HELD, nothing paid, no payment row', async () => {
    const s = await setup({ balance: 5000 }); const h = await B.hold(s.prisma, s.u(), 'ev1', { qty: 1 }, s.ctx());
    await rejects(B.pay(s.prisma, s.u(), h.id, { amount: 11250, idempotencyKey: s.key() }, s.ctx()), 'TRAVEL_INSUFFICIENT_FUNDS');
    expect(s.T.bookings[0]).toMatchObject({ status: 'HELD', paidTotal: 0 }); expect(s.T.payments).toHaveLength(0); expect(s.T.wallets[0].balance).toBe(5000); expect(s.escrow()).toBe(0);
  });
  test('cannot pay after the hold ran out, for someone else, or without a key', async () => {
    const s = await setup(); const h = await B.hold(s.prisma, s.u(), 'ev1', { qty: 1 }, s.ctx());
    await rejects(B.pay(s.prisma, s.u(), h.id, { amount: 11250 }, s.ctx()), 'TRAVEL_NEED_KEY');
    await rejects(B.pay(s.prisma, s.u(2), h.id, { amount: 11250, idempotencyKey: s.key() }, s.ctx()), 'TRAVEL_NOT_FOUND');
    await rejects(B.pay(s.prisma, s.u(), h.id, { amount: 11250, idempotencyKey: s.key() }, s.ctx({ now: new Date(+NOW + 11 * 60000) })), 'TRAVEL_HOLD_EXPIRED');
  });
});

describe('withdrawing (the worked example)', () => {
  const book = async (s, pay, now) => { const h = await B.hold(s.prisma, s.u(), 'ev1', { qty: 1 }, s.ctx()); await B.pay(s.prisma, s.u(), h.id, { amount: pay, idempotencyKey: s.key() }, s.ctx()); return h.id; };
  const cancel = async (s, id, now) => { const q = await W.quote(s.prisma, s.u(), id, { now }); const r = await W.cancel(s.prisma, s.u(), id, { expectedRefund: q.refund, expectedForfeit: q.forfeit }, { walletOps: s.walletOps, notify: async () => {}, now }); return { q, r }; };
  test('20 days before, deposit plus part paid (22,500): lose 11,250, get 11,250', async () => {
    const s = await setup({ startInDays: 40 }); const id = await book(s, 11250); await B.pay(s.prisma, s.u(), id, { amount: 11250, idempotencyKey: s.key() }, s.ctx());
    const { r } = await cancel(s, id, at(20)); expect(r).toMatchObject({ forfeit: 11250, refund: 11250 });
    expect(s.T.bookings[0]).toMatchObject({ status: 'CANCELLED_BY_USER', forfeitedTotal: 11250, refundedTotal: 11250 }); expect(s.T.events[0].seatsTaken).toBe(0);
    expect(s.T.wallets[0].balance).toBe(200000 - 22500 + 11250); expect(s.escrow()).toBe(11250);   // forfeited money stays in the event account
  });
  test('10 days before, paid in full: lose 22,500; 4 days before: lose all, resale eligible', async () => {
    const s = await setup({ startInDays: 40 }); const id = await book(s, 45000 / 1 >= 45000 ? 11250 : 0); await B.pay(s.prisma, s.u(), id, { amount: 33750, idempotencyKey: s.key() }, s.ctx());
    const { r } = await cancel(s, id, at(30)); expect(r).toMatchObject({ forfeit: 22500, refund: 22500 });
    const s2 = await setup({ startInDays: 40 }); const id2 = await book(s2, 11250); await B.pay(s2.prisma, s2.u(), id2, { amount: 33750, idempotencyKey: s2.key() }, s2.ctx());
    const o = await cancel(s2, id2, at(36)); expect(o.r).toMatchObject({ forfeit: 45000, refund: 0 }); expect(s2.T.bookings[0].resaleEligible).toBe(true);
  });
  test('holding only: cancel is free and frees the seats; confirmation must match the quote', async () => {
    const s = await setup(); const h = await B.hold(s.prisma, s.u(), 'ev1', { qty: 3 }, s.ctx());
    const q = await W.quote(s.prisma, s.u(), h.id, { now: NOW }); expect(q).toMatchObject({ paid: 0, refund: 0, free: true });
    await rejects(W.cancel(s.prisma, s.u(), h.id, {}, { walletOps: s.walletOps, now: NOW }), 'TRAVEL_CONFIRM_REQUIRED');
    await W.cancel(s.prisma, s.u(), h.id, { expectedRefund: 0, expectedForfeit: 0 }, { walletOps: s.walletOps, now: NOW });
    expect(s.T.events[0].seatsTaken).toBe(0);
  });
  test('a quote that went stale is rejected, and a double cancel refunds once', async () => {
    const s = await setup({ startInDays: 40 }); const id = await book(s, 11250);
    await rejects(W.cancel(s.prisma, s.u(), id, { expectedRefund: 11250, expectedForfeit: 0 }, { walletOps: s.walletOps, now: NOW }), 'TRAVEL_QUOTE_CHANGED');
    const q = await W.quote(s.prisma, s.u(), id, { now: NOW }); const body = { expectedRefund: q.refund, expectedForfeit: q.forfeit };
    const rs = await Promise.allSettled([W.cancel(s.prisma, s.u(), id, body, { walletOps: s.walletOps, now: NOW }), W.cancel(s.prisma, s.u(), id, body, { walletOps: s.walletOps, now: NOW })]);
    expect(rs.filter((x) => x.status === 'fulfilled')).toHaveLength(1); expect(s.T.refunds).toHaveLength(1); expect(s.T.wallets[0].balance).toBe(200000 - 11250 + q.refund);
  });
  test('cannot cancel once the event has started', async () => {
    const s = await setup(); const id = await book(s, 11250);
    await rejects(W.quote(s.prisma, s.u(), id, { now: at(41) }), 'TRAVEL_STARTED');
  });
});

describe('lapse, event cancel, minimum seats, resale', () => {
  test('unpaid balance lapses after the grace period: everything paid is kept, seat released', async () => {
    const s = await setup(); const h = await B.hold(s.prisma, s.u(), 'ev1', { qty: 1 }, s.ctx()); await B.pay(s.prisma, s.u(), h.id, { amount: 11250, idempotencyKey: s.key() }, s.ctx());
    const grace = new Date(s.T.bookings[0].graceEndsAt);
    expect(await W.lapseSweep(s.prisma, { walletOps: s.walletOps, notify: async () => {}, now: new Date(+grace - 1000) })).toBe(0);
    expect(await W.lapseSweep(s.prisma, { walletOps: s.walletOps, notify: async () => {}, now: new Date(+grace + 1000) })).toBe(1);
    expect(s.T.bookings[0]).toMatchObject({ status: 'LAPSED', forfeitedTotal: 11250, refundedTotal: 0, resaleEligible: true }); expect(s.T.events[0].seatsTaken).toBe(0);
    expect(await W.lapseSweep(s.prisma, { walletOps: s.walletOps, now: new Date(+grace + 5000) })).toBe(0);
  });
  test('cancelling an event refunds every booking in full, releases holds, escrow ends at zero', async () => {
    const s = await setup({ users: 4 });
    const a = await B.hold(s.prisma, s.u(1), 'ev1', { qty: 2 }, s.ctx()); await B.pay(s.prisma, s.u(1), a.id, { amount: 22500, idempotencyKey: s.key() }, s.ctx());
    const b = await B.hold(s.prisma, s.u(2), 'ev1', { qty: 1 }, s.ctx()); await B.pay(s.prisma, s.u(2), b.id, { amount: 45000, idempotencyKey: s.key() }, s.ctx());
    await B.hold(s.prisma, s.u(3), 'ev1', { qty: 1 }, s.ctx());
    const r = await W.cancelEvent(s.prisma, 'ev1', { walletOps: s.walletOps, notify: async () => {}, now: NOW });
    expect(r).toMatchObject({ refunded: 3, amount: 67500 });
    expect(s.T.events[0]).toMatchObject({ status: 'CANCELLED', seatsTaken: 0 }); expect(s.escrow()).toBe(0);
    expect(s.T.wallets.slice(0, 3).map((w) => w.balance)).toEqual([200000, 200000, 200000]);
    expect(s.T.bookings.every((x) => x.status === 'CANCELLED_BY_EVENT' && x.forfeitedTotal === 0)).toBe(true);
    expect((await W.cancelEvent(s.prisma, 'ev1', { walletOps: s.walletOps, now: NOW })).refunded).toBe(0);   // repeat does nothing
    await rejects(B.hold(s.prisma, s.u(4), 'ev1', { qty: 1 }, s.ctx()), 'TRAVEL_CLOSED');
  });
  test('refund sweep finishes a half-done cancellation', async () => {
    const s = await setup(); const h = await B.hold(s.prisma, s.u(), 'ev1', { qty: 1 }, s.ctx()); await B.pay(s.prisma, s.u(), h.id, { amount: 11250, idempotencyKey: s.key() }, s.ctx());
    s.T.events[0].status = 'CANCELLED';
    expect(await W.refundSweep(s.prisma, { walletOps: s.walletOps, notify: async () => {}, now: NOW })).toBe(1); expect(s.escrow()).toBe(0);
  });
  test('minimum not reached at the decision date cancels with full refunds; reached keeps it', async () => {
    const s = await setup({ event: { minParticipants: 3, decisionAt: at(20) } });
    const a = await B.hold(s.prisma, s.u(1), 'ev1', { qty: 2 }, s.ctx()); await B.pay(s.prisma, s.u(1), a.id, { amount: 22500, idempotencyKey: s.key() }, s.ctx());
    expect(await W.decisionSweep(s.prisma, { walletOps: s.walletOps, now: at(19) })).toBe(0);
    const b = await B.hold(s.prisma, s.u(2), 'ev1', { qty: 1 }, s.ctx()); await B.pay(s.prisma, s.u(2), b.id, { amount: 11250, idempotencyKey: s.key() }, s.ctx());
    expect(await W.decisionSweep(s.prisma, { walletOps: s.walletOps, now: at(21) })).toBe(0);   // 3 seats confirmed
    await W.cancel(s.prisma, s.u(2), b.id, { expectedRefund: 11250 - 11250, expectedForfeit: 11250 }, { walletOps: s.walletOps, now: at(5) }).catch(() => {});
    const s2 = await setup({ event: { minParticipants: 3, decisionAt: at(20) } });
    const c = await B.hold(s2.prisma, s2.u(1), 'ev1', { qty: 2 }, s2.ctx()); await B.pay(s2.prisma, s2.u(1), c.id, { amount: 22500, idempotencyKey: s2.key() }, s2.ctx());
    expect(await W.decisionSweep(s2.prisma, { walletOps: s2.walletOps, notify: async () => {}, now: at(21) })).toBe(1);
    expect(s2.T.events[0]).toMatchObject({ status: 'CANCELLED', cancelReason: 'MIN_NOT_MET' }); expect(s2.escrow()).toBe(0);
  });
  test('resale: after a late withdrawal, if the event is full of paid seats at the cutoff, refund minus 10% (once)', async () => {
    const s = await setup({ capacity: 2, users: 3 });
    const a = await B.hold(s.prisma, s.u(1), 'ev1', { qty: 1 }, s.ctx()); await B.pay(s.prisma, s.u(1), a.id, { amount: 45000, idempotencyKey: s.key() }, s.ctx());
    const b = await B.hold(s.prisma, s.u(2), 'ev1', { qty: 1 }, s.ctx()); await B.pay(s.prisma, s.u(2), b.id, { amount: 45000, idempotencyKey: s.key() }, s.ctx());
    const q = await W.quote(s.prisma, s.u(1), a.id, { now: at(36) });    // 4 days before
    await W.cancel(s.prisma, s.u(1), a.id, { expectedRefund: q.refund, expectedForfeit: q.forfeit }, { walletOps: s.walletOps, now: at(36) });
    expect(s.T.bookings[0]).toMatchObject({ forfeitedTotal: 45000, resaleEligible: true });
    // not yet at the cutoff, and not full of paid seats: nothing, and it is not marked as evaluated
    expect(await W.resaleSweep(s.prisma, { walletOps: s.walletOps, notify: async () => {}, now: at(37) })).toBe(0);
    expect(s.T.events[0].resaleEvaluatedAt).toBeFalsy();
    // the seat is resold: u3 books 3 days before (pay in full)
    const c = await B.hold(s.prisma, s.u(3), 'ev1', { qty: 1 }, s.ctx({ now: at(37) })); await B.pay(s.prisma, s.u(3), c.id, { amount: 45000, idempotencyKey: s.key() }, s.ctx({ now: at(37) }));
    expect(await W.resaleSweep(s.prisma, { walletOps: s.walletOps, notify: async () => {}, now: at(38) })).toBe(1);
    expect(s.T.bookings[0]).toMatchObject({ forfeitedTotal: 4500, refundedTotal: 40500, resaleEligible: false });
    expect(s.T.wallets[0].balance).toBe(200000 - 45000 + 40500);
    expect(await W.resaleSweep(s.prisma, { walletOps: s.walletOps, now: at(39) })).toBe(0);   // evaluated once
    expect((await J.reconcile(s.prisma, { raise: false })).problems).toEqual([]);
  });
  test('no resale refund when the event did not fill up again', async () => {
    const s = await setup({ capacity: 2, users: 2 });
    const a = await B.hold(s.prisma, s.u(1), 'ev1', { qty: 1 }, s.ctx()); await B.pay(s.prisma, s.u(1), a.id, { amount: 45000, idempotencyKey: s.key() }, s.ctx());
    const q = await W.quote(s.prisma, s.u(1), a.id, { now: at(36) }); await W.cancel(s.prisma, s.u(1), a.id, { expectedRefund: q.refund, expectedForfeit: q.forfeit }, { walletOps: s.walletOps, now: at(36) });
    expect(await W.resaleSweep(s.prisma, { walletOps: s.walletOps, now: at(38) })).toBe(0);
    expect(s.T.bookings[0]).toMatchObject({ forfeitedTotal: 45000, refundedTotal: 0 });
  });
});

describe('transfer', () => {
  test('moves the seat with what was paid; rules enforced', async () => {
    const s = await setup({ users: 3 });
    const h = await B.hold(s.prisma, s.u(1), 'ev1', { qty: 1 }, s.ctx()); await B.pay(s.prisma, s.u(1), h.id, { amount: 11250, idempotencyKey: s.key() }, s.ctx());
    await rejects(X.transfer(s.prisma, s.u(1), h.id, { email: 'nobody@x.com' }, { now: NOW }), 'TRAVEL_RECIPIENT_NOT_FOUND');
    await rejects(X.transfer(s.prisma, s.u(1), h.id, { email: 'u1@x.com' }, { now: NOW }), 'TRAVEL_BAD_RECIPIENT');
    s.T.terms = s.T.terms.filter((t) => t.userId !== 'u2'); await rejects(X.transfer(s.prisma, s.u(1), h.id, { email: 'u2@x.com' }, { now: NOW }), 'TRAVEL_RECIPIENT_TERMS');
    await terms.accept(s.prisma, 'u2', { version: terms.VERSION });
    await rejects(X.transfer(s.prisma, s.u(1), h.id, { email: 'u2@x.com' }, { now: at(39) }), 'TRAVEL_TRANSFER_CLOSED');
    const r = await X.transfer(s.prisma, s.u(1), h.id, { phone: '0802' }, { notify: async () => {}, now: NOW });
    expect(r.transferredTo.firstName).toBe('User2'); expect(s.T.bookings[0].userId).toBe('u2'); expect(s.T.bookings[0].paidTotal).toBe(11250);
    await rejects(B.pay(s.prisma, s.u(1), h.id, { amount: 5000, idempotencyKey: s.key() }, s.ctx()), 'TRAVEL_NOT_FOUND');
    await B.pay(s.prisma, s.u(2), h.id, { amount: 5000, idempotencyKey: s.key() }, s.ctx());
    expect(s.T.wallets[1].balance).toBe(195000);
  });
});

describe('automatic payment and reminders', () => {
  test('auto-pay takes the balance at 09:00 on the due day; short wallet tells the customer once', async () => {
    const s = await setup(); const h = await B.hold(s.prisma, s.u(), 'ev1', { qty: 1 }, s.ctx()); await B.pay(s.prisma, s.u(), h.id, { amount: 11250, idempotencyKey: s.key() }, s.ctx());
    await B.setAutoPay(s.prisma, s.u(), h.id, true);
    const due = new Date(s.T.bookings[0].balanceDueAt); const nine = plan.localAt(due, 9, 60);
    expect(await J.autoPaySweep(s.prisma, { walletOps: s.walletOps, notify: s.ctx().notify, settings, now: new Date(+nine - 60000) })).toBe(0);
    s.T.wallets[0].balance = 100;
    expect(await J.autoPaySweep(s.prisma, { walletOps: s.walletOps, notify: s.ctx().notify, settings, now: new Date(+nine + 60000) })).toBe(0);
    await J.autoPaySweep(s.prisma, { walletOps: s.walletOps, notify: s.ctx().notify, settings, now: new Date(+nine + 120000) });
    expect(s.sent.filter((m) => m.title === 'Automatic payment failed')).toHaveLength(1);
    s.T.wallets[0].balance = 100000;
    expect(await J.autoPaySweep(s.prisma, { walletOps: s.walletOps, notify: s.ctx().notify, settings, now: new Date(+nine + 180000) })).toBe(1);
    expect(s.T.bookings[0]).toMatchObject({ status: 'PAID', paidTotal: 45000 }); expect(s.T.payments.at(-1).kind).toBe('AUTO');
  });
  test('reminders go out once each and not for moments before the booking existed', async () => {
    const s = await setup(); const h = await B.hold(s.prisma, s.u(), 'ev1', { qty: 1 }, s.ctx()); await B.pay(s.prisma, s.u(), h.id, { amount: 11250, idempotencyKey: s.key() }, s.ctx());
    const due = new Date(s.T.bookings[0].balanceDueAt);
    const t = new Date(+due - 3 * DAY + 60000);
    expect(await J.reminderSweep(s.prisma, { notify: s.ctx().notify, settings, now: t })).toBe(1);
    expect(await J.reminderSweep(s.prisma, { notify: s.ctx().notify, settings, now: new Date(+t + 60000) })).toBe(0);
    const keys = s.T.reminders.map((r) => r.key); expect(keys).toEqual(['due3']);
    expect(s.sent.at(-1).message).toMatch(/due in 3 days/);
    // booked only 2 days before the due date: the 3-day reminder is skipped
    const s2 = await setup({ startInDays: 12 }); const h2 = await B.hold(s2.prisma, s2.u(), 'ev1', { qty: 1 }, s2.ctx()); await B.pay(s2.prisma, s2.u(), h2.id, { amount: 22500, idempotencyKey: s2.key() }, s2.ctx());
    const d2 = new Date(s2.T.bookings[0].balanceDueAt); const r = J.dueReminders({ ...s2.T.bookings[0], event: s2.T.events[0], createdAt: new Date(+d2 - 2 * DAY) }, { now: new Date(+d2 - 3 * DAY + 60000) });
    expect(r.map((x) => x.key)).not.toContain('due3');
  });
  test('ended events are completed and paid bookings marked completed', async () => {
    const s = await setup(); const h = await B.hold(s.prisma, s.u(), 'ev1', { qty: 1 }, s.ctx()); await B.pay(s.prisma, s.u(), h.id, { amount: 45000, idempotencyKey: s.key() }, s.ctx());
    expect(await J.completeSweep(s.prisma, { now: at(42) })).toBe(0);
    expect(await J.completeSweep(s.prisma, { now: at(43) })).toBe(1); expect(s.T.bookings[0].status).toBe('COMPLETED');
  });
});

describe('the last seats and the books', () => {
  test('40 people race for 7 seats: exactly 7 get them, nobody is oversold', async () => {
    const s = await setup({ capacity: 7, users: 40 });
    const rs = await Promise.allSettled(Array.from({ length: 40 }, (_, i) => B.hold(s.prisma, s.u(i + 1), 'ev1', { qty: 1 }, s.ctx())));
    expect(rs.filter((x) => x.status === 'fulfilled')).toHaveLength(7);
    expect(rs.filter((x) => x.status === 'rejected').every((x) => ['TRAVEL_SOLD_OUT', 'TRAVEL_NOT_ENOUGH_SEATS'].includes(x.reason.code))).toBe(true);
    expect(s.T.events[0].seatsTaken).toBe(7); expect(s.T.bookings.filter((b) => b.status === 'HELD')).toHaveLength(7);
  });
  test('groups racing for the last seats: seats taken never exceeds capacity', async () => {
    const s = await setup({ capacity: 10, users: 12 });
    await Promise.allSettled(Array.from({ length: 12 }, (_, i) => B.hold(s.prisma, s.u(i + 1), 'ev1', { qty: 1 + (i % 3) }, s.ctx())));
    const seats = s.T.bookings.filter((b) => b.status === 'HELD').reduce((a, b) => a + b.qty, 0);
    expect(seats).toBe(s.T.events[0].seatsTaken); expect(seats).toBeLessThanOrEqual(10);
  });
  test('sell out, pay, withdraw, lapse and cancel: the event account always equals paid minus refunded', async () => {
    const s = await setup({ capacity: 6, users: 6 });
    const ids = []; for (let i = 1; i <= 6; i++) { const h = await B.hold(s.prisma, s.u(i), 'ev1', { qty: 1 }, s.ctx()); ids.push(h.id); await B.pay(s.prisma, s.u(i), h.id, { amount: i % 2 ? 45000 : 11250, idempotencyKey: s.key() }, s.ctx()); }
    await rejects(B.hold(s.prisma, { id: 'u1', countryCode: 'NG' }, 'ev1', { qty: 1 }, s.ctx()), 'TRAVEL_SOLD_OUT');
    const q = await W.quote(s.prisma, s.u(1), ids[0], { now: at(10) }); await W.cancel(s.prisma, s.u(1), ids[0], { expectedRefund: q.refund, expectedForfeit: q.forfeit }, { walletOps: s.walletOps, now: at(10) });
    await W.lapseSweep(s.prisma, { walletOps: s.walletOps, now: at(39) });
    const rec = await J.reconcile(s.prisma, { raise: false });
    expect(rec.problems).toEqual([]);
    await W.cancelEvent(s.prisma, 'ev1', { walletOps: s.walletOps, now: at(39) });
    const rec2 = await J.reconcile(s.prisma, { raise: false }); expect(rec2.problems).toEqual([]);
    const kept = s.T.bookings.reduce((a, b) => a + b.forfeitedTotal, 0); expect(s.escrow()).toBe(kept);
  });
  test('reconcile raises a critical alert when the ledger and the bookings disagree', async () => {
    const s = await setup(); const h = await B.hold(s.prisma, s.u(), 'ev1', { qty: 1 }, s.ctx()); await B.pay(s.prisma, s.u(), h.id, { amount: 11250, idempotencyKey: s.key() }, s.ctx());
    s.T.ledger.push({ account: 'TRAVEL_ESCROW:ev1', direction: 'CREDIT', amount: 500, currency: 'NGN' });
    const raised = []; const rec = await J.reconcile(s.prisma, { opsAlert: { raiseAndDeliver: async (a) => raised.push(a) } });
    expect(rec.problems).toHaveLength(1); expect(rec.problems[0].difference).toBe(500); expect(raised[0].severity).toBe('CRITICAL');
  });
});

describe('staff refunds', () => {
  test('goodwill refund comes only from forfeited money; large ones need a Super Admin; reason required', async () => {
    const s = await setup(); const h = await B.hold(s.prisma, s.u(), 'ev1', { qty: 1 }, s.ctx()); await B.pay(s.prisma, s.u(), h.id, { amount: 45000, idempotencyKey: s.key() }, s.ctx());
    await rejects(W.staffRefund(s.prisma, { id: 's1', role: 'ADMIN' }, h.id, { amount: 1000, reason: 'nice try' }, { walletOps: s.walletOps, settings, now: NOW }), 'TRAVEL_BAD_STATE');
    const q = await W.quote(s.prisma, s.u(), h.id, { now: at(36) }); await W.cancel(s.prisma, s.u(), h.id, { expectedRefund: q.refund, expectedForfeit: q.forfeit }, { walletOps: s.walletOps, now: at(36) });
    const staff = { id: 's1', role: 'ADMIN' }; const lowLimit = { getEffectiveSettings: async () => ({ values: { ...VALUES, travel_staff_refund_limit: 20000 }, currency: 'NGN' }) }; const deps = { walletOps: s.walletOps, settings: lowLimit, notify: async () => {}, now: NOW };
    await rejects(W.staffRefund(s.prisma, staff, h.id, { amount: 1000, reason: '' }, deps), 'TRAVEL_REASON_REQUIRED');
    await rejects(W.staffRefund(s.prisma, staff, h.id, { amount: 99999, reason: 'too much' }, deps), 'TRAVEL_OVER_FORFEITED');
    await rejects(W.staffRefund(s.prisma, staff, h.id, { amount: 60000, reason: 'a big refund' }, deps), 'TRAVEL_OVER_FORFEITED');
    await rejects(W.staffRefund(s.prisma, staff, h.id, { amount: 45000, reason: 'customer was ill' }, deps), 'TRAVEL_NEEDS_SUPER_ADMIN');
    expect((await W.staffRefund(s.prisma, { id: 's2', role: 'SUPER_ADMIN' }, h.id, { amount: 45000, reason: 'customer was ill' }, deps)).refunded).toBe(45000);
    expect(s.T.bookings[0]).toMatchObject({ forfeitedTotal: 0, refundedTotal: 45000 }); expect(s.escrow()).toBe(0);
  });
});
