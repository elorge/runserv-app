// backend/src/services/pin.service.js
//
// Two PINs per person, kept apart on purpose:
//   LOGIN PIN        6 digits  unlocks the app and signs in on a phone that has already been used with the password
//   TRANSACTION PIN  4 digits  approves money leaving the wallet (transfer, withdrawal, bill payment)
// Email + password sign-in is untouched and always works.
//
// Safety: the PIN is never stored. We keep bcrypt(HMAC-SHA256(secret, userId:pin)), so a leaked database alone cannot be brute-forced
// (the secret is needed) and two people with the same PIN have different hashes. Every check happens here on the server, with a lockout:
// MAX_FAILS wrong tries lock that PIN for LOCK_MINUTES. Setting or changing a PIN needs proof it is really the owner: the current PIN,
// the account password, or a code emailed to the owner. A PIN change never needs the app to be trusted with the old hash.
'use strict';
const crypto = require('crypto');
const bcrypt = require('bcryptjs');
const prisma = require('../lib/prisma');
const { AppError } = require('../middleware/errorHandler');

const KINDS = { login: { len: 6, p: 'loginPin', label: 'login PIN' }, transaction: { len: 4, p: 'txnPin', label: 'transaction PIN' } };
const MAX_FAILS = 5;
const LOCK_MINUTES = 30;

const coded = (message, status, code, details) => { const e = new AppError(message, status); e.code = code; if (details) e.details = details; return e; };

const kindOf = (kind) => {
  const k = KINDS[kind];
  if (!k) throw new AppError('Unknown PIN type.', 400);
  return k;
};

const secret = () => process.env.PIN_SECRET || process.env.JWT_SECRET || 'dev-only-pin-secret';
const digest = (userId, pin) => crypto.createHmac('sha256', secret()).update(`${userId}:${pin}`).digest('hex');
const hashPin = (userId, pin) => bcrypt.hash(digest(userId, pin), 10);
const matches = (userId, pin, hash) => bcrypt.compare(digest(userId, pin), hash);

/** The transaction PIN is enforced only while TXN_PIN_REQUIRED=true, so old app builds keep working until you switch it on. */
const txnPinRequired = () => String(process.env.TXN_PIN_REQUIRED || 'false').toLowerCase() === 'true';

const COMMON = new Set(['1234', '4321', '2580', '0852', '1122', '1212', '2000', '2001', '1004', '1010', '6969', '4200',
  '123456', '654321', '121212', '112233', '123123', '111222', '123321', '159753', '147258', '789456', '000123', '102030', '696969']);

/** A PIN must be exactly the right number of digits and not guessable (1111, 1234, 4321, 121212, its own phone's last digits…). */
const validatePin = (pin, kind, user = {}) => {
  const { len, label } = kindOf(kind);
  const s = String(pin ?? '');
  if (!new RegExp(`^\\d{${len}}$`).test(s)) throw coded(`Your ${label} must be exactly ${len} digits.`, 400, 'PIN_INVALID_FORMAT');
  const d = s.split('').map(Number);
  const same = d.every((x) => x === d[0]);
  const up = d.every((x, i) => i === 0 || x === d[i - 1] + 1);
  const down = d.every((x, i) => i === 0 || x === d[i - 1] - 1);
  const repeatPair = len === 4 ? s.slice(0, 2) === s.slice(2) : (s.slice(0, 3) === s.slice(3) || s.slice(0, 2) === s.slice(2, 4) && s.slice(2, 4) === s.slice(4));
  const phoneDigits = String(user.phone || '').replace(/\D/g, '');
  if (same || up || down || repeatPair || COMMON.has(s) || (phoneDigits && phoneDigits.endsWith(s))) {
    throw coded('That PIN is too easy to guess. Choose one that is not a repeat, a sequence or part of your phone number.', 400, 'PIN_TOO_WEAK');
  }
};

const rowOf = (userId) => prisma.userPin.findUnique({ where: { userId } });

const status = async (userId) => {
  const r = await rowOf(userId);
  const now = Date.now();
  const lockOf = (t) => (t && new Date(t).getTime() > now ? new Date(t).toISOString() : null);
  return {
    hasLoginPin: !!r?.loginPinHash,
    hasTransactionPin: !!r?.txnPinHash,
    transactionPinRequired: txnPinRequired(),
    loginPinLockedUntil: lockOf(r?.loginPinLockedUntil),
    transactionPinLockedUntil: lockOf(r?.txnPinLockedUntil),
  };
};

/** Check a PIN with the lockout rules. Resolves true; otherwise throws PIN_NOT_SET (400), PIN_LOCKED (423) or PIN_WRONG (401, with attemptsLeft). */
const verify = async (userId, kind, pin) => {
  const { p, label } = kindOf(kind);
  const r = await rowOf(userId);
  const hash = r?.[`${p}Hash`];
  if (!hash) throw coded(`You have not set a ${label} yet.`, 400, 'PIN_NOT_SET');
  const lockedUntil = r[`${p}LockedUntil`];
  if (lockedUntil && new Date(lockedUntil).getTime() > Date.now()) {
    const mins = Math.max(1, Math.ceil((new Date(lockedUntil).getTime() - Date.now()) / 60000));
    throw coded(`Too many wrong attempts. Try again in ${mins} minute${mins === 1 ? '' : 's'}, or reset your ${label} with your password.`, 423, 'PIN_LOCKED', { lockedUntil: new Date(lockedUntil).toISOString() });
  }
  if (!/^\d{4,6}$/.test(String(pin ?? '')) || !(await matches(userId, String(pin), hash))) {
    const failed = (r[`${p}Failed`] || 0) + 1;
    if (failed >= MAX_FAILS) {
      await prisma.userPin.update({ where: { userId }, data: { [`${p}Failed`]: 0, [`${p}LockedUntil`]: new Date(Date.now() + LOCK_MINUTES * 60000) } });
      throw coded(`Too many wrong attempts. Your ${label} is locked for ${LOCK_MINUTES} minutes.`, 423, 'PIN_LOCKED', { lockedUntil: new Date(Date.now() + LOCK_MINUTES * 60000).toISOString() });
    }
    await prisma.userPin.update({ where: { userId }, data: { [`${p}Failed`]: failed } });
    throw coded(`Wrong PIN. ${MAX_FAILS - failed} attempt${MAX_FAILS - failed === 1 ? '' : 's'} left.`, 401, 'PIN_WRONG', { attemptsLeft: MAX_FAILS - failed });
  }
  if (r[`${p}Failed`] || r[`${p}LockedUntil`]) await prisma.userPin.update({ where: { userId }, data: { [`${p}Failed`]: 0, [`${p}LockedUntil`]: null } });
  return true;
};

/** Proof that the person is the account owner: the account password (password accounts), a code emailed to them, or the current PIN. */
const verifyProof = async (user, kind, proof = {}) => {
  if (proof.currentPin) { await verify(user.id, kind, proof.currentPin); return 'pin'; }
  if (proof.password) {
    if (user.authProvider !== 'PASSWORD') throw coded('This account signs in with Google. Use the code we email you instead.', 400, 'PIN_PROOF_REQUIRED');
    if (!(await bcrypt.compare(String(proof.password), user.password))) throw coded('That password is not correct.', 401, 'PIN_PROOF_INVALID');
    return 'password';
  }
  if (proof.otp?.tempToken && proof.otp?.code) {
    const { verifyOtp } = require('./otp.service');
    const r = await verifyOtp(String(proof.otp.tempToken), String(proof.otp.code));
    if (!r.valid || r.userId !== user.id) throw coded(r.reason || 'That code is not valid.', 401, 'PIN_PROOF_INVALID');
    return 'otp';
  }
  throw coded('Confirm it is you with your password or the code we email you.', 400, 'PIN_PROOF_REQUIRED');
};

/** Email the owner a one-time code to approve setting or resetting a PIN. Returns the tempToken the app sends back with the code. */
const requestOtp = async (user) => {
  const { createOtp, sendOtp } = require('./otp.service');
  const { code, tempToken } = await createOtp(user.id, 'PIN_CHANGE');
  await sendOtp(user, code, 'EMAIL');
  return { tempToken };
};

const setPin = async (user, kind, pin, proof) => {
  const { p, label } = kindOf(kind);
  validatePin(pin, kind, user);
  const existing = await rowOf(user.id);
  // Changing a PIN you already have: the old PIN, password or emailed code all count. First time: password or emailed code.
  if (!existing?.[`${p}Hash`] && proof?.currentPin) throw coded('Confirm it is you with your password or the code we email you.', 400, 'PIN_PROOF_REQUIRED');
  await verifyProof(user, kind, proof);
  // The two PINs must differ: the login PIN is sometimes seen on screen, the transaction PIN guards the money.
  const otherKind = kind === 'login' ? 'transaction' : 'login';
  const op = KINDS[otherKind].p;
  const otherHash = existing?.[`${op}Hash`];
  if (otherHash && String(pin).length === KINDS[otherKind].len && await matches(user.id, String(pin), otherHash)) {
    throw coded(`Your ${label} must be different from your ${KINDS[otherKind].label}.`, 400, 'PIN_SAME_AS_OTHER');
  }
  const hash = await hashPin(user.id, String(pin));
  const data = { [`${p}Hash`]: hash, [`${p}SetAt`]: new Date(), [`${p}Failed`]: 0, [`${p}LockedUntil`]: null };
  await prisma.userPin.upsert({ where: { userId: user.id }, create: { userId: user.id, ...data }, update: data });
  return status(user.id);
};

const removePin = async (user, kind, proof) => {
  const { p } = kindOf(kind);
  await verifyProof(user, kind, proof);
  await prisma.userPin.updateMany({ where: { userId: user.id }, data: { [`${p}Hash`]: null, [`${p}SetAt`]: null, [`${p}Failed`]: 0, [`${p}LockedUntil`]: null } });
  return status(user.id);
};

module.exports = { status, verify, verifyProof, requestOtp, setPin, removePin, validatePin, txnPinRequired, KINDS, MAX_FAILS, LOCK_MINUTES, _internals: { digest } };
