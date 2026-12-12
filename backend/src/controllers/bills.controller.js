// backend/src/controllers/bills.controller.js
// Provider-neutral bill-payment endpoints. See services/bills/bills.service.js for the rules.
//   GET  /api/bills/catalog                       -> { categories: ['AIRTIME', ...] }                 (404 when bills are not switched on)
//   GET  /api/bills/catalog/:category             -> { items: [{ id, name, logo }] }                  billers: networks, electricity companies, TV operators
//   GET  /api/bills/catalog/:category/:billerId   -> { items: [{ id, name, amount, fixedAmount, ... }] } options inside one biller
//   POST /api/bills/validate  { category, itemId, customerRef }  -> { customerName, verified, ... }
//   POST /api/bills/pay       { category, itemId, customerRef, amount } + Idempotency-Key header -> order
//   GET  /api/bills/orders/:orderId               -> order
//   GET  /api/bills/orders                        -> { orders: [...] }  (the customer's own, newest first)
//   GET  /api/bills/admin/settings                -> admin only: the master switch status, categories and each category's fee rule
//   PUT  /api/bills/admin/settings { fees?, categories? } -> admin only: save fee rules / which categories are offered
//   GET  /api/bills/admin/earnings?since=ISO      -> admin only: completed orders, volume and service fees by category
const svc = require('../services/bills/bills.service');
const prisma = require('../lib/prisma');

const ok = (res, data, status = 200) => res.status(status).json({ success: true, data });

exports.catalog = async (req, res) => ok(res, await svc.getCatalog(req.user));
exports.billers = async (req, res) => ok(res, { items: await svc.getBillers(req.user, String(req.params.category).toUpperCase()) });
exports.items = async (req, res) => ok(res, { items: await svc.getItems(req.user, String(req.params.category).toUpperCase(), req.params.billerId) });
exports.validate = async (req, res) => ok(res, await svc.validateCustomer(req.user, { ...req.body, category: String(req.body?.category || '').toUpperCase() }));
exports.pay = async (req, res) => {
  const order = await svc.pay(req.user, { ...req.body, category: String(req.body?.category || '').toUpperCase() }, req.get('Idempotency-Key'));
  return ok(res, order, 200);
};
exports.order = async (req, res) => ok(res, await svc.getOrder(req.user, req.params.orderId));
exports.orders = async (req, res) => {
  const rows = await prisma.billOrder.findMany({ where: { userId: req.user.id }, orderBy: { createdAt: 'desc' }, take: 30 });
  return ok(res, { orders: rows.map(svc._internals.toPublic) });
};
exports.earnings = async (req, res) => ok(res, await svc.earningsSummary({ since: req.query.since }));
exports.adminSettings = async (req, res) => ok(res, await svc.adminSettings());
exports.saveSettings = async (req, res) => ok(res, await svc.saveSettings(req.user.id, req.body || {}));
