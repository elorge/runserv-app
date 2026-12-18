// backend/src/services/bills/bills.service.js
//
// Airtime, data, electricity, cable TV ... paid from the wallet. Provider-neutral: the app only ever sees categories, billers
// ("MTN", "Ikeja Electric"), items ("1GB / 30 days") and orders. WHICH company fulfils a bill lives in one adapter
// (flutterwaveBills.adapter.js); a second provider is a sibling adapter plus one line in ADAPTERS.
//
// Money safety (the order matters):
//   1. The order row and the wallet debit are written in ONE database transaction. Either both exist or neither does.
//   2. Only then is the provider called. A DEFINITE refusal (4xx, "error" body) refunds at once, atomically.
//   3. An UNCERTAIN outcome (timeout, 5xx, network) is never refunded blindly: the order stays PROCESSING and is reconciled by
//      asking the provider for the order's status (on demand, and by reconcile.job.js). Only a provider that says "failed", or
//      that has had no record of the order for STALE_NOT_FOUND_MIN minutes, triggers the refund.
//   4. Every settlement is a conditional UPDATE ("PROCESSING -> X"), so two requests / the job racing each other can never
//      complete or refund the same order twice.
//   5. The same Idempotency-Key (per user) always returns the same order, whatever the retry timing.
// Bills spend only WITHDRAWABLE money - never the onboarding bonus that is reserved for accepting jobs.
'use strict';
const prisma = require('../../lib/prisma');
const { AppError } = require('../../middleware/errorHandler');
const { debitWallet, creditWallet } = require('../walletOps');
const { getCountryByCode } = require('../country.service');
const { getWithdrawableBalance } = require('../../utils/walletHelpers');
const { isWholeUnitCurrency } = require('../../utils/currency');
const providerConfig = require('../payments/providerConfig.service');
const flutterwave = require('./flutterwaveBills.adapter');
const billFees = require('./billFees');
const settings = require('./billSettings.service');

const ADAPTERS = { flutterwave };
const PROVIDER = 'flutterwave';
const adapter = () => ADAPTERS[PROVIDER];

const KNOWN = ['AIRTIME', 'DATA', 'ELECTRICITY', 'CABLE_TV', 'INTERNET', 'EDUCATION'];
const DEFAULT_ENABLED = ['AIRTIME', 'DATA', 'ELECTRICITY', 'CABLE_TV'];
const SUPPORTED_COUNTRIES = ['NG', 'GH', 'KE', 'ZM'];
const CODE_RE = /^[A-Za-z0-9_-]{1,40}$/;
const CUSTOMER_RE = /^[A-Za-z0-9+\-]{4,30}$/;
const KEY_RE = /^[A-Za-z0-9_.:-]{8,100}$/;
const STALE_NOT_FOUND_MIN = Number(process.env.BILLS_STALE_NOT_FOUND_MIN) || 60;
const CACHE_TTL_MS = 10 * 60 * 1000;

const minAmount = () => Number(process.env.BILLS_MIN_AMOUNT) || 50;
const maxAmount = () => Number(process.env.BILLS_MAX_AMOUNT) || 100000;

const err = (message, statusCode = 400, code) => { const e = new AppError(message, statusCode); if (code) e.code = code; return e; };
const round2 = (n) => Math.round(Number(n) * 100) / 100;

// ── availability ─────────────────────────────────────────────────────────────
/**
 * The master switch. It moves real money, so it is OFF until someone turns it on:
 *   1. BILLS_ENABLED=false on the server is a hard lock: nothing in the admin panel can turn bills on.
 *   2. Otherwise what an admin saved in the panel (Live / Off) decides.
 *   3. Never saved: BILLS_ENABLED=true means live, anything else means off.
 * Either way the provider must have credentials.
 */
const envLocked = () => String(process.env.BILLS_ENABLED).trim().toLowerCase() === 'false';
const isEnabled = async () => {
  if (envLocked() || !adapter().isConfigured()) return false;
  const saved = (await settings.getOverrides()).enabled;
  return typeof saved === 'boolean' ? saved : String(process.env.BILLS_ENABLED).trim().toLowerCase() === 'true';
};
/** Categories on offer: what an admin saved wins, then BILLS_CATEGORIES, then the defaults. */
const enabledCategories = async () => {
  const saved = (await settings.getOverrides()).categories;
  const raw = process.env.BILLS_CATEGORIES;
  const wanted = Array.isArray(saved) ? saved : raw ? raw.split(',').map((s) => s.trim().toUpperCase()) : DEFAULT_ENABLED;
  return KNOWN.filter((c) => wanted.includes(c) && adapter().supportsCategory(c));
};
/** Fee rules: per category, what an admin saved wins over BILLS_FEE_<CATEGORY>. */
const feeRules = async () => ({ ...billFees.rules(), ...((await settings.getOverrides()).fees || {}) });

const userContext = async (user) => {
  const countryCode = String(user?.countryCode || 'NG').toUpperCase();
  if (!SUPPORTED_COUNTRIES.includes(countryCode)) throw err('Bill payments are not available in your country yet.', 404, 'BILLS_UNAVAILABLE');
  const country = await getCountryByCode(countryCode);
  return { countryCode, currency: country.currencyCode };
};

const requireAvailable = async (user, category) => {
  if (!(await isEnabled())) throw err('Bill payments are not available yet.', 404, 'BILLS_UNAVAILABLE');
  const ctx = await userContext(user);
  if (category !== undefined) {
    if (!KNOWN.includes(category) || !(await enabledCategories()).includes(category)) throw err('That service is not available right now.', 404, 'CATEGORY_UNAVAILABLE');
  }
  try { await providerConfig.assertNotKilled(ctx.countryCode, PROVIDER); }
  catch { throw err('Bill payments are temporarily unavailable. Please try again later.', 503, 'BILLS_PAUSED'); }
  return ctx;
};

// ── tiny TTL cache (catalog calls are slow and rarely change) ────────────────
const cache = new Map();
const cached = async (key, load) => {
  const hit = cache.get(key);
  if (hit && Date.now() - hit.at < CACHE_TTL_MS) return hit.value;
  const value = await load();
  cache.set(key, { at: Date.now(), value });
  return value;
};
exports._clearCache = () => cache.clear();

// ── catalog ──────────────────────────────────────────────────────────────────
exports.getCatalog = async (user) => {
  await requireAvailable(user);
  const all = await feeRules();
  const cats = await enabledCategories();
  const fees = Object.fromEntries(cats.map((c) => [c, all[c]]));
  return { categories: cats, limits: { min: minAmount(), max: maxAmount() }, fees };
};

/** Providers inside a category: networks, electricity companies, TV operators. */
exports.getBillers = async (user, category) => {
  const { countryCode } = await requireAvailable(user, category);
  const billers = await cached(`b:${countryCode}:${category}`, () => adapter().listBillers(category, countryCode));
  return billers.map((b) => ({ id: b.code, name: b.name, logo: b.logo }));
};

const loadItems = (billerCode) => cached(`i:${billerCode}`, () => adapter().listItems(billerCode));
const itemId = (billerCode, code) => `${billerCode}~${code}`;

/** Options inside one biller: data bundles, TV bouquets, or a single "any amount" airtime item. */
exports.getItems = async (user, category, billerCode) => {
  const { countryCode } = await requireAvailable(user, category);
  if (!CODE_RE.test(String(billerCode))) throw err('Unknown provider.', 404);
  await assertBillerInCategory(category, billerCode, countryCode);
  const items = await loadItems(billerCode);
  return items.map((i) => ({
    id: itemId(billerCode, i.code), name: i.name, amount: i.amount > 0 ? i.amount : null, fixedAmount: i.amount > 0,
    fee: i.fee, labelName: i.labelName, resolvable: i.resolvable, validity: i.validity,
  }));
};

const assertBillerInCategory = async (category, billerCode, countryCode) => {
  const billers = await cached(`b:${countryCode}:${category}`, () => adapter().listBillers(category, countryCode));
  if (!billers.some((b) => b.code === billerCode)) throw err('That provider is not available for this service.', 404);
  return billers.find((b) => b.code === billerCode);
};

const parseItemId = (id) => {
  const [billerCode, itemCode, extra] = String(id || '').split('~');
  if (extra !== undefined || !CODE_RE.test(billerCode || '') || !CODE_RE.test(itemCode || '')) throw err('Choose a valid option.', 400);
  return { billerCode, itemCode };
};

/** Server-side truth about an item - the client's price is never trusted. */
const resolveItem = async (category, id, countryCode) => {
  const { billerCode, itemCode } = parseItemId(id);
  const biller = await assertBillerInCategory(category, billerCode, countryCode);
  const item = (await loadItems(billerCode)).find((i) => i.code === itemCode);
  if (!item) throw err('That option is no longer available.', 404);
  return { biller, item, billerCode, itemCode };
};

const cleanCustomer = (v) => {
  const c = String(v ?? '').replace(/[\s]/g, '');
  if (!CUSTOMER_RE.test(c)) throw err('Check the number you entered.', 400);
  return c;
};

exports.validateCustomer = async (user, { category, itemId: id, customerRef }) => {
  const { countryCode } = await requireAvailable(user, category);
  const customer = cleanCustomer(customerRef);
  const { item, billerCode, itemCode } = await resolveItem(category, id, countryCode);
  if (!item.resolvable) return { customerName: null, verified: false };
  const v = await adapter().validate({ itemCode, billerCode, customer });
  return { customerName: v.customerName, address: v.address, minimum: v.minimum, maximum: v.maximum, fee: v.fee, verified: true };
};

// ── orders ───────────────────────────────────────────────────────────────────
const publicStatus = (s) => (s === 'COMPLETED' ? 'COMPLETED' : s === 'FAILED' ? 'FAILED' : 'PENDING');
const mask = (c) => (c.length <= 6 ? c : `${c.slice(0, 3)}••••${c.slice(-3)}`);
const toPublic = (o) => ({
  orderId: o.id, status: publicStatus(o.status), category: o.category, amount: Number(o.amount), fee: Number(o.fee || 0), total: billFees.round2(Number(o.amount) + Number(o.fee || 0)), currency: o.currency,
  reference: o.reference, customerRef: mask(o.customerRef), label: o.label, token: o.status === 'COMPLETED' ? o.token : null,
  message: o.status === 'FAILED' ? (o.failureReason || 'The payment could not be completed. Your money was returned to your wallet.') : null,
  createdAt: o.createdAt,
});

const LABELS = { AIRTIME: 'Airtime', DATA: 'Data', ELECTRICITY: 'Electricity', CABLE_TV: 'Cable TV', INTERNET: 'Internet', EDUCATION: 'Education' };

/**
 * Pay a bill from the wallet. `idempotencyKey` comes from the client's Idempotency-Key header and makes a retried tap safe.
 */
exports.pay = async (user, { category, itemId: id, customerRef, amount, expectedTotal }, idempotencyKey) => {
  if (!KEY_RE.test(String(idempotencyKey || ''))) throw err('Missing or invalid Idempotency-Key.', 400, 'IDEMPOTENCY_KEY_REQUIRED');
  const ctx = await requireAvailable(user, category);
  const customer = cleanCustomer(customerRef);
  const { biller, item, billerCode, itemCode } = await resolveItem(category, id, ctx.countryCode);

  // Amount: a fixed-price item must be paid at exactly its price; a variable one within the limits.
  let value = Number(amount);
  if (item.amount > 0) value = item.amount;
  if (!Number.isFinite(value) || value <= 0) throw err('Enter a valid amount.', 400);
  value = isWholeUnitCurrency(ctx.currency) ? Math.round(value) : round2(value);
  if (item.amount <= 0 && (value < minAmount() || value > maxAmount())) {
    throw err(`Amount must be between ${minAmount()} and ${maxAmount()}.`, 400, 'AMOUNT_OUT_OF_RANGE');
  }

  // Your service fee, decided here and nowhere else. The customer must have seen this exact total.
  const fee = billFees.feeFor((await feeRules())[category], value);
  const total = billFees.round2(value + fee);
  if (expectedTotal !== undefined && expectedTotal !== null && Math.abs(Number(expectedTotal) - total) > 0.009) {
    throw err('The price changed. Please review the total and try again.', 409, 'PRICE_CHANGED');
  }

  // Replay: the same key returns the same order (and refuses a different request under that key).
  const same = (o) => o.category === category && o.billerCode === billerCode && o.itemCode === itemCode && o.customerRef === customer && Number(o.amount) === value && Number(o.fee || 0) === fee;
  const replay = async () => {
    const existing = await prisma.billOrder.findUnique({ where: { userId_idempotencyKey: { userId: user.id, idempotencyKey } } });
    if (!existing) return null;
    if (!same(existing)) throw err('This Idempotency-Key was already used for a different payment.', 409, 'IDEMPOTENCY_KEY_REUSED');
    return toPublic(existing);
  };
  const again = await replay();
  if (again) return again;

  const wallet = await prisma.wallet.findUnique({ where: { userId: user.id } });
  if (!wallet) throw err('Wallet not found.', 404);
  if (wallet.currency !== ctx.currency) throw err('Your wallet currency does not match this service.', 409, 'WALLET_CURRENCY_MISMATCH');
  const spendable = await getWithdrawableBalance({ id: wallet.id, balance: Number(wallet.balance) });
  if (spendable < total) throw err('Insufficient wallet balance', 400, 'INSUFFICIENT_FUNDS');

  const label = `${LABELS[category]} · ${biller.name}${item.name && item.name !== biller.name && category !== 'AIRTIME' ? ` · ${item.name}` : ''}`.slice(0, 120);

  // 1. order + wallet debit, atomically
  let order;
  try {
    order = await prisma.$transaction(async (tx) => {
      const o = await tx.billOrder.create({
        data: {
          userId: user.id, walletId: wallet.id, category, billerCode, itemCode, customerRef: customer, amount: value, fee, currency: ctx.currency,
          country: ctx.countryCode, status: 'PENDING', provider: PROVIDER, idempotencyKey, label,
          reference: `RS-BILL-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 8)}`.toUpperCase(),
        },
      });
      await debitWallet(tx, { id: wallet.id }, total, { currency: wallet.currency, refType: 'BILL_PAYMENT', refId: o.id, actor: user.id, memo: label, idempotencyKey: `BILL:${o.id}` });
      await tx.walletTransaction.create({ data: { walletId: wallet.id, type: 'DEBIT', amount: total, description: label, status: 'PENDING', reference: `BILL-${o.id}`, provider: 'bills' } });
      return o;
    });
  } catch (e) {
    if (e?.code === 'P2002') { const r = await replay(); if (r) return r; } // lost a race with the same key
    throw e;
  }

  // 2. the provider
  try {
    const r = await adapter().pay({ billerCode, itemCode, customer, amount: value, reference: order.reference, country: ctx.countryCode });
    order = await prisma.billOrder.update({ where: { id: order.id }, data: { status: 'PROCESSING', ...(r.token ? { token: r.token } : {}) } });
  } catch (e) {
    if (e?.definite) {
      await settleFailed(order.id, e.message);
      return toPublic(await prisma.billOrder.findUnique({ where: { id: order.id } }));
    }
    // outcome unknown: keep it open, reconcile by status
    order = await prisma.billOrder.update({ where: { id: order.id }, data: { status: 'PROCESSING' } });
  }

  // 3. many providers settle instantly - ask once so the customer usually sees the final answer straight away
  order = await exports.reconcile(order.id).catch(() => order);
  return toPublic(order);
};

/** PROCESSING -> FAILED + refund, atomically. Returns false when someone else already settled it. */
const settleFailed = async (orderId, reason) => {
  return prisma.$transaction(async (tx) => {
    const c = await tx.billOrder.updateMany({ where: { id: orderId, status: { in: ['PENDING', 'PROCESSING'] } }, data: { status: 'FAILED', failureReason: reason ? String(reason).slice(0, 300) : null } });
    if (c.count !== 1) return false;
    const o = await tx.billOrder.findUnique({ where: { id: orderId } });
    await creditWallet(tx, { id: o.walletId }, billFees.round2(Number(o.amount) + Number(o.fee || 0)), { currency: o.currency, refType: 'BILL_REFUND', refId: o.id, actor: o.userId, memo: `Refund: ${o.label || 'bill payment'}`, idempotencyKey: `BILLREFUND:${o.id}` });
    await tx.walletTransaction.updateMany({ where: { reference: `BILL-${o.id}` }, data: { status: 'FAILED' } });
    await tx.walletTransaction.create({ data: { walletId: o.walletId, type: 'REFUND', amount: billFees.round2(Number(o.amount) + Number(o.fee || 0)), description: `Refund: ${o.label || 'bill payment'}`, status: 'COMPLETED', reference: `BILLREFUND-${o.id}`, provider: 'bills' } });
    return true;
  });
};

/** PROCESSING -> COMPLETED. */
const settleCompleted = async (orderId, token) => {
  const c = await prisma.billOrder.updateMany({ where: { id: orderId, status: { in: ['PENDING', 'PROCESSING'] } }, data: { status: 'COMPLETED', ...(token ? { token } : {}) } });
  if (c.count === 1) await prisma.walletTransaction.updateMany({ where: { reference: `BILL-${orderId}` }, data: { status: 'COMPLETED' } });
  return c.count === 1;
};

/**
 * Ask the provider what happened to an open order and settle it accordingly. Safe to call any number of times, from anywhere.
 * Returns the (possibly updated) order row.
 */
exports.reconcile = async (orderId) => {
  const order = await prisma.billOrder.findUnique({ where: { id: orderId } });
  if (!order || !['PENDING', 'PROCESSING'].includes(order.status)) return order;
  let s;
  try { s = await ADAPTERS[order.provider].status(order.reference); }
  catch { return order; } // provider unreachable: leave it open
  if (s.state === 'COMPLETED') await settleCompleted(order.id, s.token);
  else if (s.state === 'FAILED') await settleFailed(order.id, s.message);
  else if (s.state === 'NOT_FOUND') {
    const ageMin = (Date.now() - new Date(order.createdAt).getTime()) / 60000;
    if (ageMin >= STALE_NOT_FOUND_MIN) await settleFailed(order.id, 'The provider did not receive this payment.');
  }
  return prisma.billOrder.findUnique({ where: { id: order.id } });
};

/** For the customer: their own order, refreshing an open one first. */
exports.getOrder = async (user, orderId) => {
  let o = await prisma.billOrder.findUnique({ where: { id: String(orderId) } });
  if (!o || o.userId !== user.id) throw err('Order not found.', 404);
  if (['PENDING', 'PROCESSING'].includes(o.status)) o = await exports.reconcile(o.id);
  return toPublic(o);
};

/** For the job: open orders older than `minAgeSec`. */
exports.reconcileOpen = async ({ minAgeSec = 60, limit = 25 } = {}) => {
  const cutoff = new Date(Date.now() - minAgeSec * 1000);
  const open = await prisma.billOrder.findMany({ where: { status: { in: ['PENDING', 'PROCESSING'] }, updatedAt: { lt: cutoff } }, orderBy: { updatedAt: 'asc' }, take: limit, select: { id: true } });
  let settled = 0;
  for (const { id } of open) {
    const after = await exports.reconcile(id).catch(() => null);
    if (after && !['PENDING', 'PROCESSING'].includes(after.status)) settled += 1;
  }
  return { checked: open.length, settled };
};

/** Admin: the current settings as the admin page shows them. */
exports.adminSettings = async () => {
  const [cats, rules] = [await enabledCategories(), await feeRules()];
  return {
    enabled: await isEnabled(),               // live right now (switch on, not locked, provider has credentials)
    switchedOn: await switchSetting(),        // what the admin switch says, even if something else is blocking it
    envLocked: envLocked(),                   // BILLS_ENABLED=false on the server: the switch cannot turn bills on
    providerConfigured: adapter().isConfigured(),
    limits: { min: minAmount(), max: maxAmount() },
    categories: KNOWN.map((id) => ({ id, enabled: cats.includes(id), supported: adapter().supportsCategory(id), fee: rules[id] })),
  };
};
const switchSetting = async () => {
  const saved = (await settings.getOverrides()).enabled;
  return typeof saved === 'boolean' ? saved : String(process.env.BILLS_ENABLED).trim().toLowerCase() === 'true';
};
exports.saveSettings = async (adminId, body) => {
  if (body?.enabled === true) {
    if (envLocked()) throw err('Bill payments are locked off on the server (BILLS_ENABLED=false). Remove that setting first.', 400);
    if (!adapter().isConfigured()) throw err('The payment provider is not set up on the server yet, so bills cannot go live.', 400);
  }
  await settings.save(adminId, body, KNOWN);
  if (typeof body?.enabled === 'boolean') console.warn(`[bills] master switch set to ${body.enabled ? 'LIVE' : 'OFF'} by admin ${adminId}`);
  return exports.adminSettings();
};

/** Admin: what bills earned. Fees only count for COMPLETED orders (a failed order is refunded in full, fee included). */
exports.earningsSummary = async ({ since } = {}) => {
  const from = since ? new Date(since) : new Date(Date.now() - 30 * 864e5);
  const rows = await prisma.billOrder.groupBy({
    by: ['category', 'status'], where: { createdAt: { gte: from } }, _sum: { amount: true, fee: true }, _count: { _all: true },
  });
  const byCategory = {};
  let volume = 0; let fees = 0; let completed = 0; let open = 0; let failed = 0;
  rows.forEach((r) => {
    const c = (byCategory[r.category] ||= { category: r.category, orders: 0, volume: 0, fees: 0 });
    const n = r._count?._all ?? 0;
    if (r.status === 'COMPLETED') { c.orders += n; c.volume += Number(r._sum.amount || 0); c.fees += Number(r._sum.fee || 0); volume += Number(r._sum.amount || 0); fees += Number(r._sum.fee || 0); completed += n; }
    else if (r.status === 'FAILED') failed += n;
    else open += n;
  });
  return { since: from, completed, failed, open, volume: billFees.round2(volume), fees: billFees.round2(fees), byCategory: Object.values(byCategory).map((c) => ({ ...c, volume: billFees.round2(c.volume), fees: billFees.round2(c.fees) })) };
};

exports._internals = { toPublic, parseItemId, cleanCustomer, settleFailed };
