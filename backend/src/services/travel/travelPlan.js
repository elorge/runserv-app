'use strict';
// The payment plan and withdrawal rules as pure functions (no database), so the same numbers are shown on the event page,
// frozen into the booking when it is held, and used when someone pays, withdraws or lapses.
const DAY = 86400000;
const r2 = (n) => Math.round(Number(n) * 100) / 100;
const num = (v, d = 0) => (v === null || v === undefined || v === '' || Number.isNaN(Number(v)) ? d : Number(v));

/** 23:59:59 on the local calendar day of `date` (offset in minutes from UTC), as a UTC Date. */
const localDayEnd = (date, offsetMin = 60) => {
  const shifted = new Date(+new Date(date) + offsetMin * 60000);
  const end = Date.UTC(shifted.getUTCFullYear(), shifted.getUTCMonth(), shifted.getUTCDate(), 23, 59, 59);
  return new Date(end - offsetMin * 60000);
};
/** hour:00 on the local calendar day of `date`, as a UTC Date. */
const localAt = (date, hour, offsetMin = 60) => {
  const shifted = new Date(+new Date(date) + offsetMin * 60000);
  return new Date(Date.UTC(shifted.getUTCFullYear(), shifted.getUTCMonth(), shifted.getUTCDate(), hour, 0, 0) - offsetMin * 60000);
};

/**
 * What a customer would pay for `qty` seats (+ extras) of this event, now.
 * Rules: plan switched off, or event closer than travel_pay_full_days, or the balance date already too close => pay in full.
 * Local events nearer than travel_short_notice_days use the short-notice deposit and due date.
 */
const planFor = (e, { qty = 1, extrasTotal = 0, values = {}, now = new Date() } = {}) => {
  const unit = num(e.price); const ticket = r2(unit * qty); const total = r2(ticket + num(extrasTotal));
  const offset = num(values.utc_offset_minutes, 60);
  const minPart = Math.max(1, num(values.travel_min_part_payment, 2000));
  const full = (reason) => ({ available: false, reason, total, ticket, deposit: total, balance: 0, minPart: Math.min(minPart, total), balanceDueAt: null, graceEndsAt: null });
  if (!e.planEnabled) return full('PLAN_OFF');
  const daysAway = (+new Date(e.startAt) - +now) / DAY;
  if (daysAway < num(values.travel_pay_full_days, 7)) return full('TOO_CLOSE');
  let depPct = num(e.depositPercent, 25); let dueDays = Math.round(num(e.finalDueDaysBefore, 7));
  if (!e.isInternational && daysAway < num(values.travel_short_notice_days, 14)) {
    depPct = Math.max(depPct, num(values.travel_short_notice_deposit_percent, 50));
    dueDays = Math.min(dueDays, Math.round(num(values.travel_short_notice_due_days, 3)));
  }
  const due = localDayEnd(new Date(+new Date(e.startAt) - dueDays * DAY), offset);
  if (+due <= +now + DAY) return full('TOO_CLOSE');
  const deposit = Math.min(total, r2(ticket * depPct / 100));
  if (!(deposit > 0) || deposit >= total) return full('PLAN_OFF');
  const grace = Math.round(num(e.graceHours, 24));
  return { available: true, total, ticket, deposit, balance: r2(total - deposit), minPart: Math.min(minPart, total), depositPercent: depPct, dueDaysBefore: dueDays, balanceDueAt: due, graceHours: grace, graceEndsAt: new Date(+due + grace * 3600000) };
};

/** What is frozen into the booking. Later changes to the event or the settings never touch an existing booking. */
const snapshotOf = (e, plan, { qty, unitPrice, extrasTotal, termsVersion, acceptedAt, forfeitShare }) => ({
  qty, unitPrice: num(unitPrice), extrasTotal: num(extrasTotal), ticket: plan.ticket, total: plan.total,
  planAvailable: plan.available, depositAmount: plan.deposit, minPart: plan.minPart,
  balanceDueAt: plan.balanceDueAt ? new Date(plan.balanceDueAt).toISOString() : null, graceHours: plan.graceHours ?? 0,
  tiers: (Array.isArray(e.tiers) && e.tiers.length ? e.tiers : []).map((t) => ({ minDaysBefore: t.minDaysBefore, type: t.type, ...(t.value !== undefined ? { value: t.value } : {}) })),
  startAt: new Date(e.startAt).toISOString(), transferCutoffHours: num(e.transferCutoffHours, 48), resaleFeePercent: num(e.resaleFeePercent, 10),
  forfeitRunservSharePercent: num(forfeitShare ?? e.forfeitRunservSharePercent, 40), termsVersion, acceptedAt: new Date(acceptedAt).toISOString(),
});

/**
 * Withdrawal now: what the customer loses and gets back. Capped at what they paid. kind 'LAPSE' forfeits everything paid.
 * tiers are sorted from the earliest step to the last; the first one whose minDaysBefore is met applies.
 */
const withdrawalFor = (snap, paid, { now = new Date(), kind = 'USER' } = {}) => {
  paid = r2(paid);
  const days = (+new Date(snap.startAt) - +now) / DAY;
  const tiers = (snap.tiers || []).slice().sort((a, b) => b.minDaysBefore - a.minDaysBefore);
  let tier = tiers.find((t) => days >= t.minDaysBefore) || tiers[tiers.length - 1] || { type: 'ALL_PAID' };
  if (kind === 'LAPSE') tier = { type: 'ALL_PAID' };
  let forfeit;
  if (tier.type === 'DEPOSIT') forfeit = num(snap.depositAmount);
  else if (tier.type === 'PRICE_PERCENT') forfeit = r2(num(snap.ticket) * num(tier.value) / 100);
  else forfeit = paid;
  forfeit = Math.min(paid, r2(forfeit));
  return { paid, forfeit, refund: r2(paid - forfeit), tier: tier.type, daysBefore: Math.floor(days), resaleEligible: tier.type === 'ALL_PAID' && forfeit > 0 };
};

module.exports = { planFor, snapshotOf, withdrawalFor, localDayEnd, localAt, r2, num, DAY };
