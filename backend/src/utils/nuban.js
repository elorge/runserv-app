// backend/src/utils/nuban.js — Nigerian bank account numbers (NUBAN, 10 digits: 9-digit serial + 1 check digit).
// The check digit is computed from the bank's 3-digit CBN code + the 9-digit serial (weights 3,7,3,3,7,3,3,7,3,3,7,3).
// It catches typing mistakes only. It does NOT prove the person owns the account: that is the bank's one-time-code step.
'use strict';

const WEIGHTS = [3, 7, 3, 3, 7, 3, 3, 7, 3, 3, 7, 3];

const normaliseAccount = (v) => String(v ?? '').replace(/[\s-]/g, '');

const checkDigit = (bankCode, serial9) => {
  const digits = `${bankCode}${serial9}`;
  const sum = [...digits].reduce((s, d, i) => s + Number(d) * WEIGHTS[i], 0);
  return (10 - (sum % 10)) % 10;
};

/** 10 digits. If the bank's 3-digit code is known, the check digit must also match. */
const isValidNuban = (account, bankCode) => {
  const a = normaliseAccount(account);
  if (!/^\d{10}$/.test(a)) return false;
  if (!bankCode) return true;
  if (!/^\d{3}$/.test(String(bankCode))) return true;                 // an unusable code in settings must never block customers
  return checkDigit(String(bankCode), a.slice(0, 9)) === Number(a[9]);
};

const last4 = (account) => normaliseAccount(account).slice(-4);

module.exports = { normaliseAccount, isValidNuban, checkDigit, last4 };
