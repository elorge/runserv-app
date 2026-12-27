'use strict';
// Travel and Tours on/off. BOTH switches must be on: server env TRAVEL_ENABLED=true (ships dark) and, per country, the admin
// setting `travel_enabled`; the country also needs Travel terms. A settings read problem means "off", never an error.
const { AppError } = require('../../middleware/errorHandler');

const envOn = () => String(process.env.TRAVEL_ENABLED || '').toLowerCase() === 'true';

const isEnabled = async (countryCode, { settings } = {}) => {
  if (!envOn()) return false;
  try {
    const svc = settings || require('../countrySettings.service');
    const { values } = await svc.getEffectiveSettings(countryCode || 'NG');
    return values.travel_enabled === true && require('../../content/travelTerms').hasTerms(countryCode || 'NG');
  } catch { return false; }
};

const publicConfig = async (countryCode, { settings } = {}) => {
  const svc = settings || require('../countrySettings.service');
  const { values, currency } = await svc.getEffectiveSettings(countryCode || 'NG');
  return { currency, holdMinutes: values.travel_hold_minutes, categories: require('./travelEvent.service').CATEGORIES };
};

const requireEnabled = async (req, res, next) => {
  try {
    if (await isEnabled(req.user?.countryCode)) return next();
    return next(Object.assign(new AppError('Travel is not available yet.', 404), { code: 'TRAVEL_DISABLED' }));
  } catch (e) { return next(e); }
};

module.exports = { isEnabled, publicConfig, requireEnabled, envOn };
