// backend/src/services/fleetLinkCode.service.js
//
// FLEET CODE: how a fleet owner identifies a driver (or courier) without typing an email.
//
//   1. The driver (approved, not already on a fleet) taps "Join a fleet" in the Driver app and gets a code like  K7QM-4TXD.
//   2. They give it to the fleet owner. The owner enters it in the fleet portal and sees the driver's NAME, PHOTO and last digits of their
//      phone, so they can confirm it is the right person before linking.
//   3. Linking with the code uses it up. A code expires after 48 hours (FLEET_LINK_CODE_TTL_HOURS), is single use, and generating a new one
//      cancels the old one.
//
// Why a code and not a permanent id: linking routes the driver's trip earnings to the fleet (see fleetEarnings.js), so the driver must be
// the one who hands over the means to link them, only when they choose to, and it must stop working. Only an HMAC of the code is stored.
'use strict';

const crypto = require('crypto');
const prisma = require('../lib/prisma');
const { AppError } = require('../middleware/errorHandler');
const fleet = require('./fleet.service');

// No 0/O/1/I/L so a code read aloud or from a screenshot is not misread.
const ALPHABET = 'ABCDEFGHJKMNPQRSTUVWXYZ23456789';
const LENGTH = 8;
const ttlMs = (env = process.env) => {
  const h = Number(env.FLEET_LINK_CODE_TTL_HOURS);
  return (Number.isFinite(h) && h > 0 ? h : 48) * 3600 * 1000;
};

const secret = () => process.env.FLEET_LINK_CODE_SECRET || process.env.JWT_SECRET || 'runserv-fleet-link-code';
const hashOf = (normalised) => crypto.createHmac('sha256', secret()).update(normalised).digest('hex');

/** "k7qm 4txd" / "K7QM-4TXD" -> "K7QM4TXD"; null when it cannot be a code. */
const normalise = (input) => {
  const c = String(input || '').toUpperCase().replace(/[^A-Z0-9]/g, '');
  return c.length === LENGTH && [...c].every((ch) => ALPHABET.includes(ch)) ? c : null;
};
const format = (c) => `${c.slice(0, 4)}-${c.slice(4)}`;
const generate = () => Array.from({ length: LENGTH }, () => ALPHABET[crypto.randomInt(ALPHABET.length)]).join('');

const NOT_FOUND = () => new AppError('That code was not found or has expired. Ask the driver to generate a new one in their Driver app.', 404);

/** Driver or courier side: make a new code (cancelling any unused one). Only an approved driver/courier who is not already on a fleet can. */
const issue = async (userId, now = new Date()) => {
  await fleet.assertDriverApproved(userId);                                   // approved, not rejected, active
  const on = await prisma.fleetDriverAssignment.findFirst({ where: { driverUserId: userId, status: 'ACTIVE' }, select: { id: true } });
  if (on) throw new AppError('You are already linked to a fleet vehicle. Ask your fleet to end that assignment first.', 409);
  await prisma.fleetLinkCode.updateMany({ where: { userId, usedAt: null, expiresAt: { gt: now } }, data: { expiresAt: now } });   // cancel older codes
  for (let attempt = 0; attempt < 5; attempt += 1) {
    const code = generate();
    try {
      const expiresAt = new Date(now.getTime() + ttlMs());
      await prisma.fleetLinkCode.create({ data: { userId, codeHash: hashOf(code), expiresAt } });
      return { code: format(code), expiresAt };
    } catch (e) { if (e && e.code !== 'P2002') throw e; }                      // P2002: the (astronomically rare) duplicate; draw again
  }
  throw new AppError('Could not create a code. Please try again.', 500);
};

const findLive = (codeHash, now) => prisma.fleetLinkCode.findFirst({ where: { codeHash, usedAt: null, expiresAt: { gt: now } } });

/** Fleet side, step 1: who does this code belong to? Shows enough to confirm identity; never the email, full phone or user id. */
const preview = async (input, now = new Date()) => {
  const c = normalise(input);
  if (!c) throw NOT_FOUND();
  const row = await findLive(hashOf(c), now);
  if (!row) throw NOT_FOUND();
  const u = await prisma.user.findUnique({
    where: { id: row.userId },
    select: { firstName: true, lastName: true, profileImage: true, phone: true, isActive: true,
      driverProfile: { select: { vehicleType: true, isApproved: true } }, deliveryProfile: { select: { vehicleType: true, isApproved: true } } },
  });
  const profile = u && (u.driverProfile || u.deliveryProfile);
  if (!u || !u.isActive || !profile || !profile.isApproved) throw NOT_FOUND();
  return {
    kind: u.driverProfile ? 'DRIVER' : 'COURIER',
    firstName: u.firstName, lastName: u.lastName, photoUrl: u.profileImage || null,
    phoneEnding: u.phone ? String(u.phone).slice(-3) : null, driverVehicleType: profile.vehicleType || null, expiresAt: row.expiresAt,
  };
};

/**
 * Fleet side, step 2: use the code. Atomic (two fleets cannot both use it). Returns { id, userId }. If linking then fails, call release(id)
 * so the driver does not have to generate another code for a problem the fleet can fix (e.g. no free vehicle).
 */
const claim = async (input, fleetPartnerId, now = new Date()) => {
  const c = normalise(input);
  if (!c) throw NOT_FOUND();
  const codeHash = hashOf(c);
  const won = await prisma.fleetLinkCode.updateMany({ where: { codeHash, usedAt: null, expiresAt: { gt: now } }, data: { usedAt: now, usedByFleetId: fleetPartnerId } });
  if (won.count !== 1) throw NOT_FOUND();
  const row = await prisma.fleetLinkCode.findFirst({ where: { codeHash }, select: { id: true, userId: true } });
  return row;
};
const release = (id) => prisma.fleetLinkCode.updateMany({ where: { id }, data: { usedAt: null, usedByFleetId: null } });

module.exports = { ALPHABET, LENGTH, normalise, format, generate, hashOf, issue, preview, claim, release, ttlMs };
