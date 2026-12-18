// backend/src/services/featureSettings.js
//
// Small admin-editable settings store on the existing SystemSettings table, one row per feature (e.g. "radar.config", "chat.config").
// Reads are cached for a few seconds. A settings read problem NEVER breaks the feature: callers fall back to their defaults.
'use strict';
const prisma = require('../lib/prisma');

const TTL_MS = 10 * 1000;
const cache = new Map();

exports.clearCache = (key) => (key ? cache.delete(key) : cache.clear());

/** The saved object for `key`, or {} */
exports.read = async (key) => {
  const hit = cache.get(key);
  if (hit && Date.now() - hit.at < TTL_MS) return hit.value;
  let value = {};
  try {
    const row = await prisma.systemSettings.findUnique({ where: { key } });
    if (row?.value && typeof row.value === 'object') value = row.value;
  } catch { value = {}; }
  cache.set(key, { at: Date.now(), value });
  return value;
};

/** Merge `patch` into the saved object and store it. */
exports.write = async (key, adminId, patch, { category, description }) => {
  const next = { ...(await exports.read(key)), ...patch };
  await prisma.systemSettings.upsert({
    where: { key },
    create: { key, value: next, category, description, updatedBy: adminId },
    update: { value: next, updatedBy: adminId },
  });
  exports.clearCache(key);
  return next;
};

/** Clamp a number into [min, max]; anything unusable becomes `fallback`. */
exports.clampNum = (v, min, max, fallback) => {
  const n = Number(v);
  return Number.isFinite(n) ? Math.min(max, Math.max(min, n)) : fallback;
};
