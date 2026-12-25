'use strict';
// A person's permanent, unique Runserv ID: RS- + 8 characters (Crockford base32: no I, L, O, U, so it is easy to read out loud).
// Stored on User.publicId with a unique index. Assigned at sign-up, and lazily for older users the first time it is asked for.
// Every function here is failure-tolerant: if the column is not migrated yet it returns null instead of breaking sign-in.
const crypto = require('crypto');
const ALPHABET = '0123456789ABCDEFGHJKMNPQRSTVWXYZ';

const generatePublicId = () => {
  const bytes = crypto.randomBytes(8);
  let out = '';
  for (let i = 0; i < 8; i += 1) out += ALPHABET[bytes[i] % 32];
  return `RS-${out}`;
};

const ensurePublicId = async (prisma, userId) => {
  try {
    const cur = await prisma.user.findUnique({ where: { id: userId }, select: { publicId: true } });
    if (!cur) return null;
    if (cur.publicId) return cur.publicId;
    for (let i = 0; i < 6; i += 1) {
      const candidate = generatePublicId();
      try {
        // Only fills it if still empty, so two requests at once cannot give one person two IDs.
        const r = await prisma.user.updateMany({ where: { id: userId, publicId: null }, data: { publicId: candidate } });
        if (r.count === 1) return candidate;
        const again = await prisma.user.findUnique({ where: { id: userId }, select: { publicId: true } });
        return again?.publicId || null;
      } catch (e) {
        if (e?.code === 'P2002') continue;   // that ID is taken by someone else: draw another
        return null;
      }
    }
  } catch { /* column missing or database hiccup: the app falls back to its old label */ }
  return null;
};

module.exports = { generatePublicId, ensurePublicId, ALPHABET };
