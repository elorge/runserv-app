'use strict';
const router = require('express').Router();
const prisma = require('../lib/prisma');
const mail = require('../services/mail.service');
const { authenticate, authorize } = require('../middleware/auth.middleware');
const run = (fn) => async (req, res, next) => { try { res.json({ success: true, data: await fn(req) }); } catch (e) { next(e); } };

router.use(authenticate);
router.get('/', run(async (req) => ({ ...(await mail.inbox(prisma, req.user.id)), marketing: !!(await prisma.mailConsent.findUnique({ where: { userId: req.user.id } })) })));
router.post('/consent', run(async (req) => { await mail.setConsent(prisma, req.user.id, req.body?.marketing === true); return {}; }));
router.post('/:id/read', run(async (req) => { await mail.read(prisma, req.user.id, req.params.id); return {}; }));
// A reply becomes a support ticket, so there is only one support queue.
router.post('/:id/reply', async (req, res, next) => {
  try {
    const item = await prisma.mailItem.findFirst({ where: { id: req.params.id, userId: req.user.id } });
    const message = String(req.body?.message || '').trim();
    if (!item || message.length < 5) return res.status(400).json({ success: false, message: 'Write a short reply.' });
    req.body = { subject: `Re: ${item.subject}`.slice(0, 120), description: message.slice(0, 2000), category: 'other' };
    return await require('../controllers/user.controller').createSupportTicket(req, res, next);
  } catch (e) { return next(e); }
});
router.get('/admin', authorize('ADMIN', 'SUPER_ADMIN'), run(async () => ({ campaigns: await mail.history(prisma) })));
router.post('/admin', authorize('ADMIN', 'SUPER_ADMIN'), run(async (req) => {
  const r = await mail.send(prisma, req.user.id, req.body || {}, require('../utils/marketScope').staffMarkets(req.user));
  if (r.sent) await require('../utils/auditLog').logActivity({ userId: req.user.id, action: 'mail_sent', entityType: 'MailCampaign', details: { audience: req.body.audience, recipients: r.sent, subject: req.body.subject }, req });
  return r;
}));
module.exports = router;
