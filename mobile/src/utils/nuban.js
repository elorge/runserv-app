// mobile/src/utils/nuban.js — same rules as the server (backend/src/utils/nuban.js). Catches typing mistakes only;
// the bank proves the person owns the account with a one-time code.
const WEIGHTS = [3, 7, 3, 3, 7, 3, 3, 7, 3, 3, 7, 3];
export const normaliseAccount = (v) => String(v ?? '').replace(/[\s-]/g, '');
export const isValidNuban = (account, bankCode) => {
  const a = normaliseAccount(account);
  if (!/^\d{10}$/.test(a)) return false;
  if (!bankCode || !/^\d{3}$/.test(String(bankCode))) return true;
  const sum = [...`${bankCode}${a.slice(0, 9)}`].reduce((s, d, i) => s + Number(d) * WEIGHTS[i], 0);
  return (10 - (sum % 10)) % 10 === Number(a[9]);
};
