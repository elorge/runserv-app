jest.mock('../src/lib/prisma', () => ({}));
const { makeDb } = require('./helpers/travelFake');
const B = require('../src/services/travel/travelBooking.service');
const S = require('../src/services/travel/travelSocial.service');
const J = require('../src/services/travel/travelJobs.service');
const W = require('../src/services/travel/travelWithdraw.service');
const terms = require('../src/services/travel/travelTerms.service');

const DAY = 86400000;
const NOW = new Date('2027-03-01T09:00:00Z');
const at = (d) => new Date(+NOW + d * DAY);
const VALUES = { utc_offset_minutes: 60, travel_hold_minutes: 10, travel_max_seats_per_booking: 10, travel_min_part_payment: 2000, travel_pay_full_days: 7, travel_short_notice_days: 14, travel_short_notice_deposit_percent: 50, travel_short_notice_due_days: 3, travel_staff_refund_limit: 50000, travel_friend_credit_amount: 1000, travel_friend_credit_monthly_cap: 2, travel_photos_per_person: 2, travel_max_alerts: 2 };
const settings = { getEffectiveSettings: async () => ({ values: VALUES, currency: 'NGN' }) };

const setup = async ({ capacity = 10, users = 4, event = {} } = {}) => {
  const { prisma, T, walletOps } = makeDb();
  T.events.push({ id: 'ev1', slug: 'trip', title: 'Cape Coast', status: 'PUBLISHED', countryCode: 'NG', currency: 'NGN', city: 'Lagos', category: 'TOUR', startAt: at(40), endAt: at(42), capacity, seatsTaken: 0, minParticipants: 0, price: 10000, planEnabled: false, depositPercent: 25, finalDueDaysBefore: 7, graceHours: 24, tiers: [], transferCutoffHours: 48, resaleFeePercent: 10, forfeitRunservSharePercent: 40, isInternational: false, extras: [], publishedAt: NOW, ratingAvg: 0, ratingCount: 0, interestNotifiedAt: null, ...event });
  for (let i = 1; i <= users; i++) {
    T.users.push({ id: `u${i}`, firstName: `User${i}`, lastName: 'T', countryCode: 'NG', phoneVerifiedAt: NOW, email: `u${i}@x.com`, phone: `080${i}` });
    T.wallets.push({ id: `w${i}`, userId: `u${i}`, balance: 100000, currency: 'NGN' });
    await terms.accept(prisma, `u${i}`, { version: terms.VERSION });
  }
  const sent = []; const notify = async (m) => { sent.push(m); };
  const ctx = (x = {}) => ({ settings, walletOps, notify, now: NOW, ...x });
  const u = (i) => ({ id: `u${i}`, countryCode: 'NG' });
  let k = 0; const key = () => `key-${++k}-abcdefgh`;
  const book = async (i, extra = {}, now = NOW) => { const b = await B.hold(prisma, u(i), 'ev1', { qty: 1, ...extra }, ctx({ now })); return B.pay(prisma, u(i), b.id, { amount: 10000, idempotencyKey: key() }, ctx({ now })); };
  return { prisma, T, walletOps, sent, ctx, u, key, book };
};
const rejects = async (p, code) => { try { await p; } catch (e) { expect(e.code).toBe(code); return e; } throw new Error(`expected ${code}`); };
const cancelNow = async (prisma, user, id, c) => { const q = await W.quote(prisma, user, id, c); return W.cancel(prisma, user, id, { expectedRefund: q.refund, expectedForfeit: q.forfeit }, c); };
const finish = (T) => { T.events[0].status = 'COMPLETED'; T.bookings.filter((b) => b.status === 'PAID').forEach((b) => { b.status = 'COMPLETED'; }); };

describe('group invite', () => {
  test('friends book their own seats through the link; each pays only for themselves', async () => {
    const { prisma, T, u, ctx, book } = await setup();
    await book(1);
    const inv = await S.createInvite(prisma, u(1), 'ev1');
    expect(inv.path).toBe(`/e/trip?g=${inv.code}`);
    expect((await S.createInvite(prisma, u(1), 'ev1')).code).toBe(inv.code);   // one link per organiser per event
    await book(2, { inviteCode: inv.code }); await book(3, { inviteCode: inv.code });
    const st = await S.inviteStatus(prisma, u(1), 'ev1');
    expect(st.members.map((m) => [m.name, m.fullyPaid]).sort()).toEqual([['User2', true], ['User3', true]]);
    expect(T.bookings.filter((b) => b.source === 'GROUP_LINK')).toHaveLength(2);
    expect(T.wallets.find((w) => w.userId === 'u1').balance).toBe(90000);
    expect(T.wallets.find((w) => w.userId === 'u2').balance).toBe(90000);
    expect((await S.resolveInvite(prisma, inv.code, { userId: 'u4' }))).toMatchObject({ organiser: 'User1', spotsInGroup: 8 });
  });
  test('organiser needs their own booking; a wrong or foreign code never blocks a normal booking', async () => {
    const { prisma, T, u, book } = await setup();
    await rejects(S.createInvite(prisma, u(1), 'ev1'), 'TRAVEL_INVITE_NEEDS_BOOKING');
    const b = await book(2, { inviteCode: 'NOPE1234' });
    expect(T.bookings.find((x) => x.id === b.id).source).toBe('APP');
    await rejects(S.resolveInvite(prisma, 'NOPE1234'), 'TRAVEL_INVITE_BAD');
  });
  test('group size limit and organiser cannot use own link', async () => {
    const { prisma, T, u, ctx, book } = await setup();
    await book(1); const inv = await S.createInvite(prisma, u(1), 'ev1', { maxMembers: 2 });
    await book(2, { inviteCode: inv.code }); await book(3, { inviteCode: inv.code });
    const third = await book(4, { inviteCode: inv.code });
    expect(T.bookings.find((x) => x.id === third.id).source).toBe('APP');   // the group is full; a third friend still books normally
    const own = await B.hold(prisma, u(1), 'ev1', { inviteCode: inv.code }, ctx()).catch((e) => e);
    expect(own.code).toBe('TRAVEL_ALREADY_BOOKED');
  });
});

describe('bring-a-friend credit', () => {
  test('both people are paid once after the friend finishes their first trip', async () => {
    const { prisma, T, u, ctx, book, sent } = await setup();
    await book(1); const inv = await S.createInvite(prisma, u(1), 'ev1'); await book(2, { inviteCode: inv.code });
    expect(await S.creditSweep(prisma, 'ev1', ctx())).toBe(0);   // not finished yet
    finish(T);
    expect(await S.creditSweep(prisma, 'ev1', ctx())).toBe(1);
    expect(await S.creditSweep(prisma, 'ev1', ctx())).toBe(0);   // repeat pays nothing
    expect(T.wallets.find((w) => w.userId === 'u1').balance).toBe(91000);
    expect(T.wallets.find((w) => w.userId === 'u2').balance).toBe(91000);
    expect(T.ledger.filter((l) => l.account === 'PLATFORM:TRAVEL_MARKETING').reduce((a, l) => a + l.amount, 0)).toBe(2000);
    expect(sent.filter((m) => m.title === 'Travel credit added')).toHaveLength(2);
  });
  test('off by default, not for a friend who already travelled, capped per month', async () => {
    const { prisma, T, u, ctx, book } = await setup({ users: 5 });
    await book(1); const inv = await S.createInvite(prisma, u(1), 'ev1'); await book(2, { inviteCode: inv.code });
    finish(T);
    expect(await S.creditSweep(prisma, 'ev1', ctx({ settings: { getEffectiveSettings: async () => ({ values: { ...VALUES, travel_friend_credit_amount: 0 } }) } }))).toBe(0);
    T.events.push({ ...T.events[0], id: 'ev0', status: 'COMPLETED' }); T.bookings.push({ id: 'old', eventId: 'ev0', userId: 'u2', status: 'COMPLETED' });
    expect(await S.creditSweep(prisma, 'ev1', ctx())).toBe(0);   // u2 travelled before
    T.bookings.splice(T.bookings.findIndex((b) => b.id === 'old'), 1);
    T.bookings.push({ id: 'c1', eventId: 'ev0', userId: 'u1', status: 'COMPLETED', source: 'GROUP_LINK' });
    T.credits.push({ id: 'x1', bookingId: 'o1', organiserId: 'u1', createdAt: NOW }, { id: 'x2', bookingId: 'o2', organiserId: 'u1', createdAt: NOW });
    expect(await S.creditSweep(prisma, 'ev1', ctx())).toBe(0);   // cap of 2 reached
  });
  test('completion sweep pays the credit', async () => {
    const { prisma, T, u, ctx, book } = await setup();
    await book(1); const inv = await S.createInvite(prisma, u(1), 'ev1'); await book(2, { inviteCode: inv.code });
    T.events[0].startAt = at(-3); T.events[0].endAt = at(-2);
    await J.completeSweep(prisma, ctx());
    expect(T.credits).toHaveLength(1);
  });
});

describe('notify me', () => {
  test('matches by type and city, claims each event once, ignores old events', async () => {
    const { prisma, T, u, ctx, sent } = await setup();
    await S.addInterest(prisma, u(1), { category: 'TOUR' }, ctx()); await S.addInterest(prisma, u(2), { city: 'lagos' }, ctx()); await S.addInterest(prisma, u(3), { category: 'FESTIVAL' }, ctx());
    expect(await S.interestSweep(prisma, ctx())).toBe(2);
    expect(sent.map((m) => m.userId).sort()).toEqual(['u1', 'u2']);
    expect(await S.interestSweep(prisma, ctx())).toBe(0);
    T.events.push({ ...T.events[0], id: 'old', interestNotifiedAt: null, publishedAt: at(-10) });
    expect(await S.interestSweep(prisma, ctx())).toBe(0);
  });
  test('limit, duplicates, empty and remove', async () => {
    const { prisma, u, ctx } = await setup();
    await S.addInterest(prisma, u(1), { category: 'TOUR' }, ctx());
    expect((await S.addInterest(prisma, u(1), { category: 'TOUR' }, ctx())).alerts).toHaveLength(1);
    await S.addInterest(prisma, u(1), { city: 'Abuja' }, ctx());
    await rejects(S.addInterest(prisma, u(1), { city: 'Kano' }, ctx()), 'TRAVEL_ALERT_LIMIT');
    await rejects(S.addInterest(prisma, u(2), {}, ctx()), 'TRAVEL_ALERT_EMPTY');
    await rejects(S.addInterest(prisma, u(2), { category: 'XYZ' }, ctx()), 'TRAVEL_BAD_CATEGORY');
    const id = (await S.myInterests(prisma, u(1))).alerts[0].id;
    expect((await S.removeInterest(prisma, u(1), id)).alerts).toHaveLength(1);
  });
});

describe('waitlist', () => {
  test('only when full; first in line is told first; booking leaves the line', async () => {
    const { prisma, T, u, ctx, book, sent } = await setup({ capacity: 2 });
    await rejects(S.joinWaitlist(prisma, u(3), 'ev1'), 'TRAVEL_SEATS_AVAILABLE');
    await book(1); await book(2);
    await S.joinWaitlist(prisma, u(3), 'ev1'); await S.joinWaitlist(prisma, u(4), 'ev1'); T.waitlist.forEach((w, i) => { w.createdAt = new Date(+NOW + i * 1000); });
    expect(await S.waitlistSweep(prisma, ctx())).toBe(0);   // still full
    const b = T.bookings.find((x) => x.userId === 'u1');
    await cancelNow(prisma, u(1), b.id, ctx());
    expect(await S.waitlistSweep(prisma, ctx())).toBe(1);
    expect(sent.filter((m) => m.title === 'A seat opened up').map((m) => m.userId)).toEqual(['u3']);   // one seat, one person
    expect(await S.waitlistSweep(prisma, ctx())).toBe(0);   // the seat is already offered to u3
    expect((await S.waitlistState(prisma, u(3), 'ev1')).offered).toBe(true);
    expect(await S.waitlistSweep(prisma, ctx({ now: new Date(+NOW + 3 * 3600000) }))).toBe(1);   // u3 did not book in 2 hours: next in line is told
    expect(sent.at(-1).userId).toBe('u4');
    await book(3);
    expect((await S.waitlistState(prisma, u(3), 'ev1')).onWaitlist).toBe(false);
    expect((await S.leaveWaitlist(prisma, u(4), 'ev1')).onWaitlist).toBe(false);
  });
  test('a group on the list waits for enough seats', async () => {
    const { prisma, T, u, ctx, book, sent } = await setup({ capacity: 3 });
    await book(1); await book(2); await book(3);
    await S.joinWaitlist(prisma, u(4), 'ev1', { qty: 2 });
    await cancelNow(prisma, u(1), T.bookings.find((x) => x.userId === 'u1').id, ctx());
    expect(await S.waitlistSweep(prisma, ctx())).toBe(0);
    await cancelNow(prisma, u(2), T.bookings.find((x) => x.userId === 'u2').id, ctx());
    expect(await S.waitlistSweep(prisma, ctx())).toBe(1);
    expect(sent.at(-1).userId).toBe('u4');
  });
});

describe('where next', () => {
  test('staff add ideas, people vote once, can undo', async () => {
    const { prisma, u } = await setup();
    const a = await S.saveIdea(prisma, { title: 'Obudu Cattle Ranch', coverUrl: 'http://bad' }); const b = await S.saveIdea(prisma, { title: 'Zanzibar' });
    expect(a.coverUrl).toBeNull();
    await rejects(S.saveIdea(prisma, { title: 'x' }), 'TRAVEL_INVALID');
    await S.vote(prisma, u(1), a.id); await S.vote(prisma, u(1), a.id); await S.vote(prisma, u(2), a.id); await S.vote(prisma, u(3), b.id);
    let l = await S.ideas(prisma, u(1));
    expect(l.map((i) => [i.title, i.votes, i.voted])).toEqual([['Obudu Cattle Ranch', 2, true], ['Zanzibar', 1, false]]);
    l = await S.vote(prisma, u(1), a.id, false);
    expect(l[0].votes).toBe(1);
    await S.saveIdea(prisma, { active: false }, b.id);
    await rejects(S.vote(prisma, u(2), b.id), 'TRAVEL_NOT_FOUND');
  });
});

describe('photos and ratings', () => {
  const URL = 'https://res.cloudinary.com/x/image/upload/a.jpg';
  test('only attendees, only after the event starts, cloudinary links only, limited, moderated', async () => {
    const { prisma, T, u, ctx, book } = await setup();
    await book(1);
    await rejects(S.addPhoto(prisma, u(1), 'ev1', { url: URL }, ctx()), 'TRAVEL_PHOTO_TOO_EARLY');
    T.events[0].startAt = at(-1); T.events[0].status = 'COMPLETED'; finish(T);
    await rejects(S.addPhoto(prisma, u(2), 'ev1', { url: URL }, ctx()), 'TRAVEL_PHOTO_NOT_ATTENDEE');
    await rejects(S.addPhoto(prisma, u(1), 'ev1', { url: 'https://evil.com/a.jpg' }, ctx()), 'TRAVEL_PHOTO_URL');
    const p = await S.addPhoto(prisma, u(1), 'ev1', { url: URL, caption: 'Sunset' }, ctx()); await S.addPhoto(prisma, u(1), 'ev1', { url: URL }, ctx());
    await rejects(S.addPhoto(prisma, u(1), 'ev1', { url: URL }, ctx()), 'TRAVEL_PHOTO_LIMIT');
    expect((await S.gallery(prisma, u(2), 'ev1'))).toHaveLength(0);       // waiting for review: others cannot see
    expect((await S.gallery(prisma, u(1), 'ev1'))).toHaveLength(2);       // the owner can
    await S.moderate(prisma, p.id, 'APPROVED'); await rejects(S.moderate(prisma, p.id, 'REJECTED'), 'TRAVEL_PHOTO_REVIEWED');
    expect((await S.gallery(prisma, u(2), 'ev1')).map((x) => x.caption)).toEqual(['Sunset']);
    expect((await S.pendingPhotos(prisma))).toHaveLength(1);
  });
  test('rating once after completion; event average updates', async () => {
    const { prisma, T, u, book } = await setup();
    const b1 = await book(1); const b2 = await book(2);
    await rejects(S.rate(prisma, u(1), b1.id, { rating: 5 }), 'TRAVEL_RATE_TOO_EARLY');
    finish(T);
    await rejects(S.rate(prisma, u(1), b1.id, { rating: 9 }), 'TRAVEL_BAD_RATING');
    await S.rate(prisma, u(1), b1.id, { rating: 5, comment: 'Great' });
    await rejects(S.rate(prisma, u(1), b1.id, { rating: 1 }), 'TRAVEL_ALREADY_RATED');
    expect(await S.rate(prisma, u(2), b2.id, { rating: 4 })).toMatchObject({ ratingAvg: 4.5, ratingCount: 2 });
    expect(T.events[0].ratingAvg).toBe(4.5);
    await rejects(S.rate(prisma, u(3), b1.id, { rating: 5 }), 'TRAVEL_NOT_FOUND');
  });
});
