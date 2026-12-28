jest.mock('../src/lib/prisma', () => ({}));
process.env.TRAVEL_DATA_KEY = Buffer.alloc(32, 7).toString('base64');
const { makeDb } = require('./helpers/travelFake');
const B = require('../src/services/travel/travelBooking.service');
const TT = require('../src/services/travel/travelTraveller.service');
const EV = require('../src/services/travel/travelEvent.service');

const DAY = 86400000;
const NOW = new Date('2027-03-01T09:00:00Z');
const at = (d) => new Date(+NOW + d * DAY);
const settings = { getEffectiveSettings: async () => ({ values: { travel_traveller_data_keep_days: 30 }, currency: 'NGN' }) };
const URL = 'cldp:image:jpg:runserv/travel/docs/abc123';
const GOOD = { fullName: 'Ada Obi', passportNumber: 'a1234567', nationality: 'ng', dateOfBirth: '1990-05-01', expiryDate: '2032-01-01' };

const setup = async (over = {}) => {
  const d = makeDb(); const { T, prisma } = d;
  T.events.push({ id: 'ev1', title: 'Accra', status: 'PUBLISHED', isInternational: true, destinationCountry: 'GH', travelDocsRequired: ['Visa', 'Yellow fever card'], startAt: at(60), endAt: at(65), ...over });
  T.users.push({ id: 'u1', firstName: 'Ada', lastName: 'Obi', phone: '0801' });
  T.bookings.push({ id: 'b1', ref: 'TR-1', eventId: 'ev1', userId: 'u1', status: 'RESERVED', qty: 2, attendees: [{ name: 'Ada' }, { name: 'Bayo' }] });
  const sent = []; return { ...d, sent, notify: async (m) => { sent.push(m); }, u: { id: 'u1', countryCode: 'NG' } };
};
const rejects = async (p, code) => { try { await p; } catch (e) { expect(e.code).toBe(code); return; } throw new Error(`expected ${code}`); };

test('details are stored encrypted, validated, and customers only see the last 3 characters', async () => {
  const s = await setup();
  await rejects(TT.submitDetails(s.prisma, s.u, 'b1', 1, { ...GOOD, expiryDate: '2027-06-01' }, { now: NOW, settings }), 'TRAVEL_PASSPORT_EXPIRES');
  await rejects(TT.submitDetails(s.prisma, s.u, 'b1', 3, GOOD, { now: NOW, settings }), 'TRAVEL_INVALID');
  await rejects(TT.submitDetails(s.prisma, s.u, 'b1', 1, { ...GOOD, passportNumber: '12' }, { now: NOW, settings }), 'TRAVEL_INVALID');
  const r = await TT.submitDetails(s.prisma, s.u, 'b1', 1, GOOD, { now: NOW, settings });
  expect(r.last3).toBe('567'); expect(+r.deleteAfter).toBe(+at(65) + 30 * DAY);
  expect(JSON.stringify(s.T.travellers[0])).not.toMatch(/A1234567|Ada Obi|1990/);
  const m = await TT.mine(s.prisma, s.u, 'b1');
  expect(m.travellers[0]).toMatchObject({ detailsSaved: true, last3: '567' }); expect(m.travellers[1].detailsSaved).toBe(false);
  expect(JSON.stringify(m)).not.toMatch(/A1234567/);
  await TT.submitDetails(s.prisma, s.u, 'b1', 1, { ...GOOD, passportNumber: 'B7654321' }, { now: NOW, settings });   // editing replaces, no duplicate
  expect(s.T.travellers).toHaveLength(1);
});

test('without the key nothing is stored; unpaid and local events are refused', async () => {
  const s = await setup();
  const k = process.env.TRAVEL_DATA_KEY; delete process.env.TRAVEL_DATA_KEY;
  await rejects(TT.submitDetails(s.prisma, s.u, 'b1', 1, GOOD, { now: NOW, settings }), 'TRAVEL_DATA_KEY_MISSING'); process.env.TRAVEL_DATA_KEY = k;
  expect(s.T.travellers).toHaveLength(0);
  s.T.bookings[0].status = 'HELD';
  await rejects(TT.submitDetails(s.prisma, s.u, 'b1', 1, GOOD, { now: NOW, settings }), 'TRAVEL_BAD_STATE');
  s.T.bookings[0].status = 'RESERVED'; s.T.events[0].isInternational = false;
  await rejects(TT.submitDetails(s.prisma, s.u, 'b1', 1, GOOD, { now: NOW, settings }), 'TRAVEL_NOT_INTERNATIONAL');
});

test('document checklist: upload, review, reject notifies; only listed documents and Cloudinary links', async () => {
  const s = await setup();
  await rejects(TT.submitDoc(s.prisma, s.u, 'b1', 1, 'visa', { fileUrl: URL }, { now: NOW }), 'TRAVEL_NEED_DETAILS');
  await TT.submitDetails(s.prisma, s.u, 'b1', 1, GOOD, { now: NOW, settings });
  await rejects(TT.submitDoc(s.prisma, s.u, 'b1', 1, 'insurance', { fileUrl: URL }, { now: NOW }), 'TRAVEL_INVALID');
  await rejects(TT.submitDoc(s.prisma, s.u, 'b1', 1, 'visa', { fileUrl: 'https://res.cloudinary.com/x/image/upload/visa.jpg' }, { now: NOW }), 'TRAVEL_DOC_URL');
  await TT.submitDoc(s.prisma, s.u, 'b1', 1, 'visa', { fileUrl: URL }, { now: NOW });
  const t = s.T.travellers[0];
  await rejects(TT.reviewDoc(s.prisma, t.id, 'visa', { status: 'REJECTED' }), 'TRAVEL_INVALID');
  await TT.reviewDoc(s.prisma, t.id, 'visa', { status: 'REJECTED', note: 'Photo is blurry' }, { notify: s.notify });
  expect(s.sent[0].message).toBe('Photo is blurry');
  expect((await TT.mine(s.prisma, s.u, 'b1')).travellers[0].docs[0]).toMatchObject({ key: 'visa', status: 'REJECTED', note: 'Photo is blurry' });
  await TT.reviewDoc(s.prisma, t.id, 'visa', { status: 'APPROVED' });
  const p = await TT.progress(s.prisma, 'ev1');
  expect(p).toMatchObject({ seatsTotal: 2, seatsWithDetails: 1, complete: 0 });
});

test('reading passports needs a reason, is logged, and shows decrypted values', async () => {
  const s = await setup();
  await TT.submitDetails(s.prisma, s.u, 'b1', 2, GOOD, { now: NOW, settings });
  await rejects(TT.list(s.prisma, 'ev1', { actorType: 'STAFF', actorId: 'a1', reason: '' }), 'TRAVEL_REASON_REQUIRED');
  expect(s.T.dataAccess).toHaveLength(0);
  const r = await TT.list(s.prisma, 'ev1', { actorType: 'PARTNER', actorId: 'p1', reason: 'Booking flights' });
  expect(r.travellers[0]).toMatchObject({ fullName: 'Ada Obi', passportNumber: 'A1234567', nationality: 'NG', seatNo: 2, ref: 'TR-1' });
  expect(s.T.dataAccess[0]).toMatchObject({ eventId: 'ev1', actorType: 'PARTNER', reason: 'Booking flights', count: 1 });
});

test('document links need a reason and are logged; the reveal list carries no file reference', async () => {
  const s = await setup();
  await TT.submitDetails(s.prisma, s.u, 'b1', 1, GOOD, { now: NOW, settings }); await TT.submitDoc(s.prisma, s.u, 'b1', 1, 'visa', { fileUrl: URL }, { now: NOW });
  await rejects(TT.submitDoc(s.prisma, s.u, 'b1', 1, 'visa', { fileUrl: 'cldp:image:jpg:runserv/kyc/ids/zzz' }, { now: NOW }), 'TRAVEL_DOC_URL');
  const r = await TT.list(s.prisma, 'ev1', { actorType: 'STAFF', actorId: 'a', reason: 'visa check' });
  expect(JSON.stringify(r)).not.toMatch(/cldp:/); expect(r.travellers[0].docs[0].hasFile).toBe(true);
  const id = s.T.travellers[0].id;
  await rejects(TT.docLink(s.prisma, id, 'visa', { actorType: 'STAFF', actorId: 'a', reason: '' }), 'TRAVEL_REASON_REQUIRED');
  expect(await TT.docLink(s.prisma, id, 'visa', { actorType: 'STAFF', actorId: 'a', reason: 'visa check' }, { signer: (ref) => ({ url: `signed:${ref}` }) })).toEqual({ url: `signed:${URL}` });
  expect(s.T.dataAccess.at(-1).reason).toMatch(/document visa/);
});

test('purge: after the keep period and when the booking is cancelled; details and links are wiped', async () => {
  const s = await setup();
  await TT.submitDetails(s.prisma, s.u, 'b1', 1, GOOD, { now: NOW, settings });
  await TT.submitDoc(s.prisma, s.u, 'b1', 1, 'visa', { fileUrl: URL }, { now: NOW });
  const gone = []; const deleteFile = (r) => { gone.push(r); };
  expect(await TT.purgeSweep(s.prisma, { now: at(66), deleteFile })).toBe(0);
  expect(await TT.purgeSweep(s.prisma, { now: at(96), deleteFile })).toBe(1);
  expect(gone).toEqual([URL]);
  expect(s.T.travellers[0]).toMatchObject({ payload: null, docs: null, last3: null }); expect(s.T.travellers[0].deletedAt).toEqual(at(96));
  const s2 = await setup();
  await TT.submitDetails(s2.prisma, s2.u, 'b1', 1, GOOD, { now: NOW, settings });
  s2.T.bookings[0].status = 'CANCELLED_BY_USER';
  expect(await TT.purgeSweep(s2.prisma, { now: at(1), deleteFile: () => {} })).toBe(1);
  expect((await TT.list(s2.prisma, 'ev1', { actorType: 'STAFF', actorId: 'a', reason: 'checking' })).travellers).toHaveLength(0);
});

test('intl withdrawal tiers follow the settings', () => {
  expect(EV.defaultTiers(true, { intlTier1Days: 60, intlTier2Days: 40, intlTier2Percent: 70 })).toEqual([{ minDaysBefore: 60, type: 'DEPOSIT' }, { minDaysBefore: 40, type: 'PRICE_PERCENT', value: 70 }, { minDaysBefore: 0, type: 'ALL_PAID' }]);
  expect(EV.defaultTiers(true)[0].minDaysBefore).toBe(45);
});

test('vacation requests: validated, limited to 3 open, reply notifies and closes', async () => {
  const s = await setup();
  await rejects(TT.requestVacation(s.prisma, s.u, { destination: '' }, { now: NOW }), 'TRAVEL_INVALID');
  await rejects(TT.requestVacation(s.prisma, s.u, { destination: 'Dubai', fromDate: at(20), toDate: at(10) }, { now: NOW }), 'TRAVEL_INVALID');
  for (let i = 0; i < 3; i++) await TT.requestVacation(s.prisma, s.u, { destination: `Dubai ${i}`, travellers: 2, budget: '1500000' }, { now: NOW });
  await rejects(TT.requestVacation(s.prisma, s.u, { destination: 'Paris' }, { now: NOW }), 'TRAVEL_TOO_MANY');
  const id = s.T.vacations[0].id;
  await rejects(TT.replyVacation(s.prisma, id, { reply: 'ok' }), 'TRAVEL_INVALID');
  await TT.replyVacation(s.prisma, id, { reply: 'Five nights, flights and hotel included.', amount: 1450000 }, { notify: s.notify, now: NOW });
  expect(s.T.vacations[0]).toMatchObject({ status: 'QUOTED', replyAmount: 1450000 }); expect(s.sent).toHaveLength(1);
  await TT.replyVacation(s.prisma, id, { close: true });
  expect(s.T.vacations[0].status).toBe('CLOSED');
  expect(await TT.myVacations(s.prisma, s.u)).toHaveLength(3);
});

test('event supplier costs: validated, and a partner needs a commission percent', async () => {
  const EVS = require('../src/services/travel/travelEvent.service');
  const base = { title: 'Accra trip', category: 'TOUR', startAt: at(30), capacity: 10, price: 1000, currency: 'NGN' };
  const n = EVS.normalise({ ...base, supplierCosts: [{ label: 'Flights', amount: '25000.456' }] }, { now: NOW });
  expect(n.supplierCosts).toEqual([{ label: 'Flights', amount: 25000.46 }]);
  expect(() => EVS.normalise({ ...base, supplierCosts: [{ label: '', amount: 5 }] }, { now: NOW })).toThrow(/label and an amount/);
  const P = require('../src/services/travel/travelPartner.service');
  await rejects((async () => P.create({ travelPartner: { create: async () => ({}) } }, { name: 'Movejeje' }))(), 'TRAVEL_MARGIN_REQUIRED');
  await rejects((async () => P.update({ travelPartner: { findUnique: async () => ({ id: 'p', users: [] }) } }, 'p', { marginPercent: '' }))(), 'TRAVEL_MARGIN_REQUIRED');
});
