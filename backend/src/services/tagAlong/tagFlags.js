'use strict';
// Tag Along on/off. Two switches must BOTH be on: the server env TAG_ALONG_ENABLED=true (ship dark) and, per country, the admin
// setting `tag_enabled`. A settings read problem means "off", never an error.
const { AppError } = require('../../middleware/errorHandler');

const envOn = () => String(process.env.TAG_ALONG_ENABLED || '').toLowerCase() === 'true';

const isEnabled = async (countryCode, { settings } = {}) => {
  if (!envOn()) return false;
  try {
    const svc = settings || require('../countrySettings.service');
    const { values } = await svc.getEffectiveSettings(countryCode || 'NG');
    return values.tag_enabled === true && require('../../content/tagTerms').hasTerms(countryCode || 'NG');
  } catch { return false; }
};

/** The numbers the apps need to show rules and prices (no secrets). */
const publicConfig = async (countryCode, { settings } = {}) => {
  const svc = settings || require('../countrySettings.service');
  const { values, currency } = await svc.getEffectiveSettings(countryCode || 'NG');
  return {
    currency,
    serviceFeePercent: values.tag_service_fee_percent,
    roundTripDiscountPercent: values.tag_round_trip_discount_percent,
    freeCancelMinutes: values.tag_free_cancel_minutes,
    lateCancelFeePercent: values.tag_late_cancel_fee_percent,
    noShowFeePercent: values.tag_noshow_fee_percent,
    maxSeatsPerCar: values.tag_max_seats_per_car,
    bookingWindowDays: values.tag_booking_window_days,
    pickupGraceMinutes: values.tag_pickup_grace_minutes,
    sosPhone: values.tag_sos_phone || '',
    emergencyNumber: values.tag_emergency_number || '112',
  };
};

/** Express gate: a 404 means "not live", the same way chat and ads behave. */
const requireEnabled = async (req, res, next) => {
  try {
    if (await isEnabled(req.user?.countryCode)) return next();
    return next(Object.assign(new AppError('Tag Along is not available yet.', 404), { code: 'TAG_DISABLED' }));
  } catch (e) { return next(e); }
};

module.exports = { isEnabled, publicConfig, requireEnabled, envOn };
