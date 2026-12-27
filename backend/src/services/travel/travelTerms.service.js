'use strict';
// Versioned consent for Travel (stored with Tag along acceptances under role TRAVEL, so no new table).
const content = require('../../content/travelTerms');
const err = (m, s, c, details) => Object.assign(new Error(m), { status: s, statusCode: s, code: c, details });
const ROLE = 'TRAVEL';

const view = (cc = 'NG') => { const t = content.get(ROLE, cc); return t ? { version: content.VERSION, title: t.title, intro: t.intro, sections: t.sections, checks: t.checks } : null; };
const hasAccepted = (prisma, userId) => prisma.tagTermsAcceptance.findFirst({ where: { userId, role: ROLE, version: content.VERSION }, select: { id: true } }).then(Boolean);
const accept = async (prisma, userId, { version, ip } = {}) => {
  if (version !== content.VERSION) throw err('These terms have just been updated. Please read the new version.', 409, 'TRAVEL_TERMS_OUTDATED');
  await prisma.tagTermsAcceptance.upsert({ where: { userId_role_version: { userId, role: ROLE, version } }, update: {}, create: { userId, role: ROLE, version, ip: ip || null } });
  return { version, accepted: true };
};
const requireAccepted = async (prisma, userId) => {
  if (await hasAccepted(prisma, userId)) return;
  throw err('Please read and accept the Travel terms first.', 403, 'TRAVEL_TERMS_REQUIRED', { version: content.VERSION });
};
module.exports = { view, hasAccepted, accept, requireAccepted, VERSION: content.VERSION };
