'use strict';
jest.mock('../src/lib/prisma', () => ({}));
jest.mock('../src/services/payLater.service', () => ({}));
jest.mock('../src/services/corporate.service', () => ({}));
jest.mock('../src/services/notification.service', () => ({}));
const d = require('../src/services/rideDispatch.service');

describe('acceptance rate', () => {
  test('share of answered requests taken', () => {
    expect(d.acceptancePercent({ accepted: 8, declined: 1, timedOut: 1 })).toBe('80.00');
    expect(d.acceptancePercent({ accepted: 1, declined: 2, timedOut: 0 })).toBe('33.33');
    expect(d.acceptancePercent({ accepted: 0, declined: 3, timedOut: 2 })).toBe('0.00');
  });
  test('no answered requests means no figure, not 0%', () => {
    expect(d.acceptancePercent({ accepted: 0, declined: 0, timedOut: 0 })).toBeNull();
  });
  test('counts only requests sent to this driver in the last 90 days, by how they ended', async () => {
    const now = new Date('2026-12-08T12:00:00Z');
    const count = jest.fn().mockResolvedValueOnce(6).mockResolvedValueOnce(2).mockResolvedValueOnce(2);
    const out = await d.acceptanceFor('drv1', { ride: { count } }, now);
    expect(out).toMatchObject({ accepted: 6, declined: 2, timedOut: 2, windowDays: 90, rate: '60.00' });
    const [a, b, c] = count.mock.calls.map((x) => x[0].where);
    const since = new Date('2026-09-09T12:00:00Z');
    for (const w of [a, b, c]) { expect(w.notes).toEqual({ startsWith: 'TARGETED:drv1' }); expect(w.createdAt.gte).toEqual(since); }
    expect(a.driverId).toBe('drv1');
    expect(b).toMatchObject({ driverId: null, status: 'CANCELLED', cancellationReason: 'Driver declined the request' });
    expect(c).toMatchObject({ driverId: null, status: 'CANCELLED', cancellationReason: 'Driver did not respond' });
  });
});
