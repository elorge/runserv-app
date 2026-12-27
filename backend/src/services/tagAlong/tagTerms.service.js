'use strict';
// Versioned terms and consent for Tag along. Riders accept RIDER terms before booking; hosts accept HOST terms before
// applying, offering a route or starting a trip. A new text version means asking again.
const content = require('../../content/tagTerms');
const err = (m, s, c, details) => Object.assign(new Error(m), { status: s, statusCode: s, code: c, details });

const view = (role, cc = 'NG') => { const t = content.get(role, cc); if (!t) return null; return { role, version: content.VERSION, title: t.title, intro: t.intro, sections: t.sections, checks: t.checks }; };

const hasAccepted = (prisma, userId, role) => prisma.tagTermsAcceptance.findFirst({ where: { userId, role, version: content.VERSION }, select: { id: true } }).then(Boolean);

const status = async (prisma, userId, role) => ({ role, version: content.VERSION, accepted: await hasAccepted(prisma, userId, role) });

const accept = async (prisma, userId, role, { version, ip } = {}) => {
  if (!content.get(role)) throw err('Unknown terms.', 400, 'TAG_TERMS_UNKNOWN');
  if (version !== content.VERSION) throw err('These terms have just been updated. Please read the new version.', 409, 'TAG_TERMS_OUTDATED');
  await prisma.tagTermsAcceptance.upsert({ where: { userId_role_version: { userId, role, version } }, update: {}, create: { userId, role, version, ip: ip || null } });
  return { role, version, accepted: true };
};

/** Throws TAG_TERMS_REQUIRED when the person has not accepted the current terms (unless the country setting is off). */
const requireAccepted = async (prisma, userId, role, values) => {
  if (values && values.tag_terms_required === false) return;
  if (await hasAccepted(prisma, userId, role)) return;
  throw err('Please read and accept the Tag along terms first.', 403, 'TAG_TERMS_REQUIRED', { role, version: content.VERSION });
};

module.exports = { view, status, accept, requireAccepted, hasAccepted, VERSION: content.VERSION };
