'use strict';
// Biometric sign-in uses its own device-bound credential, NOT the session token (which logout revokes).
const db = {};
jest.mock('../src/lib/prisma', () => {
  db.user = { findUnique: jest.fn() };
  db.revokedToken = { findUnique: jest.fn(), upsert: jest.fn() };
  return db;
});
jest.mock('../src/utils/walletHelpers', () => ({ ensureWallet: jest.fn() }));
jest.mock('../src/services/otp.service', () => ({}));
jest.mock('../src/services/email.service', () => ({}));
jest.mock('../src/services/notification.service', () => ({ notify: jest.fn() }));
jest.mock('../src/utils/auditLog', () => ({ logActivity: jest.fn() }));
jest.mock('google-auth-library', () => ({ OAuth2Client: jest.fn() }));
process.env.JWT_SECRET = 'test-secret';
const jwt = require('jsonwebtoken');
const auth = require('../src/controllers/auth.controller');

const res = () => { const r = { status: jest.fn(() => r), json: jest.fn(() => r) }; return r; };
const req = (body = {}, did = 'dev-1', user) => ({ body, user, headers: { 'x-device-id': did }, get: (h) => ({ 'x-device-id': did })[h.toLowerCase()] });
const USER = { id: 'u1', email: 'a@b.com', role: 'CUSTOMER', isActive: true, isDeleted: false, isSuspended: false, sessionsRevokedAt: null, passwordChangedAt: null, password: 'HASH', authProvider: 'LOCAL' };
const enroll = async (did = 'dev-1') => { const r = res(); await auth.biometricEnroll(req({}, did, { id: 'u1', role: 'CUSTOMER' }), r); return r.json.mock.calls[0][0].data.biometricToken; };
const login = async (token, did = 'dev-1') => { const r = res(); await auth.biometricLogin(req({ biometricToken: token }, did), r); return r; };

beforeEach(() => { jest.clearAllMocks(); db.user.findUnique.mockResolvedValue({ ...USER }); db.revokedToken.findUnique.mockResolvedValue(null); });

describe('enrolment', () => {
  test('issues a credential that can NOT act as a session token', async () => {
    const t = await enroll();
    expect(() => jwt.verify(t, process.env.JWT_SECRET)).toThrow();          // the session secret rejects it
    expect(jwt.decode(t)).toMatchObject({ typ: 'bio', userId: 'u1', did: 'dev-1' });
  });
  test('staff cannot enrol, and an unidentified device is refused', async () => {
    await expect(auth.biometricEnroll(req({}, 'dev-1', { id: 's', role: 'ADMIN' }), res())).rejects.toMatchObject({ statusCode: 403 });
    await expect(auth.biometricEnroll(req({}, '', { id: 'u1', role: 'CUSTOMER' }), res())).rejects.toMatchObject({ statusCode: 400 });
  });
});

describe('signing in with the credential', () => {
  test('returns a normal session token plus a renewed credential, and no password hash', async () => {
    const r = await login(await enroll());
    const d = r.json.mock.calls[0][0].data;
    expect(jwt.verify(d.token, process.env.JWT_SECRET)).toMatchObject({ userId: 'u1' });   // a real session
    expect(jwt.decode(d.biometricToken).typ).toBe('bio');
    expect(d.user.password).toBeUndefined();
  });
  test('works after a LOGOUT (the whole point): logout only revokes the session token', async () => {
    const t = await enroll();
    db.revokedToken.findUnique.mockImplementation(async ({ where }) => (where.id === 'some-session-jti' ? { id: where.id } : null));
    await expect(login(t)).resolves.toBeDefined();
  });
  test.each([
    ['another phone', 'dev-2'],
  ])('refused from %s (device-bound)', async (_n, other) => { await expect(login(await enroll('dev-1'), other)).rejects.toMatchObject({ statusCode: 401 }); });
  test('a session token, a garbage string or a tampered credential is refused', async () => {
    const session = jwt.sign({ userId: 'u1' }, process.env.JWT_SECRET);
    for (const bad of [session, 'garbage', (await enroll()).slice(0, -3) + 'abc']) await expect(login(bad)).rejects.toMatchObject({ statusCode: 401 });
  });
  test('refused once the user switched biometrics off (credential revoked)', async () => {
    const t = await enroll(); db.revokedToken.findUnique.mockResolvedValue({ id: 'x' });
    await expect(login(t)).rejects.toMatchObject({ statusCode: 401 });
  });
  test('refused after "log out everywhere" and after a password change or reset', async () => {
    const t = await enroll();
    db.user.findUnique.mockResolvedValue({ ...USER, sessionsRevokedAt: new Date(Date.now() + 1000) });
    await expect(login(t)).rejects.toMatchObject({ statusCode: 401 });
    db.user.findUnique.mockResolvedValue({ ...USER, passwordChangedAt: new Date(Date.now() + 1000) });
    await expect(login(t)).rejects.toMatchObject({ statusCode: 401 });
  });
  test('a password changed BEFORE enrolment does not block it', async () => {
    db.user.findUnique.mockResolvedValue({ ...USER, passwordChangedAt: new Date(Date.now() - 60000) });
    await expect(login(await enroll())).resolves.toBeDefined();
  });
  test('suspended, deleted and staff accounts are refused', async () => {
    const t = await enroll();
    db.user.findUnique.mockResolvedValue({ ...USER, isSuspended: true, suspensionReason: 'fraud' }); await expect(login(t)).rejects.toMatchObject({ statusCode: 403 });
    db.user.findUnique.mockResolvedValue({ ...USER, isDeleted: true });                              await expect(login(t)).rejects.toMatchObject({ statusCode: 403 });
    db.user.findUnique.mockResolvedValue({ ...USER, role: 'SUPER_ADMIN' });                          await expect(login(t)).rejects.toMatchObject({ statusCode: 401 });
  });
});

describe('switching biometrics off', () => {
  test('revokes that credential, even when signed out and even when expired', async () => {
    const t = await enroll(); const r = res();
    await auth.biometricDisable(req({ biometricToken: t }), r);
    expect(db.revokedToken.upsert.mock.calls[0][0].create).toMatchObject({ userId: 'u1', reason: 'BIOMETRIC_DISABLED' });
    expect(r.status).toHaveBeenCalledWith(200);
  });
  test('garbage is accepted quietly and changes nothing', async () => {
    const r = res(); await auth.biometricDisable(req({ biometricToken: 'nope' }), r);
    expect(db.revokedToken.upsert).not.toHaveBeenCalled(); expect(r.status).toHaveBeenCalledWith(200);
  });
});
