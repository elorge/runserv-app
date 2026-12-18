// backend/src/controllers/chat.controller.js
//   GET  /api/chat/:kind/:tripId/messages?after=ISO   kind = ride | delivery  -> { messages, canSend, unread, quickKeys, maxLength }
//   POST /api/chat/:kind/:tripId/messages { body | quickKey, clientId }       -> { message }
//   POST /api/chat/:kind/:tripId/read                                         -> { read }
//   POST /api/chat/messages/:id/report { reason }                             -> { reported }
//   GET/PUT /api/chat/admin/settings, GET /api/chat/admin/reports             (admin only)
const chat = require('../services/chat.service');
const socketService = require('../services/socket.service');
const push = require('../services/push.service');
const logger = require('../utils/logger');

const ok = (res, data, status = 200) => res.status(status).json({ success: true, data });
const log = logger.logger || logger;

exports.list = async (req, res) => ok(res, await chat.list(req.user, req.params.kind, req.params.tripId, { after: req.query.after }));

exports.send = async (req, res) => {
  const out = await chat.send(req.user, req.params.kind, req.params.tripId, req.body || {});
  if (!out.duplicate) {
    const io = req.app.get('io');
    const payload = { kind: out.kind, tripId: req.params.tripId, message: out.message };
    socketService.emitToUser(io, out.otherId, 'chat:message', payload);
    // Push only when the other person is not already looking at this chat (the app suppresses the banner if it is open on this trip).
    push.sendToUser(out.otherId, {
      title: req.user.firstName || 'New message',
      body: out.message.quickKey ? 'Sent you a quick reply' : out.message.body.slice(0, 120),
      type: 'TRIP_CHAT',
      data: { kind: out.kind.toLowerCase(), tripId: req.params.tripId },
    }).catch((e) => log.warn?.(`[chat] push failed: ${e.message}`));
  }
  return ok(res, { message: out.message }, out.duplicate ? 200 : 201);
};

exports.read = async (req, res) => {
  const out = await chat.markRead(req.user, req.params.kind, req.params.tripId);
  if (out.read) socketService.emitToUser(req.app.get('io'), out.otherId, 'chat:read', { kind: out.kind, tripId: req.params.tripId });
  return ok(res, { read: out.read });
};

exports.report = async (req, res) => ok(res, await chat.report(req.user, req.params.id, req.body?.reason));
exports.adminSettings = async (req, res) => ok(res, await chat.adminSettings());
exports.saveSettings = async (req, res) => {
  const s = await chat.saveSettings(req.user.id, req.body || {});
  if (req.body?.enabled !== undefined) log.info?.(`[chat] master switch set to ${s.enabled ? 'LIVE' : 'OFF'} by ${req.user.id}`);
  return ok(res, s);
};
exports.adminReports = async (req, res) => ok(res, { reports: await chat.reports() });
