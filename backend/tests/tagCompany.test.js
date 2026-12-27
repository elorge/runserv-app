jest.mock('../src/lib/prisma', () => ({}));
jest.mock('../src/services/corporate.service', () => ({ evaluateBooking: jest.fn() }));
jest.mock('../src/services/orgWallet.service', () => ({ getFundingState: jest.fn(), usesWallet: (m) => m === 'PREPAID' || m === 'HYBRID' }));
const corporate = require('../src/services/corporate.service');
const orgWallet = require('../src/services/orgWallet.service');
const svc = require('../src/services/tagAlong/tagBooking.service');
const payout = require('../src/services/tagAlong/tagPayout.service');
const walletOps = require('../src/services/walletOps');

const NOW = new Date('2026-12-28T05:00:00Z');
const VALUES = { tag_booking_cutoff_minutes: 15, tag_search_radius_km: 8, tag_host_commission_percent: 0, utc_offset_minutes: 60, tag_terms_required: false, tag_round_trip_discount_percent: 10, tag_weekly_pass_discount_percent: 12, tag_weekly_pass_min_trips: 3, tag_bundles_enabled: true };
const settings = { getEffectiveSettings: async () => ({ values: VALUES, currency: 'NGN' }) };

const mk = () => {
  const route = { id: 'r1', countryCode: 'NG', status: 'ACTIVE', originLabel: 'Agbara', originLat: 6.5, originLng: 3.1, destLabel: 'CMS', destLat: 6.45, destLng: 3.39, distanceKm: 60,
    pickupPoints: [{ id: 'p1', label: 'Gate', lat: 6.5, lng: 3.1, sortOrder: 0, offsetMinutes: 0 }, { id: 'p2', label: 'Mile 2', lat: 6.55, lng: 3.12, sortOrder: 1, offsetMinutes: 10 }],
    vehicle: { make: 'Toyota', model: 'Corolla', colour: 'Silver', plate: 'ABC123DE' } };
  const host = { id: 'h1', userId: 'host1', status: 'APPROVED', ratingAvg: 4.8, ratingCount: 10, completedTrips: 12, user: { firstName: 'Ade', lastName: 'Bello' } };
  const db = {
    users: { c1: { id: 'c1', phoneVerifiedAt: new Date(), isSuspended: false, countryCode: 'NG', firstName: 'Chi' }, host1: { id: 'host1', phoneVerifiedAt: new Date(), countryCode: 'NG', firstName: 'Ade' } },
    trips: { t1: { id: 't1', routeId: 'r1', hostId: 'h1', tripDate: new Date('2026-12-28T00:00:00Z'), direction: 'OUTBOUND', departAt: new Date('2026-12-28T06:00:00Z'), seats: 2, seatsTaken: 0, seatPrice: 2000, currency: 'NGN', feePercent: 12, status: 'SCHEDULED', route, host },
             t2: { id: 't2', routeId: 'r1', hostId: 'h1', tripDate: new Date('2026-12-28T00:00:00Z'), direction: 'RETURN', departAt: new Date('2026-12-28T17:00:00Z'), seats: 2, seatsTaken: 0, seatPrice: 2000, currency: 'NGN', feePercent: 12, status: 'SCHEDULED', route, host } },
    bookings: [], waitlist: [], events: [], ledger: [], balance: 10000, co: { walletBalance: 5000 }, coTx: [], ct: null,
  };
  const api = (d) => ({
    user: { findUnique: async ({ where }) => d.users[where.id] || null },
    tagTrip: {
      findMany: async () => Object.values(d.trips),
      findUnique: async ({ where }) => d.trips[where.id] || null,
      updateMany: async ({ where, data }) => {
        const t = d.trips[where.id]; if (!t || (where.status && t.status !== where.status)) return { count: 0 };
        if (where.seatsTaken?.lt !== undefined && !(t.seatsTaken < where.seatsTaken.lt)) return { count: 0 };
        if (where.seatsTaken?.gte !== undefined && !(t.seatsTaken >= where.seatsTaken.gte)) return { count: 0 };
        if (data.seatsTaken?.increment) t.seatsTaken += data.seatsTaken.increment; if (data.status) t.status = data.status; return { count: 1 };
      },
    },
    tagBooking: {
      findMany: async ({ where }) => d.bookings.filter((b) => (where.id?.in ? where.id.in.includes(b.id) : true) && (!where.commuterId || b.commuterId === where.commuterId)).map((b) => ({ ...b, pickupPoint: null, trip: d.trips[b.tripId] })),
      findFirst: async ({ where }) => d.bookings.find((b) => b.tripId === where.tripId && b.commuterId === where.commuterId && where.status.in.includes(b.status)) || null,
      create: async ({ data }) => { const b = { createdAt: NOW, id: data.id || 'b' + (d.bookings.length + 1), ...data }; d.bookings.push(b); return { ...b, pickupPoint: null }; },
      update: async ({ where, data }) => Object.assign(d.bookings.find((x) => x.id === where.id), data),
      findUnique: async ({ where }) => { const b = d.bookings.find((x) => x.id === where.id); return b ? { ...b, pickupPoint: null, trip: d.trips[b.tripId] } : null; },
    },
    tagTripEvent: { create: async ({ data }) => { d.events.push(data); } },
    tagWaitlist: {
      deleteMany: async ({ where }) => { d.waitlist = d.waitlist.filter((w) => !(w.tripId === where.tripId && w.userId === where.userId)); },
      upsert: async ({ create }) => { if (!d.waitlist.find((w) => w.tripId === create.tripId && w.userId === create.userId)) d.waitlist.push(create); },
      findUnique: async ({ where }) => d.waitlist.find((w) => w.tripId === where.tripId_userId.tripId && w.userId === where.tripId_userId.userId) || null,
      count: async () => d.waitlist.length,
    },
    walletTransaction: { create: async ({ data }) => { d.walletTx = d.walletTx || []; d.walletTx.push(data); } },
    wallet: { updateMany: async ({ where, data }) => { const n = data.balance.decrement; if (d.balance < where.balance.gte) return { count: 0 }; d.balance -= n; return { count: 1 }; }, findUnique: async () => ({ id: 'w1', currency: 'NGN' }) },
    company: {
      updateMany: async ({ where, data }) => { if (d.co.walletBalance < where.walletBalance.gte) return { count: 0 }; d.co.walletBalance -= data.walletBalance.decrement; return { count: 1 }; },
      findUnique: async () => ({ walletBalance: d.co.walletBalance }),
      update: async ({ data }) => { d.co.walletBalance += data.walletBalance.increment; return { walletBalance: d.co.walletBalance, currency: 'NGN' }; },
    },
    orgWalletTx: { create: async ({ data }) => { d.coTx.push(data); }, findUnique: async ({ where }) => d.coTx.find((x) => x.reference === where.reference) || null },
    corporateTrip: { create: async ({ data }) => { d.ct = { id: 'ct1', ...data }; return d.ct; }, findUnique: async () => d.ct, update: async ({ data }) => Object.assign(d.ct, data) },
    approvalRequest: { update: async () => {} },
    ledgerEntry: { createMany: async ({ data }) => { d.ledger.push(...data); } },
  });
  const prisma = { db, ...api(db),
    $transaction: async (fn) => { const snap = JSON.stringify(db); const real = { trips: db.trips }; try { return await fn(api(db)); } catch (e) { const s = JSON.parse(snap); db.bookings = s.bookings; db.waitlist = s.waitlist; db.events = s.events; db.ledger = s.ledger; db.balance = s.balance; db.walletTx = s.walletTx; for (const k of Object.keys(db.trips)) { db.trips[k].seatsTaken = s.trips[k].seatsTaken; db.trips[k].status = s.trips[k].status; } throw e; } } };
  return prisma;
};
const user = { id: 'c1', countryCode: 'NG' };
const ctx = (extra = {}) => ({ settings, walletOps, now: NOW, ...extra });



const ev = { company: { id: 'co1', billingMode: 'PREPAID' }, employee: { id: 'e1', supervisorId: null }, department: null, weekendTrip: false, weekendRequestId: null, purpose: 'Client visit', purposeCategory: 'CLIENT_VISIT', approvalId: null };
beforeEach(() => { corporate.evaluateBooking.mockReset(); orgWallet.getFundingState.mockReset(); corporate.evaluateBooking.mockResolvedValue(ev); orgWallet.getFundingState.mockResolvedValue({ walletAvailable: 5000 }); });
const co = { payer: 'ORGANIZATION', purpose: 'Client visit' };

describe('company-paid seat', () => {
  test('charges the company wallet into escrow, not the rider wallet; creates a company trip', async () => {
    const p = mk();
    const b = await svc.book(p, user, 't1', { pickupPointId: 'p1', company: co }, ctx());
    expect(b.paidByCompany).toBe(true);
    expect(p.db.co.walletBalance).toBe(5000 - 2240);
    expect(p.db.balance).toBe(10000);
    expect(p.db.coTx[0]).toMatchObject({ type: 'TRIP_CHARGE', amount: -2240 });
    expect(p.db.ct).toMatchObject({ serviceType: 'TAG', fare: 2240, status: 'REQUESTED', companyId: 'co1' });
    expect(p.db.bookings[0]).toMatchObject({ companyId: 'co1', corporateTripId: 'ct1' });
    const legs = p.db.ledger.filter((l) => l.refType === 'TAG_BOOKING');
    expect(legs.map((l) => l.account).sort()).toEqual(['COMPANY_WALLET:co1', 'TAG_ESCROW:t1']);
  });
  test('the company rules can refuse the seat (nothing is booked)', async () => {
    corporate.evaluateBooking.mockRejectedValue(Object.assign(new Error('Trips are capped'), { code: 'ORG_TRIP_CAP', statusCode: 403 }));
    const p = mk();
    await expect(svc.book(p, user, 't1', { pickupPointId: 'p1', company: co }, ctx())).rejects.toMatchObject({ code: 'ORG_TRIP_CAP' });
    expect(p.db.bookings).toHaveLength(0);
  });
  test('wallet too low, or a credit-only company, is refused', async () => {
    orgWallet.getFundingState.mockResolvedValue({ walletAvailable: 100 });
    await expect(svc.book(mk(), user, 't1', { pickupPointId: 'p1', company: co }, ctx())).rejects.toMatchObject({ code: 'TAG_COMPANY_FUNDS' });
    orgWallet.getFundingState.mockResolvedValue({ walletAvailable: 9999 });
    corporate.evaluateBooking.mockResolvedValue({ ...ev, company: { id: 'co1', billingMode: 'POSTPAID' } });
    await expect(svc.book(mk(), user, 't1', { pickupPointId: 'p1', company: co }, ctx())).rejects.toMatchObject({ code: 'TAG_COMPANY_FUNDS' });
  });
  test('a refund goes back to the company wallet, once, and the company trip is cancelled', async () => {
    const p = mk();
    await svc.book(p, user, 't1', { pickupPointId: 'p1', company: co }, ctx());
    const booking = p.db.bookings[0];
    const api = await p.$transaction(async (tx) => tx);
    const r1 = await payout.refundFromEscrow(api, { booking, tripId: 't1', amount: 2240, walletOps, memo: 'test' });
    expect(r1).toBe(2240);
    expect(p.db.co.walletBalance).toBe(5000);
    expect(p.db.ct.status).toBe('CANCELLED');
    expect(p.db.balance).toBe(10000);
    expect(await payout.refundFromEscrow(api, { booking, tripId: 't1', amount: 2240, walletOps, memo: 'test' })).toBe(0);
    expect(p.db.co.walletBalance).toBe(5000);
  });
  test('no company option means the rider wallet pays as before', async () => {
    const p = mk();
    const b = await svc.book(p, user, 't1', { pickupPointId: 'p1' }, ctx());
    expect(b.paidByCompany).toBe(false);
    expect(p.db.balance).toBe(10000 - 2240);
    expect(corporate.evaluateBooking).not.toHaveBeenCalled();
  });
});
