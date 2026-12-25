'use strict';
// Tag Along: customer and host API. Slice 0 only exposes /config; the rest arrives slice by slice (docs/TAG_ALONG_BUILD.md).
const express = require('express');
const { authenticate } = require('../middleware/auth.middleware');
const flags = require('../services/tagAlong/tagFlags');

const router = express.Router();
router.use(authenticate);

// Always answers 200 so the app can decide whether to show the Tag along tile.
router.get('/config', async (req, res, next) => {
  try {
    const enabled = await flags.isEnabled(req.user?.countryCode);
    res.status(200).json({ success: true, data: { enabled, ...(enabled ? { config: await flags.publicConfig(req.user?.countryCode) } : {}) } });
  } catch (e) { next(e); }
});

// Everything below is live only when both switches are on.
router.use(flags.requireEnabled);
router.use('/host', require('./tagHost.routes'));

module.exports = router;
