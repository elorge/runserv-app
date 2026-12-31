'use strict';
// Runserv Mail: the in-app inbox, admin messages and the copy of system emails.
const crypto = require('crypto');
const { AppError } = require('../middleware/errorHandler');

const GROUPS = { CUSTOMER: ['CUSTOMER'], DRIVER: ['DRIVER'], COURIER: ['DELIVERY_PARTNER'], ALL: ['CUSTOMER', 'DRIVER', 'DELIVERY_PARTNER'] };
// Anything that could open an account stays out of the inbox.
const SECRET = /password|verification code|one-time|\botp\b|token=|\bPIN\b|verify your|verify-email|reset-password/i;
const plain = (html) => String(html || '').replace(/<(style|script|head)[\s\S]*?<\/\1>/gi, '').replace(/<\/(p|div|tr|h\d|li)>|<br\s*\/?>/gi, '\n').replace(/<[^>]+>/g, ' ').replace(/&nbsp;/g, ' ').replace(/&amp;/g, '&').replace(/[ \t]+/g, ' ').replace(/\s*\n\s*/g, '\n').trim();
const escapeHtml = (s) => String(s).replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));
const sign = (email) => crypto.createHmac('sha256', process.env.JWT_SECRET || 'dev').update(`optout:${email}`).digest('hex').slice(0, 32);

const copyToInbox = async ({ to, subject, html, text }, db = require('../lib/prisma')) => {
  try {
    if (String(html || '').includes('data-campaign') || SECRET.test(`${subject} ${html || ''} ${text || ''}`)) return false;
    const user = await db.user.findFirst({ where: { email: { equals: String(to), mode: 'insensitive' } }, select: { id: true } });
    if (!user) return false;
    await db.mailItem.create({ data: { userId: user.id, subject: String(subject).slice(0, 150), body: (text || plain(html)).slice(0, 10000) } });
    return true;
  } catch (e) { console.error('[mail] inbox copy failed:', e.message); return false; }
};

const audienceWhere = ({ audience, to }, countries) => {
  const where = { isActive: true, deletedAt: null, ...(countries?.length ? { countryCode: { in: countries } } : {}) };
  if (audience === 'ONE') {
    const who = String(to || '').trim();
    if (!who) throw new AppError('Enter their email or phone number.', 400);
    return { ...where, OR: [{ phone: who }, { email: { equals: who, mode: 'insensitive' } }] };
  }
  if (!GROUPS[audience]) throw new AppError('Choose who to send to.', 400);
  return { ...where, role: { in: GROUPS[audience] } };
};

// Email goes out from a saved queue, within each provider's daily free limit. Brevo keeps 100 of its 300 for codes and resets.
const providers = () => [
  { name: 'BREVO', cap: Number(process.env.MAIL_BREVO_DAILY || 200), send: (m) => require('./email.service').sendEmail(m) },
  ...(process.env.RESEND_API_KEY ? [{ name: 'RESEND', cap: Number(process.env.MAIL_RESEND_DAILY || 100), send: viaResend }] : []),
];
const viaResend = async ({ to, subject, html }) => {
  const r = await fetch('https://api.resend.com/emails', { method: 'POST', headers: { Authorization: `Bearer ${process.env.RESEND_API_KEY}`, 'Content-Type': 'application/json' }, body: JSON.stringify({ from: process.env.EMAIL_FROM || process.env.SMTP_FROM, to: [to], subject, html }) });
  if (!r.ok) throw new Error(`Resend ${r.status}`);
};

const processQueue = async (db, now = new Date(), batch = 25) => {
  const since = new Date(now); since.setUTCHours(0, 0, 0, 0);
  const out = new Set((await db.mailOptOut.findMany()).map((o) => o.email));
  const base = (process.env.API_PUBLIC_URL || 'https://api.runserv.org').replace(/\/$/, '');
  let sent = 0;
  for (const p of providers()) {
    const left = p.cap - await db.mailItem.count({ where: { emailStatus: `SENT_${p.name}`, emailedAt: { gte: since } } });
    if (left <= 0) continue;
    const queue = await db.mailItem.findMany({ where: { emailStatus: 'PENDING' }, orderBy: { createdAt: 'asc' }, take: Math.min(left, batch - sent) });
    for (const m of queue) {
      const claim = await db.mailItem.updateMany({ where: { id: m.id, emailStatus: 'PENDING' }, data: { emailStatus: 'SENDING' } });
      if (claim.count !== 1) continue;
      const user = await db.user.findUnique({ where: { id: m.userId }, select: { email: true } });
      const email = String(user?.email || '').toLowerCase();
      let status = 'SKIPPED';
      if (email && !out.has(email)) {
        const link = `${base}/api/mail-optout?e=${encodeURIComponent(email)}&s=${sign(email)}`;
        try {
          await p.send({ to: email, subject: m.subject, html: `<div data-campaign style="white-space:pre-wrap">${escapeHtml(m.body)}</div><p style="font-size:12px"><a href="${link}">Unsubscribe from Runserv announcements</a></p>` });
          status = `SENT_${p.name}`; sent += 1;
        } catch (e) { console.error('[mail] send failed:', e.message); status = 'FAILED'; }
      }
      await db.mailItem.update({ where: { id: m.id }, data: { emailStatus: status, emailedAt: new Date() } });
    }
    if (sent >= batch) break;
  }
  return sent;
};
const startQueue = (db) => setInterval(() => processQueue(db).catch((e) => console.error('[mail] queue failed:', e.message)), 5 * 60 * 1000).unref();

// A push message gives the phone its sound, even when the app is closed.
const ring = async (users, subject) => {
  const push = require('./push.service');
  for (const u of users) await push.sendToUser(u.id, { title: 'You have new mail', body: subject, type: 'mail', data: { route: 'mail' } }).catch(() => {});
};
const setConsent = async (db, userId, marketing) => {
  if (!marketing) return db.mailConsent.deleteMany({ where: { userId } });
  const user = await db.user.findUnique({ where: { id: userId }, select: { email: true } });
  if (user?.email) await db.mailOptOut.deleteMany({ where: { email: user.email.toLowerCase() } });
  return db.mailConsent.upsert({ where: { userId }, create: { userId }, update: {} });
};

// confirmCount makes the sender see how many people will get it before anything goes out.
const send = async (db, staffId, input, countries) => {
  const subject = String(input.subject || '').trim().slice(0, 150);
  const body = String(input.body || '').trim().slice(0, 10000);
  if (!subject || !body) throw new AppError('Add a subject and a message.', 400);
  const users = await db.user.findMany({ where: audienceWhere(input, countries), select: { id: true, email: true } });
  if (!users.length) throw new AppError('Nobody matches that.', 404);
  if (input.confirmCount !== users.length) return { needsConfirm: true, recipients: users.length };
  const c = await db.mailCampaign.create({ data: { subject, body, audience: input.audience, emailed: !!input.email, recipients: users.length, sentBy: staffId } });
  // Marketing email only goes to people who ticked the box. A service notice goes to everyone chosen.
  const agreed = !input.email || input.service ? null : new Set((await db.mailConsent.findMany({ select: { userId: true } })).map((x) => x.userId));
  const emailState = (u) => (input.email && (!agreed || agreed.has(u.id)) ? 'PENDING' : null);
  for (let i = 0; i < users.length; i += 1000) await db.mailItem.createMany({ data: users.slice(i, i + 1000).map((u) => ({ userId: u.id, campaignId: c.id, subject, body, emailStatus: emailState(u) })) });
  ring(users, subject).catch((e) => console.error('[mail] push failed:', e.message));
  return { sent: users.length };
};

const history = async (db) => {
  const list = await db.mailCampaign.findMany({ orderBy: { createdAt: 'desc' }, take: 30 });
  return Promise.all(list.map(async (c) => ({ ...c, read: await db.mailItem.count({ where: { campaignId: c.id, readAt: { not: null } } }), waiting: await db.mailItem.count({ where: { campaignId: c.id, emailStatus: 'PENDING' } }) })));
};
const inbox = async (db, userId) => ({
  items: await db.mailItem.findMany({ where: { userId }, orderBy: { createdAt: 'desc' }, take: 100 }),
  unread: await db.mailItem.count({ where: { userId, readAt: null } }),
});
const read = (db, userId, id) => db.mailItem.updateMany({ where: { id, userId, readAt: null }, data: { readAt: new Date() } });

module.exports = { copyToInbox, send, history, inbox, read, sign, processQueue, startQueue, setConsent };
