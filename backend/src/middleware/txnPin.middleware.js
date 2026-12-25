// backend/src/middleware/txnPin.middleware.js
// Guards routes that move money out of a wallet. When TXN_PIN_REQUIRED=true the request must carry the person's 4-digit transaction PIN
// (body.txnPin or the x-txn-pin header). The PIN is checked here, with lockout, and removed from the body so no later code can log it.
'use strict';
const pinService = require('../services/pin.service');

const requireTxnPin = async (req, res, next) => {
  try {
    if (!pinService.txnPinRequired()) return next();
    const st = await pinService.status(req.user.id);
    if (!st.hasTransactionPin) {
      return res.status(403).json({ success: false, code: 'TXN_PIN_NOT_SET', message: 'Create your transaction PIN to move money.' });
    }
    const pin = req.body?.txnPin ?? req.get('x-txn-pin');
    if (req.body && 'txnPin' in req.body) delete req.body.txnPin;
    if (!pin) return res.status(403).json({ success: false, code: 'TXN_PIN_REQUIRED', message: 'Enter your transaction PIN to continue.' });
    try {
      await pinService.verify(req.user.id, 'transaction', pin);
    } catch (err) {
      const code = err.code === 'PIN_LOCKED' ? 'TXN_PIN_LOCKED' : err.code === 'PIN_WRONG' ? 'TXN_PIN_INVALID' : err.code;
      if (code === 'TXN_PIN_LOCKED' || code === 'TXN_PIN_INVALID') {
        return res.status(err.code === 'PIN_LOCKED' ? 423 : 403).json({ success: false, code, message: err.message, ...(err.details || {}) });
      }
      throw err;
    }
    return next();
  } catch (err) { return next(err); }
};

module.exports = { requireTxnPin };
