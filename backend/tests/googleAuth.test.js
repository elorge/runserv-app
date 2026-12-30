'use strict';
const mockVerify = jest.fn();
jest.mock('google-auth-library', () => ({ OAuth2Client: jest.fn(() => ({ verifyIdToken: mockVerify })) }));
const db = {};
const fn = () => jest.fn();
jest.mock('../src/lib/prisma', () => {
  db.user = { findFirst: fn(), findUnique: fn(), create: fn(), update: fn() };
  return db;
});
jest.mock('../src/utils/walletHelpers', () => ({ ensureWallet: jest.fn().mockResolvedValue({}) }));
jest.mock('../src/services/otp.service', () => ({ createOtp: jest.fn().mockResolvedValue({ code: '123456', tempToken: 'tmp' }), sendOtp: jest.fn(), verifyOtp: jest.fn(), maskPhone: (p) => p.replace(/.(?=.{3})/g, '*') }));
jest.mock('../src/services/email.service', () => ({}), { virtual: false });
jest.mock('../src/services/notification.service', () => ({ notify: jest.fn() }));

process.env.JWT_SECRET = 'test-secret'; process.env.GOOGLE_CLIENT_IDS = 'web-id,ios-id';
const auth = require('../src/controllers/auth.controller');

const res = () => { const r = { status: jest.fn(() => r), json: jest.fn(() => r) }; return r; };
const claims = (o = {}) => ({ getPayload: () => ({ sub: 'g-123', email: 'Ada@Gmail.com', email_verified: true, given_name: 'Ada', family_name: 'Obi', picture: 'https://p/x.png', ...o }) });
const SAFE = { id: 'u1', email: 'ada@gmail.com', phone: null, role: 'CUSTOMER' };

beforeEach(() => { jest.clearAllMocks(); db.user.findUnique.mockResolvedValue(SAFE); });

describe('Google sign-in', () => {
  // a phone number is only asked for when SMS delivery is on
  const sms = process.env.ENABLE_SMS_DELIVERY;
  beforeAll(() => { process.env.ENABLE_SMS_DELIVERY = 'true'; });
  afterAll(() => { if (sms === undefined) delete process.env.ENABLE_SMS_DELIVERY; else process.env.ENABLE_SMS_DELIVERY = sms; });

  test('a new Google user becomes a verified CUSTOMER with no phone yet, and is told to add one', async () => {
    mockVerify.mockResolvedValue(claims()); db.user.findFirst.mockResolvedValue(null);
    db.user.create.mockImplementation(async ({ data }) => ({ id: 'u1', ...data }));
    const r = res(); await auth.googleAuth({ body: { idToken: 'tok' } }, r);
    const data = db.user.create.mock.calls[0][0].data;
    expect(data).toMatchObject({ email: 'ada@gmail.com', phone: null, googleId: 'g-123', authProvider: 'GOOGLE', isVerified: true, role: 'CUSTOMER', firstName: 'Ada', lastName: 'Obi' });
    expect(data.password).not.toBe('tok');                      // random, unusable password hash
    expect(r.json.mock.calls[0][0].data).toMatchObject({ isNew: true, needsPhone: true, token: expect.any(String) });
    expect(mockVerify).toHaveBeenCalledWith({ idToken: 'tok', audience: ['web-id', 'ios-id'] });   // our own client IDs only
  });
  test('an invalid token, or an unverified Google email, is refused', async () => {
    mockVerify.mockRejectedValue(new Error('bad')); await expect(auth.googleAuth({ body: { idToken: 'x' } }, res())).rejects.toMatchObject({ statusCode: 401 });
    mockVerify.mockResolvedValue(claims({ email_verified: false })); await expect(auth.googleAuth({ body: { idToken: 'x' } }, res())).rejects.toMatchObject({ statusCode: 400 });
  });
  test('an existing verified customer is linked to Google and keeps their password', async () => {
    mockVerify.mockResolvedValue(claims()); db.user.findFirst.mockResolvedValue({ id: 'u1', role: 'CUSTOMER', isActive: true, isSuspended: false, isVerified: true, googleId: null, authProvider: 'PASSWORD', profileImage: 'x' });
    db.user.update.mockImplementation(async ({ data }) => data);
    await auth.googleAuth({ body: { idToken: 'tok' } }, res());
    const data = db.user.update.mock.calls[0][0].data;
    expect(data).toMatchObject({ googleId: 'g-123' }); expect(data.password).toBeUndefined();
  });
  test('an UNVERIFIED password sign-up with that email is taken over by the real owner: its password is replaced', async () => {
    mockVerify.mockResolvedValue(claims()); db.user.findFirst.mockResolvedValue({ id: 'u1', role: 'CUSTOMER', isActive: true, isSuspended: false, isVerified: false, googleId: null, authProvider: 'PASSWORD', profileImage: 'x' });
    db.user.update.mockImplementation(async ({ data }) => data);
    await auth.googleAuth({ body: { idToken: 'tok' } }, res());
    const data = db.user.update.mock.calls[0][0].data;
    expect(data).toMatchObject({ googleId: 'g-123', isVerified: true }); expect(typeof data.password).toBe('string');
  });
  test('an existing driver or courier CAN sign in with Google (verified email, same account, role untouched)', async () => {
    mockVerify.mockResolvedValue(claims());
    for (const role of ['DRIVER', 'DELIVERY_PARTNER']) {
      db.user.findFirst.mockResolvedValue({ id: 'u1', role, isActive: true, isSuspended: false, isVerified: true, googleId: 'g-123', profileImage: 'x' });
      db.user.findUnique.mockResolvedValue({ id: 'u1', email: 'ada@gmail.com', phone: '+2348012345678', role });
      const r = res(); await auth.googleAuth({ body: { idToken: 'tok' } }, r);
      expect(r.json.mock.calls[0][0].data).toMatchObject({ isNew: false, needsPhone: false, token: expect.any(String), user: { role } });
      expect(db.user.update).not.toHaveBeenCalled();           // nothing about the account is rewritten, least of all the role
    }
  });
  test('an unverified Google email is refused for an earner too', async () => {
    mockVerify.mockResolvedValue(claims({ email_verified: false })); db.user.findFirst.mockResolvedValue({ id: 'u1', role: 'DRIVER', isActive: true, isSuspended: false });
    await expect(auth.googleAuth({ body: { idToken: 'tok' } }, res())).rejects.toMatchObject({ statusCode: 400 });
  });
  test('staff, 2FA users and suspended accounts still cannot use Google sign-in', async () => {
    mockVerify.mockResolvedValue(claims());
    for (const u of [{ role: 'SUPER_ADMIN' }, { role: 'ADMIN' }, { role: 'SUPPORT' }, { role: 'MODERATOR' }, { role: 'CUSTOMER', twoFactorEnabled: true }, { role: 'DRIVER', twoFactorEnabled: true }, { role: 'DRIVER', mfaEnabled: true }, { role: 'CUSTOMER', isSuspended: true, isActive: true }, { role: 'DRIVER', isSuspended: true, isActive: true }, { role: 'DELIVERY_PARTNER', isActive: false }]) {
      db.user.findFirst.mockResolvedValue({ id: 'u1', isActive: true, isSuspended: false, ...u });
      await expect(auth.googleAuth({ body: { idToken: 'tok' } }, res())).rejects.toMatchObject({ statusCode: 403 });
    }
  });
  test('a failed verification is logged with the real reason — and never with the token', async () => {
    const warn = jest.spyOn(console, 'warn').mockImplementation(() => {});
    const jwt = require('jsonwebtoken');
    const token = jwt.sign({ aud: '999-driver.apps.googleusercontent.com', sub: 'x' }, 'k');
    mockVerify.mockRejectedValue(new Error('Wrong recipient, payload audience != requiredAudience'));
    await expect(auth.googleAuth({ body: { idToken: token } }, res())).rejects.toMatchObject({ statusCode: 401 });
    const line = warn.mock.calls.map((c) => c.join(' ')).join('\n');
    expect(line).toMatch(/Wrong recipient/); expect(line).toMatch(/999-driver/); expect(line).toMatch(/NOT in GOOGLE_CLIENT_IDS/);
    expect(line).not.toContain(token);
    warn.mockRestore();
  });
  test('without configured client IDs the endpoint is unavailable (never accepts any audience)', async () => {
    const saved = process.env.GOOGLE_CLIENT_IDS; delete process.env.GOOGLE_CLIENT_IDS; delete process.env.GOOGLE_CLIENT_ID;
    await expect(auth.googleAuth({ body: { idToken: 'x' } }, res())).rejects.toMatchObject({ statusCode: 503 });
    process.env.GOOGLE_CLIENT_IDS = saved;
  });
});

describe('adding a phone number after Google sign-up', () => {
  const otp = require('../src/services/otp.service');
  const jwt = require('jsonwebtoken');
  test('the verified number is saved only if the code, the user and the number all match', async () => {
    const phoneToken = jwt.sign({ userId: 'u1', phone: '+2348012345678' }, 'test-secret', { expiresIn: '10m' });
    otp.verifyOtp.mockResolvedValue({ valid: true, userId: 'u1' }); db.user.findFirst.mockResolvedValue(null);
    db.user.update.mockImplementation(async ({ data }) => ({ id: 'u1', ...data }));
    const r = res(); await auth.verifyPhone({ user: { id: 'u1' }, body: { code: '123456', tempToken: 't', phoneToken } }, r);
    expect(db.user.update.mock.calls[0][0].data).toEqual({ phone: '+2348012345678', phoneVerifiedAt: expect.any(Date) });
  });
  test("someone else's token, a wrong code, or an expired request is refused", async () => {
    const other = jwt.sign({ userId: 'someone-else', phone: '+2348000000000' }, 'test-secret');
    await expect(auth.verifyPhone({ user: { id: 'u1' }, body: { code: '1', tempToken: 't', phoneToken: other } }, res())).rejects.toMatchObject({ statusCode: 403 });
    const mine = jwt.sign({ userId: 'u1', phone: '+2348012345678' }, 'test-secret');
    otp.verifyOtp.mockResolvedValue({ valid: false, reason: 'Invalid code' });
    await expect(auth.verifyPhone({ user: { id: 'u1' }, body: { code: '000000', tempToken: 't', phoneToken: mine } }, res())).rejects.toMatchObject({ statusCode: 400 });
    await expect(auth.verifyPhone({ user: { id: 'u1' }, body: { code: '1', tempToken: 't', phoneToken: 'garbage' } }, res())).rejects.toMatchObject({ statusCode: 400 });
  });
  test('a number already used by another account is refused', async () => {
    const phoneToken = jwt.sign({ userId: 'u1', phone: '+2348012345678' }, 'test-secret');
    otp.verifyOtp.mockResolvedValue({ valid: true, userId: 'u1' }); db.user.findFirst.mockResolvedValue({ id: 'other' });
    await expect(auth.verifyPhone({ user: { id: 'u1' }, body: { code: '1', tempToken: 't', phoneToken } }, res())).rejects.toMatchObject({ statusCode: 400 });
  });
});

describe('Google settings helpers', () => {
  const cfg = require('../src/utils/googleConfig');
  test('client IDs are read from the list, then the single-ID fallback, and trimmed', () => {
    expect(cfg.googleAudiences({ GOOGLE_CLIENT_IDS: ' a , b ,, c ' })).toEqual(['a', 'b', 'c']);
    expect(cfg.googleAudiences({ GOOGLE_CLIENT_ID: 'solo' })).toEqual(['solo']);
    expect(cfg.googleAudiences({})).toEqual([]);
  });
  test('start-up warns when Google is not configured, and is silent when it is', () => {
    expect(cfg.googleStartupWarning({})).toMatch(/NOT configured/);
    expect(cfg.googleStartupWarning({ GOOGLE_CLIENT_IDS: 'a' })).toBeNull();
  });
  test('the failure line copes with a value that is not a token at all', () => {
    expect(cfg.describeGoogleFailure(new Error('bad'), 'not-a-jwt', ['a'])).toMatch(/not a readable Google ID token/);
  });
});
