jest.mock('../src/lib/prisma', () => ({}));
const { makeDb } = require('./helpers/travelFake');
const B = require('../src/services/travel/travelBooking.service');
const W = require('../src/services/travel/travelWithdraw.service');
const J = require('../src/services/travel/travelJobs.service');
const X = require('../src/services/travel/travelTransfer.service');
const SP = require('../src/services/travel/travelSponsor.service');
const terms = require('../src/services/travel/travelTerms.service');

const DAY = 86400000;
const NOW = new Date('2027-03-01T09:00:00Z');
const at = (d) => new Date(+NOW + d * DAY);
const VALUES = { utc_offset_minutes: 60, travel_hold_minutes: 10, travel_max_seats_per_booking: 10, travel_min_part_payment: 2000, travel_pay_full_days: 7, travel_short_notice_days: 14, travel_short_notice_deposit_percent: 50, travel_short_notice_due_days: 3, travel_staff_refund_limit: 50000, travel_sponsor_max_seats: 20, travel_sponsor_release_hours: 72 };
const settings = { getEffectiveSettings: async () => ({ values: VALUES, currency: 'NGN' }) };

const setup = async ({ capacity = 30, wallet = 500000, event = {} } = {}) => {
  const { prisma, T, walletOps, companyOps } = makeDb();
  T.events.push({ id: 'ev1', slug: 'trip', title: 'Cape Coast', status: 'PUBLISHED', countryCode: 'NG', currency: 'NGN', startAt: at(30), endAt: at(32), capacity, seatsTaken: 0, minParticipants: 0, price: 20000, planEnabled: false, depositPercent: 25, finalDueDaysBefore: 7, graceHours: 24, tiers: [], transferCutoffHours: 48, resaleFeePercent: 10, forfeitRunservSharePercent: 40, isInternational: false, extras: [], ...event });
  T.companies.push({ id: 'co1', name: 'Acme Ltd', status: 'ACTIVE', currency: 'NGN', walletBalance: wallet, ownerUserId: 'owner' }, { id: 'co2', name: 'Other Ltd', status: 'ACTIVE', currency: 'NGN', walletBalance: wallet, ownerUserId: 'o2' });
  for (let i = 1; i <= 4; i++) {
    T.users.push({ id: `u${i}`, firstName: `User${i}`, lastName: 'T', countryCode: 'NG', phoneVerifiedAt: NOW });
    T.wallets.push({ id: `w${i}`, userId: `u${i}`, balance: 50000, currency: 'NGN' });
    await terms.accept(prisma, `u${i}`, { version: terms.VERSION });
  }
  T.employees.push({ id: 'e1', userId: 'u1', companyId: 'co1', isActive: true, inviteStatus: 'ACTIVE' }, { id: 'e2', userId: 'u2', companyId: 'co1', isActive: true, inviteStatus: 'ACTIVE' }, { id: 'e3', userId: 'u3', companyId: 'co2', isActive: true, inviteStatus: 'ACTIVE' });
  const sent = []; const notify = async (m) => { sent.push(m); };
  const ctx = (x = {}) => ({ settings, walletOps, companyOps, ops: companyOps, notify, now: NOW, ...x });
  const co = T.companies[0]; const admin = { id: 'u1' };
  let k = 0; const key = () => `buy-${++k}-abcdefgh`;
  const cancelNow = async (user, id, c) => { const q = await W.quote(prisma, user, id, c); return W.cancel(prisma, user, id, { expectedRefund: q.refund, expectedForfeit: q.forfeit }, c); };
  return { prisma, T, ctx, co, admin, key, sent, cancelNow, escrow: () => T.ledger.filter((l) => l.account === 'TRAVEL_ESCROW:ev1').reduce((a, l) => a + (l.direction === 'CREDIT' ? l.amount : -l.amount), 0) };
};
const rejects = async (p, code) => { try { await p; } catch (e) { expect(e.code).toBe(code); return e; } throw new Error(`expected ${code}`); };

describe('buying seats', () => {
  test('wallet pays into the event escrow, seats are taken, one code per seat', async () => {
    const { prisma, T, ctx, co, admin, key, escrow } = await setup();
    const p = await SP.buy(prisma, admin, co, 'ev1', { qty: 5, idempotencyKey: key(), labels: ['Ada'] }, ctx());
    expect(p).toMatchObject({ qty: 5, total: 100000, open: 5, claimed: 0 });
    expect(p.codes).toHaveLength(5); expect(p.codes[0].label).toBe('Ada');
    expect(T.companies[0].walletBalance).toBe(400000);
    expect(T.events[0].seatsTaken).toBe(5);
    expect(escrow()).toBe(100000);
  });
  test('same key charges once; funds, seats, currency and size are checked', async () => {
    const { prisma, T, ctx, co, admin, key } = await setup({ capacity: 6, wallet: 50000 });
    const k = key();
    await SP.buy(prisma, admin, co, 'ev1', { qty: 2, idempotencyKey: k }, ctx());
    expect((await SP.buy(prisma, admin, co, 'ev1', { qty: 2, idempotencyKey: k }, ctx())).repeated).toBe(true);
    expect(T.companies[0].walletBalance).toBe(10000); expect(T.sponsorships).toHaveLength(1);
    await rejects(SP.buy(prisma, admin, co, 'ev1', { qty: 1, idempotencyKey: key() }, ctx()), 'TRAVEL_COMPANY_FUNDS');
    expect(T.events[0].seatsTaken).toBe(2);   // the failed purchase gave its seat back
    await rejects(SP.buy(prisma, admin, co, 'ev1', { qty: 5, idempotencyKey: key() }, ctx()), 'TRAVEL_NOT_ENOUGH_SEATS');
    await rejects(SP.buy(prisma, admin, co, 'ev1', { qty: 0, idempotencyKey: key() }, ctx()), 'TRAVEL_BAD_QTY');
    await rejects(SP.buy(prisma, admin, co, 'ev1', { qty: 1 }, ctx()), 'TRAVEL_NEED_KEY');
    await rejects(SP.buy(prisma, admin, { ...co, currency: 'GHS' }, 'ev1', { qty: 1, idempotencyKey: key() }, ctx()), 'TRAVEL_CURRENCY');
  });
});

describe('claiming', () => {
  test('a member claims a code and gets a fully paid booking; others cannot', async () => {
    const { prisma, T, ctx, co, admin, key } = await setup();
    const p = await SP.buy(prisma, admin, co, 'ev1', { qty: 2, idempotencyKey: key() }, ctx());
    const code = p.codes[0].code;
    expect((await SP.preview(prisma, { id: 'u2' }, code)).canClaim).toBe(true);
    expect((await SP.preview(prisma, { id: 'u3' }, code)).canClaim).toBe(false);
    await rejects(SP.claim(prisma, { id: 'u3' }, code), 'TRAVEL_CODE_NOT_MEMBER');
    await rejects(SP.claim(prisma, { id: 'u2' }, 'TS-NOPE'), 'TRAVEL_CODE_BAD');
    const b = await SP.claim(prisma, { id: 'u2' }, code, { now: NOW });
    expect(b).toMatchObject({ status: 'PAID', paidTotal: 20000, outstanding: 0, sponsored: true, canTransfer: false });
    expect(T.events[0].seatsTaken).toBe(2);   // seats were already taken at purchase
    expect(T.wallets.find((w) => w.userId === 'u2').balance).toBe(50000);   // the person paid nothing
    expect((await SP.claim(prisma, { id: 'u2' }, code)).repeated).toBe(true);
    await rejects(SP.claim(prisma, { id: 'u1' }, code), 'TRAVEL_CODE_USED');
    await rejects(SP.claim(prisma, { id: 'u2' }, p.codes[1].code), 'TRAVEL_ALREADY_BOOKED');
    expect((await SP.detail(prisma, co, p.id))).toMatchObject({ claimed: 1, open: 1 });
    expect((await SP.detail(prisma, co, p.id)).codes[0].claimedByName).toBe('User2 T');
  });
  test('two people racing for one code: exactly one wins', async () => {
    const { prisma, T, ctx, co, admin, key } = await setup();
    const p = await SP.buy(prisma, admin, co, 'ev1', { qty: 1, idempotencyKey: key() }, ctx());
    const r = await Promise.allSettled([SP.claim(prisma, { id: 'u1' }, p.codes[0].code), SP.claim(prisma, { id: 'u2' }, p.codes[0].code)]);
    expect(r.filter((x) => x.status === 'fulfilled')).toHaveLength(1);
    expect(T.bookings.filter((b) => b.source === 'SPONSORED')).toHaveLength(1);
  });
  test('terms and event state are required', async () => {
    const { prisma, T, ctx, co, admin, key } = await setup();
    const p = await SP.buy(prisma, admin, co, 'ev1', { qty: 1, idempotencyKey: key() }, ctx());
    T.terms.length = 0;
    await rejects(SP.claim(prisma, { id: 'u2' }, p.codes[0].code), 'TRAVEL_TERMS_REQUIRED');
    await terms.accept(prisma, 'u2', { version: terms.VERSION });
    T.events[0].startAt = at(-1);
    await rejects(SP.claim(prisma, { id: 'u2' }, p.codes[0].code, { now: NOW }), 'TRAVEL_BAD_STATUS');
  });
});

describe('handing seats back', () => {
  test('company returns unused seats for a refund to its wallet; claimed ones stay', async () => {
    const { prisma, T, ctx, co, admin, key, escrow } = await setup();
    const p = await SP.buy(prisma, admin, co, 'ev1', { qty: 3, idempotencyKey: key() }, ctx());
    await SP.claim(prisma, { id: 'u2' }, p.codes[0].code);
    const r = await SP.returnCodes(prisma, admin, co, p.id, {}, ctx());
    expect(r).toEqual({ returned: 2, refunded: 40000 });
    expect(T.companies[0].walletBalance).toBe(500000 - 60000 + 40000);
    expect(T.events[0].seatsTaken).toBe(1);
    expect(escrow()).toBe(20000);
    expect(await SP.returnCodes(prisma, admin, co, p.id, {}, ctx())).toEqual({ returned: 0, refunded: 0 });   // repeat refunds nothing
    await rejects(SP.returnCodes(prisma, admin, { id: 'co2' }, p.id, {}, ctx()), 'TRAVEL_NOT_FOUND');   // another company's purchase
  });
  test('too close to the event: no refund', async () => {
    const { prisma, ctx, co, admin, key } = await setup({ event: { startAt: at(2) } });
    const p = await SP.buy(prisma, admin, co, 'ev1', { qty: 1, idempotencyKey: key() }, ctx());
    await rejects(SP.returnCodes(prisma, admin, co, p.id, {}, ctx()), 'TRAVEL_SPONSOR_LOCKED');
  });
  test('a person hands their seat back: no money moves, code is reusable; late is refused; transfer is refused', async () => {
    const { prisma, T, ctx, co, admin, key, cancelNow } = await setup();
    const p = await SP.buy(prisma, admin, co, 'ev1', { qty: 1, idempotencyKey: key() }, ctx());
    const b = await SP.claim(prisma, { id: 'u2' }, p.codes[0].code);
    await rejects(X.transfer(prisma, { id: 'u2' }, b.id, { email: 'x@y.com' }, ctx()), 'TRAVEL_SPONSOR_NO_TRANSFER');
    const q = await W.quote(prisma, { id: 'u2' }, b.id, ctx());
    expect(q).toMatchObject({ refund: 0, forfeit: 0, sponsored: true });
    await cancelNow({ id: 'u2' }, b.id, ctx());
    expect(T.sponsorCodes[0].status).toBe('AVAILABLE');
    expect(T.companies[0].walletBalance).toBe(480000);
    const b2 = await SP.claim(prisma, { id: 'u1' }, p.codes[0].code);   // someone else can now use it
    expect(b2.status).toBe('PAID');
    T.events[0].startAt = at(1);
    await rejects(W.quote(prisma, { id: 'u1' }, b2.id, ctx()), 'TRAVEL_SPONSOR_LOCKED');
  });
});

describe('event cancelled', () => {
  test('claimed seats and unclaimed codes all go back to the COMPANY wallet; staff wallets untouched; escrow ends at zero', async () => {
    const { prisma, T, ctx, co, admin, key, escrow, sent } = await setup();
    const p = await SP.buy(prisma, admin, co, 'ev1', { qty: 3, idempotencyKey: key() }, ctx());
    await SP.claim(prisma, { id: 'u2' }, p.codes[0].code);
    const r = await W.cancelEvent(prisma, 'ev1', ctx());
    expect(r).toMatchObject({ refunded: 1, codesReturned: 2 });
    expect(T.companies[0].walletBalance).toBe(500000);
    expect(T.wallets.find((w) => w.userId === 'u2').balance).toBe(50000);
    expect(escrow()).toBe(0);
    expect(T.events[0].seatsTaken).toBe(0);
    await W.cancelEvent(prisma, 'ev1', ctx());   // repeat is harmless
    expect(T.companies[0].walletBalance).toBe(500000);
    expect(sent.some((m) => m.userId === 'owner')).toBe(true);
  });
});

describe('money check', () => {
  test('escrow equals paid minus refunded plus unclaimed codes', async () => {
    const { prisma, T, ctx, co, admin, key } = await setup();
    const p = await SP.buy(prisma, admin, co, 'ev1', { qty: 3, idempotencyKey: key() }, ctx());
    await SP.claim(prisma, { id: 'u2' }, p.codes[0].code);
    // a normal customer pays too
    const h = await B.hold(prisma, { id: 'u4', countryCode: 'NG', firstName: 'User4', lastName: 'T' }, 'ev1', { qty: 1 }, ctx());
    await B.pay(prisma, { id: 'u4' }, h.id, { amount: 20000, idempotencyKey: key() }, ctx());
    const r = await J.reconcile(prisma, { raise: false });
    expect(r.problems).toEqual([]);
    T.ledger.push({ account: 'TRAVEL_ESCROW:ev1', direction: 'CREDIT', amount: 5, currency: 'NGN' });
    expect((await J.reconcile(prisma, { raise: false })).problems).toHaveLength(1);
  });
});

describe('team outing quotes', () => {
  test('company asks, staff reply, company is told', async () => {
    const { prisma, ctx, co, admin, sent } = await setup();
    await rejects(SP.requestQuote(prisma, admin, co, { title: 'x', people: 20 }), 'TRAVEL_INVALID');
    await rejects(SP.requestQuote(prisma, admin, co, { title: 'Team day out', people: 1 }), 'TRAVEL_INVALID');
    const q = await SP.requestQuote(prisma, admin, co, { title: 'Team day out', people: 40, preferredDate: '2027-05-01', notes: 'Lagos to Ibadan' });
    expect((await SP.myQuotes(prisma, co))).toHaveLength(1);
    expect((await SP.adminQuotes(prisma, { status: 'OPEN' }))[0].company.name).toBe('Acme Ltd');
    await rejects(SP.respondQuote(prisma, { id: 's1' }, q.id, { response: 'ok' }), 'TRAVEL_INVALID');
    const r = await SP.respondQuote(prisma, { id: 's1' }, q.id, { response: 'We can do it for 900,000 all in.', quoteAmount: 900000 }, ctx());
    expect(r).toMatchObject({ status: 'QUOTED', quoteAmount: 900000 });
    expect(sent.at(-1).userId).toBe('owner');
    await SP.respondQuote(prisma, { id: 's1' }, q.id, { close: true });
    await rejects(SP.respondQuote(prisma, { id: 's1' }, q.id, { response: 'again please' }), 'TRAVEL_QUOTE_CLOSED');
  });
  test('receipt shows no other company data and escapes text', async () => {
    const { prisma, ctx, co, admin, key } = await setup({ event: { title: '<b>Trip</b>' } });
    const p = await SP.buy(prisma, admin, co, 'ev1', { qty: 1, idempotencyKey: key() }, ctx());
    const html = SP.receiptHtml(co, p);
    expect(html).toContain('&lt;b&gt;Trip');
    expect(html).toContain('not a tax invoice');
  });
});

describe('minimum people', () => {
  test('paid company seats count towards the minimum', async () => {
    const { prisma, T, ctx, co, admin, key } = await setup({ event: { minParticipants: 3, decisionAt: at(-1) } });
    await SP.buy(prisma, admin, co, 'ev1', { qty: 3, idempotencyKey: key() }, ctx());
    expect(await W.decisionSweep(prisma, ctx())).toBe(0);
    expect(T.events[0].status).toBe('PUBLISHED');
  });
});
