'use strict';
const mockDb = { ride: { findMany: jest.fn() } };
jest.mock('../src/lib/prisma', () => mockDb);
const mockRelease = jest.fn();
jest.mock('../src/services/rideDispatch.service', () => ({ releaseUnansweredRide: (...a) => mockRelease(...a) }));

const job = require('../src/services/rideRequestTimeout.job');
const NOW = Date.parse('2026-12-05T10:00:00Z');

beforeEach(() => {
  jest.clearAllMocks();
  delete process.env.RIDE_REQUEST_TIMEOUT_SECS;
  delete process.env.RIDE_REQUEST_TIMEOUT_ENABLED;
  mockDb.ride.findMany.mockResolvedValue([]);
  mockRelease.mockResolvedValue({ released: true });
});
afterEach(() => job.stop());

describe('ride request timeout job', () => {
  test('releases each stale ride and counts them', async () => {
    mockDb.ride.findMany.mockResolvedValue([{ id: 'r1' }, { id: 'r2' }, { id: 'r3' }]);
    mockRelease.mockResolvedValueOnce({ released: true }).mockResolvedValueOnce({ released: false }).mockResolvedValueOnce({ released: true });
    const io = {};
    const out = await job.runOnce({ io, now: NOW });
    expect(out).toEqual({ checked: 3, released: 2 });
    expect(mockRelease).toHaveBeenCalledWith(expect.objectContaining({ rideId: 'r1', reason: 'DRIVER_TIMEOUT', io }));
  });
  test('asks for unanswered targeted requests older than 60 seconds by default', async () => {
    await job.runOnce({ now: NOW });
    const q = mockDb.ride.findMany.mock.calls[0][0];
    expect(q.where.status).toBe('REQUESTED');
    expect(q.where.notes).toEqual({ startsWith: 'TARGETED:' });
    expect(q.where.requestedAt.lt.getTime()).toBe(NOW - 60 * 1000);
  });
  test('RIDE_REQUEST_TIMEOUT_SECS is honoured and never goes below 30', async () => {
    process.env.RIDE_REQUEST_TIMEOUT_SECS = '90';
    await job.runOnce({ now: NOW });
    expect(mockDb.ride.findMany.mock.calls[0][0].where.requestedAt.lt.getTime()).toBe(NOW - 90 * 1000);
    process.env.RIDE_REQUEST_TIMEOUT_SECS = '5';
    await job.runOnce({ now: NOW });
    expect(mockDb.ride.findMany.mock.calls[1][0].where.requestedAt.lt.getTime()).toBe(NOW - 30 * 1000);
  });
  test('a second call while one is running is skipped', async () => {
    let finish;
    mockDb.ride.findMany.mockReturnValueOnce(new Promise((r) => { finish = r; }));
    const first = job.runOnce({ now: NOW });
    expect(await job.runOnce({ now: NOW })).toEqual({ skipped: true });
    finish([]);
    await first;
  });
  test('a database error is reported, not thrown, and the lock is released', async () => {
    mockDb.ride.findMany.mockRejectedValueOnce(new Error('db down'));
    const log = { error: jest.fn() };
    expect(await job.runOnce({ log, now: NOW })).toEqual({ error: 'db down' });
    expect(log.error).toHaveBeenCalled();
    expect(await job.runOnce({ now: NOW })).toEqual({ checked: 0, released: 0 });
  });
  test('start returns false when switched off, true otherwise, and only starts once', () => {
    process.env.RIDE_REQUEST_TIMEOUT_ENABLED = 'false';
    expect(job.start({ info() {} })).toBe(false);
    delete process.env.RIDE_REQUEST_TIMEOUT_ENABLED;
    expect(job.start({ info() {} })).toBe(true);
    expect(job.start({ info() {} })).toBe(false);
  });
});

describe('open request expiry (nobody took it)', () => {
  beforeEach(() => { delete process.env.OPEN_REQUEST_EXPIRY_SECS; delete process.env.OPEN_REQUEST_EXPIRY_ENABLED; });
  test('cancels waiting rides older than 3 minutes that were not sent to one driver, telling the rider why', async () => {
    mockDb.ride.findMany.mockResolvedValue([{ id: 'o1' }, { id: 'o2' }]);
    mockRelease.mockResolvedValueOnce({ released: true }).mockResolvedValueOnce({ released: false });
    const out = await job.expireOpenRequests({ now: NOW });
    expect(out).toEqual({ checked: 2, expired: 1 });
    const q = mockDb.ride.findMany.mock.calls[0][0];
    expect(q.where.status).toBe('REQUESTED');
    expect(q.where.requestedAt.lt.getTime()).toBe(NOW - 180 * 1000);
    expect(JSON.stringify(q.where.OR)).toContain('TARGETED:');
    expect(mockRelease).toHaveBeenCalledWith(expect.objectContaining({ rideId: 'o1', reason: 'NO_DRIVER_FOUND', allowOpen: true }));
  });
  test('can be switched off, and the wait cannot be set below 60 seconds', async () => {
    process.env.OPEN_REQUEST_EXPIRY_ENABLED = 'false';
    expect(await job.expireOpenRequests({ now: NOW })).toEqual({ skipped: true });
    expect(mockDb.ride.findMany).not.toHaveBeenCalled();
    process.env.OPEN_REQUEST_EXPIRY_ENABLED = 'true'; process.env.OPEN_REQUEST_EXPIRY_SECS = '5';
    await job.expireOpenRequests({ now: NOW });
    expect(mockDb.ride.findMany.mock.calls[0][0].where.requestedAt.lt.getTime()).toBe(NOW - 60 * 1000);
  });
  test('a database error is reported, not thrown', async () => {
    mockDb.ride.findMany.mockRejectedValueOnce(new Error('db down'));
    expect(await job.expireOpenRequests({ log: { error() {} }, now: NOW })).toEqual({ error: 'db down' });
  });
});
