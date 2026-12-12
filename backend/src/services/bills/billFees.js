// backend/src/services/bills/billFees.js
//
// Your service fee on bill payments, per category, set in the environment (no app update needed to change it):
//   BILLS_FEE_AIRTIME=0            no fee
//   BILLS_FEE_ELECTRICITY=50       flat 50 (in the customer's currency)
//   BILLS_FEE_CABLE_TV=1%          1 percent of the bill
//   BILLS_FEE_CABLE_TV=1%:20:200   1 percent, but at least 20 and at most 200
// Unset = no fee. Anything unreadable = no fee (we never guess a charge). The server is the only place a fee is decided;
// the app shows the same rule (sent in the catalog) so the customer sees it BEFORE paying, and the payment is refused if the
// total the customer saw no longer matches (see pay()).
'use strict';

const CATEGORIES = ['AIRTIME', 'DATA', 'ELECTRICITY', 'CABLE_TV', 'INTERNET', 'EDUCATION'];
const round2 = (n) => Math.round(Number(n) * 100) / 100;

/** "50" | "1%" | "1%:20:200" -> { flat, pct, min, max } (all numbers, 0 = off) */
function parseRule(raw) {
  const zero = { flat: 0, pct: 0, min: 0, max: 0 };
  if (raw === undefined || raw === null) return zero;
  const [head, min, max] = String(raw).trim().split(':');
  const isPct = /^\d+(\.\d+)?%$/.test(head || '');
  const isFlat = /^\d+(\.\d+)?$/.test(head || '');
  if (!isPct && !isFlat) return zero;
  const n = (v) => { const x = Number(v); return Number.isFinite(x) && x >= 0 ? x : 0; };
  if (isPct) return { flat: 0, pct: Math.min(n(head.slice(0, -1)), 25), min: n(min), max: n(max) };
  return { flat: n(head), pct: 0, min: 0, max: 0 };
}

const rules = (env = process.env) => Object.fromEntries(CATEGORIES.map((c) => [c, parseRule(env[`BILLS_FEE_${c}`])]));

/** The fee for a bill amount under a rule. Always >= 0, 2 decimals. */
function feeFor(rule, amount) {
  const a = Number(amount);
  if (!rule || !Number.isFinite(a) || a <= 0) return 0;
  let fee = rule.flat + (a * rule.pct) / 100;
  if (rule.pct > 0) {
    if (rule.min > 0) fee = Math.max(fee, rule.min);
    if (rule.max > 0) fee = Math.min(fee, rule.max);
  }
  return round2(fee);
}

module.exports = { CATEGORIES, parseRule, rules, feeFor, round2 };
