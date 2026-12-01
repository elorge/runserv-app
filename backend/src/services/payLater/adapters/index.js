// backend/src/services/payLater/adapters/index.js
// Adapter registry. A bank is "connected" for pay later when BankPartner.payLaterAdapter names one of these keys.
//
// To plug in a real bank: copy testBank.adapter.js, implement the four calls against the bank's API, add it below,
// then set the partner's `payLaterAdapter` to its key (see docs/PAY_LATER.md). Nothing else in the app changes.
'use strict';

const ADAPTERS = {
  TEST_BANK: require('./testBank.adapter'),
};

const get = (key) => (key && Object.prototype.hasOwnProperty.call(ADAPTERS, key) ? ADAPTERS[key] : null);
const keys = () => Object.keys(ADAPTERS);

module.exports = { get, keys, ADAPTERS };
