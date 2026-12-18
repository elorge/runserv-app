// Daily clean-up of old chat messages (retention is set in the admin panel; default 90 days).
'use strict';
const chat = require('./chat.service');
exports.start = (logger) => {
  const run = () => chat.purgeOld().then((n) => n && logger.info(`[chat] removed ${n} old messages`)).catch((e) => logger.warn(`[chat] clean-up failed: ${e.message}`));
  setTimeout(run, 60 * 1000).unref?.();
  setInterval(run, 24 * 60 * 60 * 1000).unref?.();
  return true;
};
