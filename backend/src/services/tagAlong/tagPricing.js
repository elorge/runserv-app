'use strict';
// Tag Along price rules. Pure functions: no database, no network. Every number comes from admin settings (see countrySettings, group "tagalong").
const { isWholeUnitCurrency } = require('../../utils/currency');

const round = (n, currency) => (isWholeUnitCurrency(currency) ? Math.round(n) : Math.round(n * 100) / 100);
const num = (v) => (v === null || v === undefined || v === '' ? null : Number(v));

/**
 * The seat price a host may ask on a route of `distanceKm`: highest = distance x per-km cap, lowest = the larger of the per-km floor and the absolute floor.
 * Per-route overrides set by staff win over the country settings (demand differs by route).
 */
const priceBand = ({ distanceKm, values, currency, capOverride, floorOverride }) => {
  const km = Math.max(0, Number(distanceKm) || 0);
  const cap = num(capOverride);
  const floor = num(floorOverride);
  const max = cap !== null ? cap : round(km * Number(values.tag_max_price_per_km || 0), currency);
  let min = floor !== null ? floor : Math.max(Number(values.tag_min_seat_price || 0), round(km * Number(values.tag_min_price_per_km || 0), currency));
  if (min > max) min = max;   // a short route can make the absolute floor exceed the cap: the cap wins
  return { min: round(min, currency), max: round(max, currency) };
};

const checkSeatPrice = (price, band) => {
  const p = Number(price);
  if (!Number.isFinite(p) || p <= 0) return { ok: false, message: 'Enter a seat price.' };
  if (p > band.max) return { ok: false, message: `The highest seat price for this route is ${band.max}.` };
  if (p < band.min) return { ok: false, message: `The lowest seat price for this route is ${band.min}.` };
  return { ok: true };
};

const feePercentFor = (route, values) => {
  const o = num(route?.feePercentOverride);
  return o !== null ? o : Number(values.tag_service_fee_percent || 0);
};

/** What a commuter pays and what the host receives for one seat. */
const quoteSeat = ({ seatPrice, feePercent, commissionPercent = 0, currency }) => {
  const price = Number(seatPrice);
  const serviceFee = round((price * Number(feePercent || 0)) / 100, currency);
  const hostCommission = round((price * Number(commissionPercent || 0)) / 100, currency);
  return { seatPrice: price, serviceFee, total: round(price + serviceFee, currency), hostCommission, hostNet: round(price - hostCommission, currency) };
};

/** A round trip costs the two single prices less the admin saving. */
const roundTripPrice = ({ outbound, ret, discountPercent, currency }) =>
  round((Number(outbound) + Number(ret)) * (1 - Number(discountPercent || 0) / 100), currency);

module.exports = { priceBand, checkSeatPrice, feePercentFor, quoteSeat, roundTripPrice, round };
