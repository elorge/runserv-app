// backend/src/services/bills/billSettings.service.js
//
// Admin-editable bill settings, stored in the existing SystemSettings table under key "bills.config":
//   { enabled: true|false, fees: { ELECTRICITY: { flat, pct, min, max }, ... }, categories: ['AIRTIME', ...] }
// Whatever is saved here wins; anything not saved falls back to the BILLS_FEE_* / BILLS_CATEGORIES environment values, so the
// system works with no row at all. Reads are cached for a few seconds so a busy catalog does not hit the database each time.
'use strict';
const prisma = require('../../lib/prisma');
const { AppError } = require('../../middleware/errorHandler');
const { CATEGORIES, round2 } = require('./billFees');

const KEY = 'bills.config';
const TTL_MS = 10 * 1000;
let cache = null;
exports.clearCache = () => { cache = null; };

/** { fees?, categories? } as saved, or {} */
exports.getOverrides = async () => {
  if (cache && Date.now() - cache.at < TTL_MS) return cache.value;
  let value = {};
  try {
    const row = await prisma.systemSettings.findUnique({ where: { key: KEY } });
    if (row?.value && typeof row.value === 'object') value = row.value;
  } catch { value = {}; } // a settings read problem must never stop payments: fall back to env defaults
  cache = { at: Date.now(), value };
  return value;
};

const bad = (m) => new AppError(m, 400);
const toNum = (v, label, max) => {
  if (v === '' || v === undefined || v === null) return 0;
  const n = Number(v);
  if (!Number.isFinite(n) || n < 0) throw bad(`${label} must be a number, 0 or more.`);
  if (n > max) throw bad(`${label} is too high (maximum ${max}).`);
  return round2(n);
};

/** Validate one fee rule. Throws a 400 AppError with a human message; returns the clean { flat, pct, min, max }. */
exports.cleanRule = (category, r) => {
  const rule = { flat: toNum(r?.flat, `${category} flat fee`, 100000), pct: toNum(r?.pct, `${category} percentage`, 25), min: toNum(r?.min, `${category} minimum fee`, 100000), max: toNum(r?.max, `${category} maximum fee`, 100000) };
  if (rule.max > 0 && rule.min > rule.max) throw bad(`${category}: the minimum fee cannot be higher than the maximum fee.`);
  return rule;
};

/** Validate and save. `body` = { enabled?: boolean, fees?: {CAT: rule}, categories?: [CAT] }. Only the parts supplied are changed. */
exports.save = async (adminId, body, knownCategories) => {
  const current = await exports.getOverrides();
  const next = { ...current };
  if (body?.fees !== undefined) {
    if (typeof body.fees !== 'object' || body.fees === null) throw bad('Fees must be an object.');
    next.fees = { ...(current.fees || {}) };
    for (const [cat, rule] of Object.entries(body.fees)) {
      if (!CATEGORIES.includes(cat)) throw bad(`Unknown category ${cat}.`);
      next.fees[cat] = exports.cleanRule(cat, rule);
    }
  }
  if (body?.enabled !== undefined) {
    if (typeof body.enabled !== 'boolean') throw bad('The switch must be on or off.');
    next.enabled = body.enabled;
  }
  if (body?.categories !== undefined) {
    if (!Array.isArray(body.categories)) throw bad('Categories must be a list.');
    const list = [...new Set(body.categories.map((c) => String(c).toUpperCase()))];
    const unknown = list.find((c) => !(knownCategories || CATEGORIES).includes(c));
    if (unknown) throw bad(`Unknown category ${unknown}.`);
    next.categories = list;
  }
  await prisma.systemSettings.upsert({
    where: { key: KEY },
    create: { key: KEY, value: next, category: 'bills', description: 'Bill payments: service fees and enabled categories', updatedBy: adminId },
    update: { value: next, updatedBy: adminId },
  });
  exports.clearCache();
  return next;
};
