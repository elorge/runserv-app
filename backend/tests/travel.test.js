'use strict';
const ev = require('../src/services/travel/travelEvent.service');
const partners = require('../src/services/travel/travelPartner.service');
const terms = require('../src/services/travel/travelTerms.service');
const flags = require('../src/services/travel/travelFlags');
const page = require('../src/services/travel/travelPage.service');

const DAY = 86400000; const now = new Date('2027-03-01T09:00:00Z');
beforeAll(() => jest.useFakeTimers({ now, doNotFake: ['nextTick', 'setImmediate', 'setTimeout', 'setInterval', 'clearTimeout', 'clearInterval', 'queueMicrotask'] }));
afterAll(() => jest.useRealTimers());
const inDays = (n) => new Date(+now + n * DAY).toISOString();

// Tiny in-memory prisma for the models T1 touches.
const makeDb = () => {
  let n = 0; const T = { events: [], partners: [], pusers: [], users: [], terms: [] };
  const match = (r, w = {}) => Object.entries(w).every(([k, v]) => {
    if (k === 'OR') return v.some((x) => match(r, x));
    if (v && typeof v === 'object' && !(v instanceof Date)) {
      if ('in' in v) return v.in.includes(r[k]);
      if ('not' in v) return r[k] !== v.not;
      if ('gt' in v) return +new Date(r[k]) > +v.gt;
      if ('contains' in v) return String(r[k] || '').toLowerCase().includes(String(v.contains).toLowerCase());
    }
    return r[k] === v;
  });
  const model = (rows, { inc, dflt = { status: 'DRAFT' } } = {}) => ({
    create: async ({ data }) => { const r = { id: `id-${++n}-${'x'.repeat(8)}`, seatsTaken: 0, ...dflt, ...data }; rows.push(r); return r; },
    findUnique: async ({ where }) => rows.find((r) => Object.entries(where).every(([k, v]) => r[k] === v)) || null,
    findFirst: async ({ where }) => { const r = rows.find((x) => match(x, where)); if (r && inc) inc(r); return r || null; },
    findMany: async ({ where, take }) => rows.filter((r) => match(r, where)).slice(0, take || 999).map((r) => { const c = { ...r }; if (inc) inc(c); return c; }),
    update: async ({ where, data }) => { const r = rows.find((x) => x.id === where.id); Object.assign(r, data); return r; },
    upsert: async ({ where, update, create }) => { const k = Object.keys(where)[0]; const w = where[k]; const r = rows.find((x) => Object.entries(w).every(([a, b]) => x[a] === b) || x[k] === w); if (r) { Object.assign(r, update); return r; } rows.push({ id: `id-${++n}-xxxxxxxx`, ...create }); return rows[rows.length - 1]; },
    delete: async ({ where }) => { const i = rows.findIndex((r) => r.userId === where.userId); rows.splice(i, 1); },
  });
  const events = model(T.events, { dflt: { status: 'DRAFT', countryCode: 'NG', planEnabled: true, transferCutoffHours: 48, resaleFeePercent: 10 }, inc: (r) => { r.partner = T.partners.find((p) => p.id === r.partnerId) || null; } });
  const db = {
    T, travelEvent: events, travelPartner: model(T.partners, { dflt: { status: 'ACTIVE' } }), travelPartnerUser: model(T.pusers, { dflt: {} }), user: model(T.users, { dflt: {} }),
    tagTermsAcceptance: { findFirst: async ({ where }) => T.terms.find((t) => t.userId === where.userId && t.role === where.role && t.version === where.version) || null,
      upsert: async ({ create }) => { if (!T.terms.find((t) => t.userId === create.userId && t.role === create.role && t.version === create.version)) T.terms.push(create); } },
  };
  db.travelPartnerUser.findUnique = async ({ where }) => { const m = T.pusers.find((p) => p.userId === where.userId); return m ? { ...m, partner: T.partners.find((p) => p.id === m.partnerId) } : null; };
  db.travelPartner.findUnique = async ({ where }) => { const p = T.partners.find((x) => x.id === where.id); return p ? { ...p, users: [] } : null; };
  return db;
};
const base = (o = {}) => ({ title: 'Cape Coast weekend', category: 'WEEKEND_TRIP', startAt: inDays(40), capacity: 20, price: 100000, coverUrl: 'https://img/x.jpg', description: 'Two days at the castles and Kakum canopy walk.', ...o });
const rejects = async (p, code) => { try { await p; } catch (e) { expect(e.code).toBe(code); return; } throw new Error(`expected ${code}`); };

describe('travel events: create and validate', () => {
  test('basic event gets defaults, a slug, and needs no partner', async () => {
    const db = makeDb(); const e = await ev.create(db, base(), { now });
    expect(e.slug).toMatch(/^cape-coast-weekend-[0-9a-f]{6}$/);
    expect(e.partnerApproval).toBe('NOT_REQUIRED');
    expect(e.depositPercent).toBe(25); expect(e.finalDueDaysBefore).toBe(7); expect(e.tiers[0]).toEqual({ minDaysBefore: 14, type: 'DEPOSIT' });
  });
  test('international needs destination and partner, gets 30/30 defaults and 45/30 tiers', async () => {
    const db = makeDb();
    await rejects(ev.create(db, base({ isInternational: true })), 'TRAVEL_INTL_DESTINATION');
    await rejects(ev.create(db, base({ isInternational: true, destinationCountry: 'gh' })), 'TRAVEL_INTL_PARTNER');
    const p = await partners.create(db, { name: 'Movejeje', marginPercent: 15 });
    const e = await ev.create(db, base({ isInternational: true, destinationCountry: 'gh', partnerId: p.id }));
    expect(e.destinationCountry).toBe('GH'); expect(e.partnerApproval).toBe('PENDING');
    expect(e.depositPercent).toBe(30); expect(e.finalDueDaysBefore).toBe(30); expect(e.tiers.map((t) => t.minDaysBefore)).toEqual([45, 30, 0]);
  });
  test.each([
    [{ title: 'ab' }], [{ category: 'NOPE' }], [{ startAt: inDays(-1) }], [{ capacity: 0 }], [{ price: 0 }],
    [{ minParticipants: 5 }], [{ minParticipants: 25, decisionAt: inDays(30) }], [{ endAt: inDays(10) }], [{ decisionAt: inDays(50), minParticipants: 3 }],
  ])('rejects bad input %j', async (bad) => { await expect(ev.create(makeDb(), base(bad))).rejects.toMatchObject({ code: 'TRAVEL_INVALID' }); });
  test('bad withdrawal steps are rejected', async () => {
    await rejects(ev.create(makeDb(), base({ tiers: [{ minDaysBefore: 10, type: 'DEPOSIT' }] })), 'TRAVEL_BAD_TIERS');
    await rejects(ev.create(makeDb(), base({ tiers: [{ minDaysBefore: 0, type: 'WHAT' }] })), 'TRAVEL_BAD_TIERS');
  });
});

describe('lifecycle', () => {
  test('basic event publishes directly on submit', async () => {
    const db = makeDb(); const e = await ev.create(db, base());
    const p = await ev.submit(db, e.id, { now }); expect(p.status).toBe('PUBLISHED');
  });
  test('publish needs cover and description', async () => {
    const db = makeDb(); const e = await ev.create(db, base({ coverUrl: '' }));
    await rejects(ev.publish(db, e.id, { now }), 'TRAVEL_NOT_READY');
  });
  test('partner event: staff submits, cannot publish before approval, partner approves and it goes live', async () => {
    const db = makeDb(); const p = await partners.create(db, { name: 'Movejeje', marginPercent: 15 });
    const e = await ev.create(db, base({ isInternational: true, destinationCountry: 'GH', partnerId: p.id }));
    await ev.submit(db, e.id, { now }); expect(db.T.events[0].status).toBe('PENDING_APPROVAL');
    await rejects(ev.publish(db, e.id, { now }), 'TRAVEL_PARTNER_APPROVAL');
    const r = await ev.partnerDecide(db, e.id, p.id, 'u1', 'approve', { now });
    expect(r.status).toBe('PUBLISHED'); expect(r.partnerApproval).toBe('APPROVED'); expect(r.partnerApprovedById).toBe('u1');
  });
  test('another partner cannot decide, and rejection needs a reason and returns to draft', async () => {
    const db = makeDb(); const p = await partners.create(db, { name: 'Alpha', marginPercent: 15 }); const q = await partners.create(db, { name: 'Bravo', marginPercent: 15 });
    const e = await ev.create(db, base({ partnerId: p.id })); await ev.submit(db, e.id, { now });
    await rejects(ev.partnerDecide(db, e.id, q.id, 'u', 'approve'), 'TRAVEL_NOT_FOUND');
    await rejects(ev.partnerDecide(db, e.id, p.id, 'u', 'reject', { note: '' }), 'TRAVEL_NOTE_REQUIRED');
    const r = await ev.partnerDecide(db, e.id, p.id, 'u', 'reject', { note: 'Price is too low for the hotel' });
    expect(r.status).toBe('DRAFT'); expect(r.partnerApproval).toBe('REJECTED'); expect(r.partnerNote).toMatch(/hotel/);
  });
  test('changing an approved field unpublishes and asks the partner again', async () => {
    const db = makeDb(); const p = await partners.create(db, { name: 'Alpha', marginPercent: 15 });
    const e = await ev.create(db, base({ partnerId: p.id })); await ev.submit(db, e.id, { now }); await ev.partnerDecide(db, e.id, p.id, 'u', 'approve', { now });
    const u = await ev.update(db, e.id, { price: 120000 });
    expect(u.status).toBe('PENDING_APPROVAL'); expect(u.partnerApproval).toBe('PENDING'); expect(u.publishedAt).toBeNull();
    const v = await ev.update(db, e.id, { summary: 'Nice' });   // not an approved field
    expect(v.partnerApproval).toBe('PENDING');
  });
  test('editing a non-approved field keeps an approved event live', async () => {
    const db = makeDb(); const p = await partners.create(db, { name: 'Alpha', marginPercent: 15 });
    const e = await ev.create(db, base({ partnerId: p.id })); await ev.submit(db, e.id, { now }); await ev.partnerDecide(db, e.id, p.id, 'u', 'approve', { now });
    const u = await ev.update(db, e.id, { summary: 'New summary', featured: true });
    expect(u.status).toBe('PUBLISHED'); expect(u.partnerApproval).toBe('APPROVED');
  });
  test('suspended partner blocks publishing', async () => {
    const db = makeDb(); const p = await partners.create(db, { name: 'Alpha', marginPercent: 15 });
    await expect(ev.create(db, base({ partnerId: p.id }))).resolves.toBeTruthy();
    await partners.update(db, p.id, { status: 'SUSPENDED' });
    await rejects(ev.create(db, base({ partnerId: p.id })), 'TRAVEL_PARTNER_SUSPENDED');
  });
  test('with seats taken: key fields locked, capacity cannot drop, cannot unpublish or cancel', async () => {
    const db = makeDb(); const e = await ev.create(db, base()); await ev.publish(db, e.id, { now }); db.T.events[0].seatsTaken = 5;
    await rejects(ev.update(db, e.id, { price: 50000 }), 'TRAVEL_LOCKED_FIELDS');
    await rejects(ev.update(db, e.id, { capacity: 4 }), 'TRAVEL_CAPACITY_BELOW_TAKEN');
    expect((await ev.update(db, e.id, { capacity: 30 })).capacity).toBe(30);
    await rejects(ev.unpublish(db, e.id), 'TRAVEL_HAS_BOOKINGS');
    await rejects(ev.cancel(db, e.id), 'TRAVEL_CANCEL_NEEDS_REFUNDS');
    expect((await ev.close(db, e.id)).status).toBe('CLOSED');
  });
  test('unpublish, cancel, complete rules', async () => {
    const db = makeDb(); const e = await ev.create(db, base()); await ev.publish(db, e.id, { now });
    expect((await ev.unpublish(db, e.id)).status).toBe('DRAFT');
    await ev.publish(db, e.id, { now });
    await rejects(ev.complete(db, e.id, { now }), 'TRAVEL_NOT_ENDED');
    expect((await ev.complete(db, e.id, { now: new Date(+now + 60 * DAY) })).status).toBe('COMPLETED');
    await rejects(ev.update(db, e.id, { title: 'Changed' }), 'TRAVEL_FINISHED');
  });
});

describe('what customers see', () => {
  test('plan preview: deposit, balance, due date; too close means pay in full', () => {
    const e = { price: 100000, planEnabled: true, depositPercent: 25, finalDueDaysBefore: 7, graceHours: 24, startAt: inDays(40) };
    const p = ev.planPreview(e, now); expect(p).toMatchObject({ available: true, deposit: 25000, balance: 75000 }); expect(+new Date(p.balanceDueAt) - +new Date(inDays(33))).toBeLessThan(DAY); expect(+new Date(p.balanceDueAt)).toBeGreaterThan(+new Date(inDays(33)) - DAY);
    expect(ev.planPreview({ ...e, startAt: inDays(5) }, now)).toMatchObject({ available: false, reason: 'TOO_CLOSE' });
    expect(ev.planPreview({ ...e, planEnabled: false }, now).available).toBe(false);
  });
  test('withdrawal table reads in plain language with the right amounts', () => {
    const t = ev.withdrawalTable({ price: 100000, depositPercent: 25, isInternational: false, tiers: ev.defaultTiers(false) });
    expect(t).toHaveLength(3); expect(t[0].when).toBe('14 days or more before'); expect(t[0].amount).toBe(25000);
    expect(t[1].when).toBe('7 to 13 days before'); expect(t[1].amount).toBe(50000); expect(t[2].when).toBe('Less than 7 days before'); expect(t[2].type).toBe('ALL_PAID');
  });
  test('list shows only published, future, same-country events with seats left; detail hides internals', async () => {
    const db = makeDb();
    const a = await ev.create(db, base({ title: 'Lagos beach day', featured: true })); await ev.publish(db, a.id, { now });
    const b = await ev.create(db, base({ title: 'Draft one' }));
    const c = await ev.create(db, base({ title: 'Full trip', capacity: 2, internalNotes: 'secret' })); await ev.publish(db, c.id, { now }); db.T.events[2].seatsTaken = 2;
    const d = await ev.create(db, base({ title: 'Ghana trip', countryCode: 'GH' })); await ev.publish(db, d.id, { now });
    const l = await ev.list(db, { countryCode: 'NG', now });
    expect(l.map((x) => x.title).sort()).toEqual(['Full trip', 'Lagos beach day']);
    expect(l.find((x) => x.title === 'Full trip')).toMatchObject({ seatsLeft: 0, soldOut: true });
    expect((await ev.list(db, { countryCode: 'NG', q: 'beach', now })).length).toBe(1);
    const det = await ev.detail(db, a.slug, { now }); expect(det.withdrawal.length).toBe(3); expect(det.plan.available).toBe(true); expect(JSON.stringify(det)).not.toMatch(/internalNotes|partnerApprovedById|createdById/);
    await rejects(ev.detail(db, b.id, { now }), 'TRAVEL_NOT_FOUND');
  });
});

describe('partners', () => {
  test('add user by email, one partner per person, membership honours suspension', async () => {
    const db = makeDb(); db.T.users.push({ id: 'u1', email: 'a@x.com', phone: '0800' });
    const p = await partners.create(db, { name: 'Movejeje', marginPercent: 15 }); const q = await partners.create(db, { name: 'Other', marginPercent: 15 });
    await rejects(partners.addUser(db, p.id, { email: 'nobody@x.com' }), 'TRAVEL_USER_NOT_FOUND');
    await rejects(partners.addUser(db, p.id, {}), 'TRAVEL_INVALID');
    await partners.addUser(db, p.id, { email: 'A@x.com', role: 'APPROVER' });
    await rejects(partners.addUser(db, q.id, { phone: '0800' }), 'TRAVEL_USER_TAKEN');
    expect(await partners.membership(db, 'u1')).toMatchObject({ partnerName: 'Movejeje', role: 'APPROVER' });
    await partners.update(db, p.id, { status: 'SUSPENDED' }); expect(await partners.membership(db, 'u1')).toBeNull();
    expect(await partners.membership(db, 'nope')).toBeNull();
  });
  test('partner view leaves out internal fields', () => {
    const v = partners.partnerView({ id: 'e', title: 't', price: '5', internalNotes: 'x', createdById: 's', partnerApprovedById: 'u' });
    expect(Object.keys(v)).not.toEqual(expect.arrayContaining(['internalNotes', 'createdById']));
  });
});

describe('terms, flags, share page', () => {
  test('terms accept needs the current version', async () => {
    const db = makeDb();
    await rejects(terms.accept(db, 'u', { version: 'old' }), 'TRAVEL_TERMS_OUTDATED');
    await rejects(terms.requireAccepted(db, 'u'), 'TRAVEL_TERMS_REQUIRED');
    await terms.accept(db, 'u', { version: terms.VERSION }); await terms.requireAccepted(db, 'u');
    expect(terms.view('NG').sections.length).toBeGreaterThan(2); expect(terms.view('ZZ')).toBeNull();
  });
  test('flags need env AND country setting AND terms', async () => {
    const s = (v) => ({ getEffectiveSettings: async () => ({ values: v, currency: 'NGN' }) });
    delete process.env.TRAVEL_ENABLED; expect(await flags.isEnabled('NG', { settings: s({ travel_enabled: true }) })).toBe(false);
    process.env.TRAVEL_ENABLED = 'true';
    expect(await flags.isEnabled('NG', { settings: s({ travel_enabled: false }) })).toBe(false);
    expect(await flags.isEnabled('NG', { settings: s({ travel_enabled: true }) })).toBe(true);
    expect(await flags.isEnabled('ZZ', { settings: s({ travel_enabled: true }) })).toBe(false);
    expect(await flags.isEnabled('NG', { settings: { getEffectiveSettings: async () => { throw new Error('db'); } } })).toBe(false);
    delete process.env.TRAVEL_ENABLED;
  });
  test('share page escapes content and shows seats left', () => {
    const h = page.html({ slug: 's', title: '<script>x</script>', summary: 'a"b', coverUrl: 'https://i/x.jpg', city: 'Accra', startAt: inDays(30), price: 1000, currency: 'NGN', capacity: 10, seatsTaken: 4, status: 'PUBLISHED' });
    expect(h).not.toContain('<script>'); expect(h).toContain('&lt;script&gt;'); expect(h).toContain('og:image'); expect(h).toMatch(/Seats left<\/span><b>6/);
  });
});
