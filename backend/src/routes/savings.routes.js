'use strict';
// Mounted under /api/wallet/savings, after the wallet router's sign-in check.
const router = require('express').Router();
const prisma = require('../lib/prisma');
const svc = require('../services/savings.service');
const { requireTxnPin } = require('../middleware/txnPin.middleware');
const send = (res, data) => res.status(200).json({ success: true, data });

router.get('/', async (req, res, next) => { try { send(res, await svc.list(prisma, req.user.id)); } catch (e) { next(e); } });
router.post('/', async (req, res, next) => { try { send(res, await svc.create(prisma, req.user.id, req.body || {})); } catch (e) { next(e); } });
router.post('/:id/add', requireTxnPin, async (req, res, next) => { try { send(res, await svc.add(prisma, req.user.id, req.params.id, req.body || {})); } catch (e) { next(e); } });
router.post('/:id/release', requireTxnPin, async (req, res, next) => { try { send(res, await svc.release(prisma, req.user.id, req.params.id)); } catch (e) { next(e); } });
module.exports = router;
