const {
  gateFor, parsePendingEarnRole, PENDING_TTL_MS, setPendingEarnRole, getPendingEarnRole, clearPendingEarnRole,
  markOpenDocuments, takeOpenDocuments, clearEarnerSignup,
} = require('../../services/earnerSignup');
const { googleIdsFor } = require('../googleIds');

const rider = { role: 'CUSTOMER', phone: '+2348012345678' };
const base = { isDriverApp: true, roleAllowedHere: false };

describe('which screen first (Google sign-up in the Driver app)', () => {
  it('applying to drive still asks for a number while SMS is off (saved unverified)', () => {
    expect(gateFor({ isDriverApp: true, roleAllowedHere: false, user: { role: 'CUSTOMER', phone: null }, phoneRequired: false })).toBe('phone');
  });
  it('while SMS is off (phoneRequired false) a phone-less Google sign-up goes straight in', () => {
    expect(gateFor({ isDriverApp: false, roleAllowedHere: true, user: { role: 'CUSTOMER', phone: null }, phoneRequired: false })).toBe('ok');
  });
  it('a Google sign-up with no phone adds a phone first — even in the Driver app, before the wrong-app screen', () => {
    expect(gateFor({ ...base, user: { role: 'CUSTOMER', phone: null }, pendingRole: 'DRIVER' })).toBe('phone');
    expect(gateFor({ isDriverApp: false, roleAllowedHere: true, user: { role: 'CUSTOMER', phone: null } })).toBe('phone');
  });
  it('a rider with a phone who picked Driver or Courier is applied for it', () => {
    expect(gateFor({ ...base, user: rider, pendingRole: 'DRIVER' })).toBe('finish');
    expect(gateFor({ ...base, user: rider, pendingRole: 'DELIVERY_PARTNER' })).toBe('finish');
  });
  it('waits while the saved choice is still being read, so the wrong-app screen never flashes', () => {
    expect(gateFor({ ...base, user: rider, pendingRole: undefined })).toBe('wait');
  });
  it('a rider with no saved choice gets the "Want to drive or deliver?" screen', () => {
    expect(gateFor({ ...base, user: rider, pendingRole: null })).toBe('wrong');
  });
  it('an existing driver or courier goes straight in, and the customer app is unchanged', () => {
    expect(gateFor({ isDriverApp: true, roleAllowedHere: true, user: { role: 'DRIVER', phone: '1' }, pendingRole: undefined })).toBe('ok');
    expect(gateFor({ isDriverApp: false, roleAllowedHere: true, user: rider })).toBe('ok');
  });
  it('a driver in the customer app, or a rider with a stale choice outside the driver app, is not auto-applied', () => {
    expect(gateFor({ isDriverApp: false, roleAllowedHere: false, user: { role: 'DRIVER', phone: '1' }, pendingRole: 'DRIVER' })).toBe('wrong');
    expect(gateFor({ isDriverApp: false, roleAllowedHere: false, user: rider, pendingRole: 'DRIVER' })).toBe('wrong');
  });
  it('no user, nothing to decide', () => expect(gateFor({ user: null })).toBe('ok'));
});

describe('the remembered role', () => {
  it('round-trips, expires, and only ever holds a real earner role', async () => {
    await setPendingEarnRole('DRIVER');
    expect(await getPendingEarnRole()).toBe('DRIVER');
    await clearPendingEarnRole();
    expect(await getPendingEarnRole()).toBeNull();
    await setPendingEarnRole('ADMIN');
    expect(await getPendingEarnRole()).toBeNull();
    const t0 = 1_000_000;
    expect(parsePendingEarnRole(`DELIVERY_PARTNER|${t0}`, t0 + 1000)).toBe('DELIVERY_PARTNER');
    expect(parsePendingEarnRole(`DRIVER|${t0}`, t0 + PENDING_TTL_MS + 1)).toBeNull();
    expect(parsePendingEarnRole(`DRIVER|${t0 + 5000}`, t0)).toBeNull();           // from the future: clock trouble, ignore
    expect(parsePendingEarnRole('DRIVER', t0)).toBeNull();                         // no timestamp
    expect(parsePendingEarnRole(null)).toBeNull();
  });
  it('the "open documents" flag is read once, and sign-out wipes both', async () => {
    await markOpenDocuments('DELIVERY_PARTNER');
    expect(await takeOpenDocuments()).toBe('DELIVERY_PARTNER');
    expect(await takeOpenDocuments()).toBeNull();
    await setPendingEarnRole('DRIVER'); await markOpenDocuments('DRIVER');
    await clearEarnerSignup();
    expect(await getPendingEarnRole()).toBeNull(); expect(await takeOpenDocuments()).toBeNull();
  });
});

describe('Google client for this phone', () => {
  const g = { webClientId: 'w', androidClientId: 'a', iosClientId: 'i' };
  it('needs the client of the platform it runs on', () => {
    expect(googleIdsFor(g, 'android').usable).toBe(true);
    expect(googleIdsFor({ webClientId: 'w', iosClientId: 'i' }, 'android')).toMatchObject({ usable: false, missing: 'androidClientId' });
    expect(googleIdsFor({ webClientId: 'w', androidClientId: 'a' }, 'ios')).toMatchObject({ usable: false, missing: 'iosClientId' });
    expect(googleIdsFor({ webClientId: 'w' }, 'web').usable).toBe(true);
    expect(googleIdsFor(undefined, 'android').usable).toBe(false);
  });
});
