import { normalizeTrips, previousRange, delta, dailySeries, splitOf, groupTripsByDay, earnerCode, num } from '../earningsInsights';

const NOW = new Date(2026, 11, 11, 15, 0, 0); // 11 Dec 2026, local
const at = (dOffset, h = 10) => { const d = new Date(NOW); d.setDate(d.getDate() - dOffset); d.setHours(h, 0, 0, 0); return d.toISOString(); };

describe('normalizeTrips', () => {
  it('maps driver rides', () => {
    const [t] = normalizeTrips({ rides: [{ id: 'a', completedAt: at(0), grossFare: 1000, platformFee: '200.00', driverEarnings: '800.00', pickupAddress: 'A', dropoffAddress: 'B' }] });
    expect(t).toMatchObject({ id: 'a', gross: 1000, fee: 200, net: 800, fleet: false, from: 'A', to: 'B' });
  });
  it('maps courier deliveries', () => {
    const [t] = normalizeTrips({ deliveries: [{ id: 'd', deliveredAt: at(1), grossFee: 500, platformFee: 75, partnerEarnings: 425, packageDescription: 'Shoes' }] }, 'courier');
    expect(t).toMatchObject({ gross: 500, fee: 75, net: 425, note: 'Shoes' });
    expect(t.at).toBe(at(1));
  });
  it('zeroes fleet trips and tolerates missing data', () => {
    const [t] = normalizeTrips({ rides: [{ id: 'f', paidToFleet: true, grossFare: 900, platformFee: 100, driverEarnings: 800 }] });
    expect(t).toMatchObject({ gross: 900, fee: 0, net: 0, fleet: true });
    expect(normalizeTrips(null)).toEqual([]);
    expect(normalizeTrips({ rides: [{}] })[0]).toMatchObject({ gross: 0, net: 0 });
  });
});

describe('previousRange', () => {
  it('today -> yesterday, whole day', () => {
    const r = previousRange('today', NOW);
    expect(new Date(r.startDate).getDate()).toBe(10);
    expect(new Date(r.startDate).getHours()).toBe(0);
    expect(new Date(r.endDate).getDate()).toBe(10);
    expect(new Date(r.endDate).getHours()).toBe(23);
  });
  it('week -> 14..7 days ago', () => {
    const r = previousRange('week', NOW);
    expect(new Date(r.startDate).getDate()).toBe(27); // 27 Nov
    expect(new Date(r.endDate).getDate()).toBe(4);
  });
  it('month -> two months..one month ago', () => {
    const r = previousRange('month', NOW);
    expect(new Date(r.startDate).getMonth()).toBe(9);
    expect(new Date(r.endDate).getMonth()).toBe(10);
  });
  it('all -> null', () => expect(previousRange('all', NOW)).toBeNull());
});

describe('delta', () => {
  it('up / down / flat', () => {
    expect(delta(150, 100)).toEqual({ pct: 50, dir: 'up' });
    expect(delta(50, 100)).toEqual({ pct: -50, dir: 'down' });
    expect(delta(100, 100)).toEqual({ pct: 0, dir: 'flat' });
  });
  it('new when there was nothing before, null when nothing at all', () => {
    expect(delta(100, 0)).toEqual({ pct: null, dir: 'new' });
    expect(delta(0, 0)).toBeNull();
    expect(delta('abc', undefined)).toBeNull();
  });
});

describe('dailySeries', () => {
  const trips = [
    { at: at(0, 9), net: 800, fleet: false }, { at: at(0, 18), net: 400, fleet: false },
    { at: at(2), net: 2000 }, { at: at(6), net: 100 }, { at: at(7), net: 9999 }, { at: 'junk', net: 5 },
  ];
  it('buckets into seven local days ending today', () => {
    const w = dailySeries(trips, NOW);
    expect(w.days).toHaveLength(7);
    expect(w.days[6]).toMatchObject({ spent: 1200, count: 2, isToday: true });
    expect(w.days[4].spent).toBe(2000);
    expect(w.days[0].spent).toBe(100);
    expect(w.total).toBe(3300);
    expect(w.peak).toBe(2000);
    expect(w.best).toBe(4);
  });
  it('is empty-safe', () => {
    const w = dailySeries([], NOW);
    expect(w).toMatchObject({ total: 0, peak: 0, best: -1 });
  });
});

describe('splitOf', () => {
  it('shares of the fare, ignoring fleet trips', () => {
    const s = splitOf([{ gross: 1000, fee: 200, net: 800 }, { gross: 1000, fee: 200, net: 800 }, { gross: 5000, fee: 0, net: 0, fleet: true }]);
    expect(s).toMatchObject({ gross: 2000, fee: 400, net: 1600, feePct: 20 });
    expect(s.feeShare).toBeCloseTo(0.2);
    expect(s.netShare).toBeCloseTo(0.8);
  });
  it('zero-safe', () => expect(splitOf([])).toMatchObject({ feeShare: 0, netShare: 0, feePct: 0 }));
});

describe('groupTripsByDay', () => {
  it('groups newest first with day totals and Today/Yesterday kinds', () => {
    const g = groupTripsByDay([
      { id: 1, at: at(1, 8), net: 300 }, { id: 2, at: at(0, 8), net: 100 }, { id: 3, at: at(0, 16), net: 200 }, { id: 4, at: at(5), net: 50 }, { id: 5, at: 'x', net: 1 },
    ], NOW);
    expect(g.map((s) => s.kind)).toEqual(['today', 'yesterday', 'date']);
    expect(g[0].items.map((t) => t.id)).toEqual([3, 2]);
    expect(g[0].net).toBe(300);
  });
});

describe('misc', () => {
  it('earnerCode', () => { expect(earnerCode('abc-1234xy')).toBe('RS-34XY'); expect(earnerCode(null)).toBe('RS-0000'); });
  it('num', () => { expect(num('12.5')).toBe(12.5); expect(num(undefined)).toBe(0); });
});
