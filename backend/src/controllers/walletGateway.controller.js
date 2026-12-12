// backend/src/controllers/walletGateway.controller.js
//
// Provider-neutral wallet endpoints.
//
//   POST /api/wallet/topup/start     { amount, method? }  -> { checkoutUrl, reference, amount, method, limits }
//        `method` is optional: 'CARD' (any card/bank/USSD rail), 'ORANGE_MONEY', or a legacy credit-method id. Omit it and
//        the country's own ranking decides. `method` in the answer is the internal credit-method id the booking APIs still
//        record against a ride; the app stores it but never displays it.
//   POST /api/wallet/topup/confirm   { reference }  -> { status: 'COMPLETED' | 'PENDING' | 'FAILED', wallet? }
//   GET  /api/wallet/summary?monthStart=ISO&weekStart=ISO
//                                                   -> { month: { in, out }, week: [{ amount, createdAt }] }
//
// The app calls these and nothing else. WHICH company carries a payment is decided here, per country, from the
// country's ranked credit methods (primary provider first). If a rail is switched off (the provider kill-switch answers
// 503) or answers with something unusable (502) the next rail is tried, so an outage at one provider costs the customer
// nothing. Adding a provider = one entry in RAILS below; routes, app and screens stay as they are.
//
// This file deliberately delegates to the existing per-provider handlers in wallet.controller.js instead of
// re-implementing them: limits, kill-switch checks, ownership checks and idempotent crediting live in exactly one place.
const prisma = require('../lib/prisma');
const { AppError } = require('../middleware/errorHandler');
const wallet = require('./wallet.controller');
const { getPaymentConfigForUser } = require('../services/country.service');
const { ensureWallet } = require('../utils/walletHelpers');
const { isWholeUnitCurrency } = require('../utils/currency');

/**
 * Run a legacy (req, res) handler and capture what it would have sent, so it can be reused without an HTTP round trip.
 * The handler sees the same req (same user, same headers) with the body swapped for ours.
 */
const run = async (handler, req, body) => {
  const out = { statusCode: 200, body: undefined };
  const res = {
    status(code) { out.statusCode = code; return this; },
    json(b) { out.body = b; return this; },
    sendStatus(code) { out.statusCode = code; return this; },
  };
  const scoped = Object.create(req);
  scoped.body = body;
  await handler(scoped, res);
  return out;
};

/**
 * One entry per payment rail the platform can drive. `method` is the country credit method that enables it,
 * `provider` is what its pending transactions are stamped with.
 */
const RAILS = {
  PAYSTACK: {
    provider: 'paystack',
    start:    (req, body) => run(wallet.initializeTopUp, req, body),
    normalize: (d) => ({ checkoutUrl: d.authorizationUrl, reference: d.reference }),
    verify:   (req, reference) => run(wallet.verifyPaystackTopup, req, { reference }),
  },
  FLUTTERWAVE: {
    provider: 'flutterwave',
    start:    (req, body) => run(wallet.flutterwaveTopup, req, body),
    normalize: (d) => ({ checkoutUrl: d.paymentLink, reference: d.txRef }),
    // Accepts our own tx_ref as well as Flutterwave's numeric id.
    verify:   (req, reference) => run(wallet.verifyFlutterwaveTopup, req, { transactionId: reference }),
  },
  ORANGE_MONEY: {
    provider: 'orange',
    start:    (req, body) => run(wallet.orangeTopup, req, body),
    normalize: (d) => ({ checkoutUrl: d.paymentUrl, reference: d.orderId }),
    verify:   (req, reference) => run(wallet.verifyOrangeTopup, req, { orderId: reference }),
  },
};

const FAILOVER_CODES = new Set([502, 503]);

// What the customer actually chooses between: "card / bank / USSD" (whichever processor the country uses) or a named
// mobile-money wallet. Processors are interchangeable to the customer, so they share one choice.
const CARD_RAILS = ['PAYSTACK', 'FLUTTERWAVE'];
const narrow = (methods, wanted) => {
  if (!wanted) return methods;
  const w = String(wanted).toUpperCase();
  if (w === 'CARD' || CARD_RAILS.includes(w)) return methods.filter((m) => CARD_RAILS.includes(m));
  return methods.filter((m) => m === w);
};

exports.RAILS = RAILS; // exported for tests

// ─────────────────────────────────────────────
// START
// ─────────────────────────────────────────────
exports.startTopUp = async (req, res) => {
  const requested = Number(req.body?.amount);
  if (!Number.isFinite(requested) || requested <= 0) throw new AppError('Enter a valid top-up amount', 400);

  const config = await getPaymentConfigForUser(req.user);
  const methods = narrow((config.creditMethods || []).filter((m) => RAILS[m]), req.body?.method);
  if (!methods.length) throw new AppError('Top-ups are not available for your account right now.', 400);

  // Currencies with no minor unit (XOF, XAF, GNF) cannot take decimals on any rail.
  const amount = isWholeUnitCurrency(config.currencyCode) ? Math.round(requested) : requested;

  let lastError;
  for (const method of methods) {
    const rail = RAILS[method];
    try {
      const { statusCode, body } = await rail.start(req, { amount });
      if (statusCode >= 400 || !body?.success) {
        throw new AppError(body?.message || 'Could not start the payment.', statusCode >= 400 ? statusCode : 502);
      }
      const data = body.data ?? {};
      const { checkoutUrl, reference } = rail.normalize(data);
      if (!checkoutUrl || !reference) throw new AppError('Could not start the payment.', 502);
      return res.status(200).json({
        success: true,
        data: { checkoutUrl, reference, amount, method, limits: data.limits ?? null },
      });
    } catch (err) {
      lastError = err;
      if (!FAILOVER_CODES.has(err.statusCode)) throw err;   // bad amount, limits, auth ... are the customer's to see
      console.warn(`[wallet.gateway] ${method} unavailable (${err.statusCode}), trying next rail`);
    }
  }
  throw lastError;
};

// ─────────────────────────────────────────────
// CONFIRM
// ─────────────────────────────────────────────
exports.confirmTopUp = async (req, res) => {
  const reference = String(req.body?.reference ?? '').trim();
  if (!reference) throw new AppError('Payment reference is required', 400);

  const mine = await ensureWallet(req.user.id);
  const tx = await prisma.walletTransaction.findUnique({ where: { reference } });
  // SECURITY: never reveal or touch another customer's transaction.
  if (!tx || tx.walletId !== mine.id) throw new AppError('Top-up not found', 404);

  if (tx.status === 'COMPLETED') {
    return res.status(200).json({ success: true, data: { status: 'COMPLETED', wallet: mine } });
  }
  if (tx.status === 'FAILED' || tx.status === 'REJECTED') {
    return res.status(200).json({ success: true, data: { status: 'FAILED', message: 'This payment was not completed.' } });
  }

  const rail = Object.values(RAILS).find((r) => r.provider === tx.provider);
  if (!rail) throw new AppError('Top-up not found', 404);

  const { statusCode, body } = await rail.verify(req, reference);
  if (statusCode === 202 || body?.pending) {
    return res.status(200).json({ success: true, data: { status: 'PENDING' } });
  }
  if (statusCode >= 400 || body?.success === false) {
    throw new AppError(body?.message || 'We could not confirm this payment yet.', statusCode >= 400 ? statusCode : 400);
  }
  const fresh = await ensureWallet(req.user.id);
  return res.status(200).json({ success: true, data: { status: 'COMPLETED', wallet: fresh } });
};

// ─────────────────────────────────────────────
// SUMMARY  (exact month totals + the raw spend of the last 7 days, aggregated in the database)
// ─────────────────────────────────────────────
const MAX_LOOKBACK_DAYS = 400;
const IN_TYPES = new Set(['CREDIT', 'REFUND']);

const parseSince = (value, fallback, label) => {
  if (value == null || value === '') return fallback;
  const d = new Date(value);
  if (Number.isNaN(d.getTime())) throw new AppError(`${label} must be an ISO date`, 400);
  const floor = new Date(Date.now() - MAX_LOOKBACK_DAYS * 86400000);
  return d < floor ? floor : d;
};

exports.getSummary = async (req, res) => {
  const mine = await ensureWallet(req.user.id);
  const now = new Date();
  // The app sends the start of the customer's local month/week so "this month" respects their time zone.
  const monthStart = parseSince(req.query?.monthStart, new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), 1)), 'monthStart');
  const weekStart  = parseSince(req.query?.weekStart, new Date(now.getTime() - 7 * 86400000), 'weekStart');

  const [grouped, week] = await Promise.all([
    prisma.walletTransaction.groupBy({
      by: ['type'],
      where: { walletId: mine.id, status: 'COMPLETED', createdAt: { gte: monthStart } },
      _sum: { amount: true },
    }),
    prisma.walletTransaction.findMany({
      where: { walletId: mine.id, status: 'COMPLETED', type: { in: ['DEBIT', 'WITHDRAWAL'] }, createdAt: { gte: weekStart } },
      select: { amount: true, createdAt: true },
      orderBy: { createdAt: 'desc' },
      take: 2000,
    }),
  ]);

  let inn = 0; let out = 0;
  grouped.forEach((g) => {
    const n = Number(g._sum?.amount ?? 0);
    if (IN_TYPES.has(g.type)) inn += n; else out += n;
  });

  res.status(200).json({
    success: true,
    data: {
      month: { in: inn, out, net: inn - out, since: monthStart.toISOString() },
      week:  week.map((w) => ({ amount: Number(w.amount), createdAt: w.createdAt })),
    },
  });
};
