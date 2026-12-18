'use strict';
// Trip chat rules: switch, who may read/write, when it opens/closes, limits, duplicates, phone numbers, quick replies.
const load = ({ saved = { enabled: true }, ride = { customerId: 'cust', driverId: 'drv', status: 'ACCEPTED', updatedAt: new Date() }, sentLastMinute = 0, existing = null } = {}) => {
  jest.resetModules();
  const created = [];
  const prisma = {
    systemSettings: { findUnique: jest.fn(async () => ({ value: saved })), upsert: jest.fn(async () => ({})) },
    ride: { findUnique: jest.fn(async () => ride) },
    delivery: { findUnique: jest.fn(async () => null) },
    tripMessage: {
      findUnique: jest.fn(async () => existing), count: jest.fn(async () => sentLastMinute),
      create: jest.fn(async ({ data }) => { const m = { id: 'm' + created.length, readAt: null, createdAt: new Date(), ...data }; created.push(m); return m; }),
      findMany: jest.fn(async () => created), updateMany: jest.fn(async () => ({ count: 2 })), deleteMany: jest.fn(async () => ({ count: 3 })),
    },
    tripMessageReport: { upsert: jest.fn(async () => ({})) },
  };
  jest.doMock('../src/lib/prisma', () => prisma, { virtual: true });
  class AppError extends Error { constructor(m, c) { super(m); this.statusCode = c; } }
  jest.doMock('../src/middleware/errorHandler', () => ({ AppError }), { virtual: true });
  const chat = require('../src/services/chat.service');
  return { chat, prisma, created };
};
const RIDE = 'a1b2c3d4-0000-1111';
const cust = { id: 'cust' }, drv = { id: 'drv' };

describe('trip chat', () => {
  test('is OFF until the admin switches it Live', async () => {
    const { chat } = load({ saved: {} });
    await expect(chat.list(cust, 'ride', RIDE)).rejects.toMatchObject({ statusCode: 404 });
  });
  test('only the two people on the trip can read or write; anyone else gets 404', async () => {
    const { chat } = load();
    await expect(chat.list({ id: 'stranger' }, 'ride', RIDE)).rejects.toMatchObject({ statusCode: 404 });
    await expect(chat.send({ id: 'stranger' }, 'ride', RIDE, { body: 'hi' })).rejects.toMatchObject({ statusCode: 404 });
  });
  test('no chat before a driver has accepted (no driver on the ride)', async () => {
    const { chat } = load({ ride: { customerId: 'cust', driverId: null, status: 'REQUESTED', updatedAt: new Date() } });
    await expect(chat.send(cust, 'ride', RIDE, { body: 'hi' })).rejects.toMatchObject({ statusCode: 404 });
  });
  test('both sides can send once accepted, and the message goes to the other person', async () => {
    const { chat } = load();
    const a = await chat.send(cust, 'ride', RIDE, { body: ' I am at the gate ' });
    expect(a.otherId).toBe('drv'); expect(a.message.body).toBe('I am at the gate');
    expect((await chat.send(drv, 'ride', RIDE, { body: 'coming' })).otherId).toBe('cust');
  });
  test('after the trip ends: readable for 30 minutes but not writable, then closed', async () => {
    let t = load({ ride: { customerId: 'cust', driverId: 'drv', status: 'COMPLETED', updatedAt: new Date(Date.now() - 10 * 60000) } });
    expect((await t.chat.list(cust, 'ride', RIDE)).canSend).toBe(false);
    await expect(t.chat.send(cust, 'ride', RIDE, { body: 'thanks' })).rejects.toMatchObject({ statusCode: 409 });
    t = load({ ride: { customerId: 'cust', driverId: 'drv', status: 'COMPLETED', updatedAt: new Date(Date.now() - 45 * 60000) } });
    await expect(t.chat.list(cust, 'ride', RIDE)).rejects.toMatchObject({ statusCode: 410 });
  });
  test('empty, too long and unknown quick replies are rejected; a quick reply is stored as a code', async () => {
    const { chat } = load();
    await expect(chat.send(cust, 'ride', RIDE, { body: '   ' })).rejects.toMatchObject({ statusCode: 400 });
    await expect(chat.send(cust, 'ride', RIDE, { body: 'x'.repeat(501) })).rejects.toMatchObject({ statusCode: 400 });
    await expect(chat.send(cust, 'ride', RIDE, { quickKey: 'HACK' })).rejects.toMatchObject({ statusCode: 400 });
    const q = await chat.send(cust, 'ride', RIDE, { quickKey: 'OUTSIDE' });
    expect(q.message.quickKey).toBe('OUTSIDE');
  });
  test('rate limit: 20 a minute by default', async () => {
    const { chat } = load({ sentLastMinute: 20 });
    await expect(chat.send(cust, 'ride', RIDE, { body: 'hi' })).rejects.toMatchObject({ statusCode: 429 });
  });
  test('a retry with the same clientId does not create a second message', async () => {
    const { chat, prisma } = load({ existing: { id: 'old', senderId: 'cust', body: 'hi', createdAt: new Date() } });
    const r = await chat.send(cust, 'ride', RIDE, { body: 'hi', clientId: 'abc' });
    expect(r.duplicate).toBe(true); expect(prisma.tripMessage.create).not.toHaveBeenCalled();
  });
  test('phone numbers: flagged by default, blocked when the admin chooses', async () => {
    expect(chat0().looksLikePhone('call 0803 123 4567')).toBe(true);
    expect(chat0().looksLikePhone('gate 12, 3 min')).toBe(false);
    const a = load(); expect((await a.chat.send(cust, 'ride', RIDE, { body: '0803-123-4567' })).message.flagged).toBe(true);
    const b = load({ saved: { enabled: true, phoneHandling: 'BLOCK' } });
    await expect(b.chat.send(cust, 'ride', RIDE, { body: '08031234567' })).rejects.toMatchObject({ statusCode: 400 });
  });
  test('marking read only touches the other person\'s messages', async () => {
    const { chat, prisma } = load();
    expect((await chat.markRead(cust, 'ride', RIDE)).read).toBe(2);
    expect(prisma.tripMessage.updateMany.mock.calls[0][0].where.senderId).toEqual({ not: 'cust' });
  });
  test('admin settings are validated and saved; retention purge runs', async () => {
    const { chat, prisma } = load({ saved: {} });
    await expect(chat.saveSettings('adm', { perMinute: 999 })).rejects.toMatchObject({ statusCode: 400 });
    await expect(chat.saveSettings('adm', { phoneHandling: 'MAYBE' })).rejects.toMatchObject({ statusCode: 400 });
    await chat.saveSettings('adm', { enabled: true, readOnlyMinutes: 15 });
    expect(prisma.systemSettings.upsert.mock.calls[0][0].create.value).toMatchObject({ enabled: true, readOnlyMinutes: 15 });
    expect(await chat.purgeOld()).toBe(3);
  });
});
function chat0() { return load().chat; }
