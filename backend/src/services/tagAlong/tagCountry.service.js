'use strict';
// "Can Tag along go live in this country?" A checklist staff open before they switch a new country on. Nothing here switches
// anything on; it only says what is missing. Terms text is the one hard stop: without it Tag along stays dark in that country.
const terms = require('../../content/tagTerms');

const item = (key, label, status, detail) => ({ key, label, status, detail });   // status: ok | warn | missing

const readiness = async (countryCode, { settings = require('../countrySettings.service'), env = process.env } = {}) => {
  const cc = String(countryCode || 'NG').toUpperCase();
  const d = await settings.describeCountrySettings(cc);
  const by = Object.fromEntries(d.settings.map((x) => [x.key, x]));
  const own = (k) => by[k]?.source === 'country';
  const checks = [];

  const hasText = terms.hasTerms(cc);
  checks.push(item('terms', 'Rider and host terms for this country', hasText ? (terms.LEGAL_REVIEWED.includes(cc) ? 'ok' : 'warn') : 'missing',
    hasText ? (terms.LEGAL_REVIEWED.includes(cc) ? 'Approved by a local lawyer.' : 'Text exists but no lawyer in this country has approved it yet. Do not launch before they do.') : 'No text for this country. Tag along cannot be switched on here until it is written (backend/src/content/tagTerms.js, COUNTRY).'));
  checks.push(item('currency', 'Currency', d.currency ? 'ok' : 'missing', d.currency ? `Money is in ${d.currency}.` : 'The country has no currency set.'));
  checks.push(item('prices', 'Seat price limits reviewed', d.pricingReviewed ? 'ok' : 'warn', d.pricingReviewed ? 'Price settings were reviewed for this country.' : 'Prices are only a starter conversion from naira. Review the lowest seat price and the per-km limits.'));
  checks.push(item('utc', 'Local time zone', cc === 'NG' || own('utc_offset_minutes') ? 'ok' : 'missing', cc === 'NG' || own('utc_offset_minutes') ? 'Set.' : 'Set the UTC offset for this country (trip times and day of week depend on it).'));
  checks.push(item('emergency', 'National emergency number', cc === 'NG' || own('tag_emergency_number') ? 'ok' : 'warn', cc === 'NG' || own('tag_emergency_number') ? 'Set.' : 'Still the default. Enter the real number (for example 999 or 112) so the SOS button offers the right one.'));
  checks.push(item('sos', 'Runserv staff line for SOS', by.tag_sos_phone?.value ? 'ok' : 'missing', by.tag_sos_phone?.value ? 'Set. Make sure someone answers it.' : 'No staff phone is set, so riders would see nothing after SOS.'));
  checks.push(item('routing', 'Road routing for arrival times', env.OSRM_URL || env.GOOGLE_ROUTES_API_KEY || env.GOOGLE_PLACES_API_KEY ? 'ok' : 'warn', env.OSRM_URL || env.GOOGLE_ROUTES_API_KEY || env.GOOGLE_PLACES_API_KEY ? 'A routing service is configured.' : 'No routing service. Arrival times will be rough straight-line estimates.'));
  checks.push(item('envflag', 'Server switch (TAG_ALONG_ENABLED)', String(env.TAG_ALONG_ENABLED).toLowerCase() === 'true' ? 'ok' : 'warn', 'Both this and the country switch must be on.'));
  checks.push(item('switch', 'Country switch (tag_enabled)', by.tag_enabled?.value === true ? 'ok' : 'warn', by.tag_enabled?.value === true ? 'On.' : 'Off. Switch it on last, after everything above is green.'));

  const blocking = checks.filter((c) => c.status === 'missing').length;
  const warnings = checks.filter((c) => c.status === 'warn').length;
  return { countryCode: cc, currency: d.currency, ready: blocking === 0 && warnings === 0, blocking, warnings, checks, manual: [
    'A named person answers the SOS staff line for the hours Tag along runs.',
    'The 5-person dry run was done in this country on real phones.',
    'Host licence and ID rules for this country are written into the host check list.',
  ] };
};

module.exports = { readiness };
