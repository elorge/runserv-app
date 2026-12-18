// backend/src/services/bills/flutterwaveBills.adapter.js
//
// The ONLY file that knows how Flutterwave's Bills API looks. It turns Flutterwave's paths, field names and status words into
// the neutral shapes bills.service.js works with, so adding another bills provider means adding a sibling adapter with the
// same six functions, and nothing else changes.
//
// Neutral shapes
//   biller  { code, name, logo? }
//   item    { code, billerCode, name, amount (0 = customer chooses), fee, labelName, resolvable, validity? }
//   pay     -> { accepted: true, token? }          (the provider took the order; final result may still be pending)
//   status  -> { state: 'COMPLETED'|'FAILED'|'PENDING'|'UNKNOWN', token?, message? }
//
// Errors thrown are AppError-like with `.definite` = true when the provider certainly did NOT act (safe to refund) and
// false when the outcome is unknown (timeout, 5xx, network): the service keeps those orders open and reconciles by status.
//
// !! Paths and status words below follow Flutterwave's v3 Bills documentation. Verify each in the Flutterwave sandbox
// !! (tests/bills.sandbox.md lists the exact checks) before enabling BILLS_ENABLED in production.
'use strict';
const axios = require('axios');
const { AppError } = require('../../middleware/errorHandler');

const PATHS = {
  billers:  (category, country) => `/bills/${encodeURIComponent(category)}/billers?country=${encodeURIComponent(country)}`,
  items:    (billerCode) => `/billers/${encodeURIComponent(billerCode)}/items`,
  validate: (itemCode, billerCode, customer) => `/bill-items/${encodeURIComponent(itemCode)}/validate?code=${encodeURIComponent(billerCode)}&customer=${encodeURIComponent(customer)}`,
  pay:      (billerCode, itemCode) => `/billers/${encodeURIComponent(billerCode)}/items/${encodeURIComponent(itemCode)}/payment`,
  status:   (reference) => `/bills/${encodeURIComponent(reference)}`,
};

// Neutral category -> Flutterwave category code.
const CATEGORY_CODES = {
  AIRTIME: 'AIRTIME', DATA: 'MOBILEDATA', ELECTRICITY: 'UTILITYBILLS', CABLE_TV: 'CABLEBILLS', INTERNET: 'INTERNET', EDUCATION: 'EDUCATION',
};

let http;
const client = () => {
  if (!http) {
    http = axios.create({
      baseURL: process.env.FLUTTERWAVE_BASE_URL || 'https://api.flutterwave.com/v3',
      timeout: Number(process.env.BILLS_PROVIDER_TIMEOUT_MS) || 20000,
      headers: { Authorization: `Bearer ${process.env.FLUTTERWAVE_SECRET_KEY}`, 'Content-Type': 'application/json' },
    });
  }
  return http;
};
exports._setClient = (c) => { http = c; }; // tests

const isConfigured = () => !!process.env.FLUTTERWAVE_SECRET_KEY;
exports.isConfigured = isConfigured;
exports.supportsCategory = (c) => !!CATEGORY_CODES[c];

/** Provider answered with an explicit refusal (4xx) => it did not act. No answer / 5xx => we do not know. */
const fail = (err, fallback) => {
  const status = err?.response?.status;
  const raw = err?.response?.data?.message || fallback;
  // Our own account/server problems (bad key, server IP not whitelisted, no access) are for the operator, not the customer:
  // log the real reason, show neutral words.
  const ours = status === 401 || status === 403 || /whitelist|ip address|not authori[sz]ed|permission/i.test(String(raw));
  if (ours) console.error('[bills] provider refused our request:', status, raw);
  const message = ours ? 'This service is temporarily unavailable. Please try again later.' : raw;
  const e = new AppError(message, status && status < 500 ? 400 : 502);
  e.definite = !!status && status < 500;
  e.providerStatus = status;
  return e;
};

const num = (v) => { const n = Number(v); return Number.isFinite(n) ? n : 0; };
const list = (res) => (Array.isArray(res?.data?.data) ? res.data.data : []);

exports.listBillers = async (category, country) => {
  const code = CATEGORY_CODES[category];
  if (!code) return [];
  try {
    const res = await client().get(PATHS.billers(code, country));
    return list(res).map((b) => ({ code: String(b.biller_code), name: b.name || b.short_name || String(b.biller_code), logo: b.logo || null }))
      .filter((b) => b.code && b.code !== 'undefined');
  } catch (e) { throw fail(e, 'Could not load providers.'); }
};

exports.listItems = async (billerCode) => {
  try {
    const res = await client().get(PATHS.items(billerCode));
    return list(res).map((i) => ({
      code: String(i.item_code), billerCode: String(i.biller_code || billerCode), name: i.name || i.short_name || String(i.item_code),
      amount: num(i.amount), fee: num(i.fee), labelName: i.label_name || null, resolvable: !!i.is_resolvable,
      validity: i.validity_period || null,
    })).filter((i) => i.code && i.code !== 'undefined');
  } catch (e) { throw fail(e, 'Could not load options.'); }
};

exports.validate = async ({ itemCode, billerCode, customer }) => {
  try {
    const res = await client().get(PATHS.validate(itemCode, billerCode, customer));
    const d = res?.data?.data || {};
    if (res?.data?.status && res.data.status !== 'success') throw Object.assign(new AppError(res.data.message || 'Could not verify this number.', 400), { definite: true });
    return { customerName: d.name || null, address: d.address || null, minimum: num(d.minimum) || null, maximum: num(d.maximum) || null, fee: num(d.fee) };
  } catch (e) { if (e instanceof AppError) throw e; throw fail(e, 'Could not verify this number.'); }
};

exports.pay = async ({ billerCode, itemCode, customer, amount, reference, country }) => {
  let res;
  try {
    res = await client().post(PATHS.pay(billerCode, itemCode), { country, customer_id: customer, amount, reference });
  } catch (e) { throw fail(e, 'The payment could not be completed.'); }
  const body = res?.data || {};
  if (body.status && body.status !== 'success') {
    // A 200 whose body says "error" is an explicit refusal.
    throw Object.assign(new AppError(body.message || 'The payment could not be completed.', 400), { definite: true });
  }
  return { accepted: true, token: body?.data?.recharge_token || body?.data?.token || null };
};

const COMPLETED = new Set(['successful', 'success', 'completed', 'delivered']);
const FAILED = new Set(['failed', 'declined', 'reversed', 'refunded', 'cancelled', 'canceled', 'error']);

exports.status = async (reference) => {
  try {
    const res = await client().get(PATHS.status(reference));
    const d = res?.data?.data || {};
    const word = String(d.status || '').toLowerCase();
    const token = d.extra || d.recharge_token || d.token || null;
    if (COMPLETED.has(word)) return { state: 'COMPLETED', token: typeof token === 'string' ? token : null };
    if (FAILED.has(word)) return { state: 'FAILED', message: d.message || res?.data?.message };
    if (!word) return { state: 'UNKNOWN' };
    return { state: 'PENDING' };
  } catch (e) {
    if (e?.response?.status === 404) return { state: 'NOT_FOUND' };
    throw fail(e, 'Could not check the payment.');
  }
};

exports.PATHS = PATHS;
exports.CATEGORY_CODES = CATEGORY_CODES;
