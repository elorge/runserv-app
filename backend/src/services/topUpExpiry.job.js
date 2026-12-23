// backend/src/services/topUpExpiry.job.js
//
// Wallet top-ups that were started but never paid (the customer closed the payment page) used to stay "Pending" in their
// history forever. This job closes them: every 30 minutes it looks at provider top-ups still PENDING after
// TOPUP_PENDING_EXPIRE_HOURS (default 24) and asks the provider whether any money arrived.
//   - provider says NOT paid (a clear "no")   -> the row becomes FAILED ("not completed"), shown as failed in the app
//   - provider says paid                      -> left untouched (the webhook / admin "Verify & Credit" settles it) and logged
//   - provider unreachable / unsure           -> left untouched, tried again next run
// It never credits a wallet and never fails a payment it cannot confirm unpaid. Turn off with TOPUP_EXPIRY_ENABLED=false.
'use strict';

const PROVIDERS = ['paystack', 'flutterwave', 'orange'];
const BATCH = 50;
let timer = null;
let running = false;

const hoursSetting = () => Math.max(1, Number(process.env.TOPUP_PENDING_EXPIRE_HOURS) || 24);

/** Default provider check: resolves true when the provider says the payment succeeded, false when it clearly says no, throws when unsure. */
const defaultCheckPaid = async (tx) => {
  const paymentService = require('./payment.service');
  try {
    if (tx.provider === 'paystack') { await paymentService.paystackVerify(tx.reference); return true; }
    if (tx.provider === 'flutterwave') { await paymentService.flutterwaveVerifyByReference(tx.reference); return true; }
    if (tx.provider === 'orange') {
      const { getCountryForUser } = require('./country.service');
      const orangeService = require('./orange.service');
      const country = await getCountryForUser(tx.wallet.user);
      const st = await orangeService.getTransactionStatus({ orderId: tx.reference, amount: tx.amount, payToken: tx.providerRef, countryCode: country.code, config: country.providerConfig?.orange ?? {} });
      return !!st.isSuccess;
    }
  } catch (err) {
    // Same rule as the admin "Reject top-up" button: a 4xx / "not successful" answer means no payment; 5xx or no answer = unsure.
    if (!err?.statusCode || err.statusCode >= 500) throw err;
    return false;
  }
  throw new Error('unknown provider');
};

const expireStale = async ({ prisma = require('../lib/prisma'), checkPaid = defaultCheckPaid, now = new Date(), hours = hoursSetting(), log = console } = {}) => {
  const cutoff = new Date(now.getTime() - hours * 3600 * 1000);
  const rows = await prisma.walletTransaction.findMany({
    where: { type: 'CREDIT', status: 'PENDING', provider: { in: PROVIDERS }, createdAt: { lt: cutoff } },
    orderBy: { createdAt: 'asc' },
    take: BATCH,
    include: { wallet: { select: { user: { select: { id: true, countryCode: true } } } } },
  });
  const out = { checked: rows.length, expired: 0, paidStillPending: 0, unsure: 0 };
  for (const tx of rows) {
    let paid;
    try { paid = await checkPaid(tx); } catch { out.unsure += 1; continue; }
    if (paid) { out.paidStillPending += 1; log.warn?.(`[TopUpExpiry] ${tx.provider} says ${tx.reference} was PAID but it is still pending - use Verify & Credit`); continue; }
    const base = String(tx.description || 'Wallet top-up').split(' — ')[0];
    const { count } = await prisma.walletTransaction.updateMany({
      where: { id: tx.id, status: 'PENDING' },
      data: { status: 'FAILED', description: `${base} — not completed (no payment received)`.slice(0, 500) },
    });
    out.expired += count;
  }
  return out;
};

const runOnce = async (opts = {}) => {
  if (running) return { skipped: true };
  running = true;
  try {
    const r = await expireStale(opts);
    if (r.checked) (opts.log || console).info?.(`[Cron] Top-up expiry: ${r.checked} checked, ${r.expired} closed, ${r.paidStillPending} paid-but-pending, ${r.unsure} unsure`);
    return r;
  } catch (err) {
    (opts.log || console).error?.('[Cron] Top-up expiry error:', err.message);
    return { error: err.message };
  } finally { running = false; }
};

const start = (log = console) => {
  if (timer || String(process.env.TOPUP_EXPIRY_ENABLED || 'true').toLowerCase() === 'false') return false;
  timer = setInterval(() => runOnce({ log }), 30 * 60 * 1000);
  timer.unref?.();
  setTimeout(() => runOnce({ log }), 60 * 1000).unref?.(); // first pass a minute after boot, so old rows clear without waiting
  return true;
};
const stop = () => { if (timer) clearInterval(timer); timer = null; };

module.exports = { start, stop, runOnce, expireStale };
