// backend/src/services/adverts.service.js
//
// Sponsored ads on the customer Home screen (Admin → Ads). Principles, all enforced here and not in the app:
//  * Only ACTIVE ads inside their date window, for the customer's market, are ever served.
//  * A tap is recorded on OUR server first; only then does the app open the advertiser's own link.
//  * The advertiser's link must be https, and we add only non-personal tracking parameters (no user id, name, email, phone).
//  * Impressions, clicks and unique people are separate counts. A refresh loop or a double-tap cannot inflate them.
'use strict';

const prisma = require('../lib/prisma');
const { AppError } = require('../middleware/errorHandler');
const { logActivity } = require('../utils/auditLog');

const STATUSES = ['DRAFT', 'ACTIVE', 'PAUSED'];
const MAX = { title: 80, subtitle: 140, advertiserName: 80, ctaLabel: 24, url: 2000 };
const DEFAULT_ROTATION_SECONDS = 5;

/** Seconds each ad stays on screen before the carousel swipes on. Admin-tunable by env; clamped to something readable. */
const rotationSeconds = (env = process.env) => {
  const n = Number(env.ADS_ROTATION_SECONDS);
  return Number.isFinite(n) ? Math.min(30, Math.max(3, Math.round(n))) : DEFAULT_ROTATION_SECONDS;
};
/** Never serve more ads than a carousel can reasonably show. */
const MAX_SERVED = 8;

// ── Validation (pure) ────────────────────────────────────────────────────────
/** An https link with a real host and no embedded credentials. Returns the normalised URL or null. */
const safeHttpsUrl = (raw) => {
  if (typeof raw !== 'string') return null;
  const s = raw.trim();
  if (!s || s.length > MAX.url) return null;
  let u;
  try { u = new URL(s); } catch { return null; }
  if (u.protocol !== 'https:' || !u.hostname || !u.hostname.includes('.')) return null;
  if (u.username || u.password) return null;
  return u.toString();
};

const clean = (v, max) => (v === null || v === undefined ? null : String(v).trim().slice(0, max) || null);

const validateAdInput = (input, { partial = false } = {}) => {
  const out = {};
  const need = (k) => !partial || input[k] !== undefined;
  if (need('title')) { const v = clean(input.title, MAX.title); if (!v) throw new AppError('A title is required.', 400); out.title = v; }
  if (need('advertiserName')) { const v = clean(input.advertiserName, MAX.advertiserName); if (!v) throw new AppError('The advertiser’s name is required.', 400); out.advertiserName = v; }
  if (need('imageUrl')) { const v = safeHttpsUrl(input.imageUrl); if (!v) throw new AppError('The image must be an https link (upload one from the form).', 400); out.imageUrl = v; }
  if (need('destinationUrl')) { const v = safeHttpsUrl(input.destinationUrl); if (!v) throw new AppError('The advertiser’s link must start with https:// and be a real website.', 400); out.destinationUrl = v; }
  if (input.subtitle !== undefined) out.subtitle = clean(input.subtitle, MAX.subtitle);
  if (input.ctaLabel !== undefined) out.ctaLabel = clean(input.ctaLabel, MAX.ctaLabel);
  if (input.countryCode !== undefined) {
    const c = input.countryCode ? String(input.countryCode).trim().toUpperCase() : null;
    if (c && !/^[A-Z]{2}$/.test(c)) throw new AppError('Country must be a two-letter code, or empty for every market.', 400);
    out.countryCode = c;
  }
  if (input.displayOrder !== undefined) {
    const n = Number(input.displayOrder);
    if (!Number.isInteger(n) || n < -1000 || n > 1000) throw new AppError('Display order must be a whole number between -1000 and 1000.', 400);
    out.displayOrder = n;
  }
  for (const k of ['startsAt', 'endsAt']) {
    if (input[k] === undefined) continue;
    if (input[k] === null || input[k] === '') { out[k] = null; continue; }
    const d = new Date(input[k]);
    if (Number.isNaN(d.getTime())) throw new AppError(`${k === 'startsAt' ? 'Start' : 'End'} date is not valid.`, 400);
    out[k] = d;
  }
  if (out.startsAt && out.endsAt && out.endsAt <= out.startsAt) throw new AppError('The end date must be after the start date.', 400);
  return out;
};

// ── Serving rules (pure) ─────────────────────────────────────────────────────
/** Is this ad allowed on a customer's screen right now? { ok, reason } */
const isServable = (ad, { countryCode = null, now = new Date() } = {}) => {
  if (!ad) return { ok: false, reason: 'NOT_FOUND' };
  if (ad.status !== 'ACTIVE') return { ok: false, reason: 'NOT_ACTIVE' };
  if (ad.startsAt && new Date(ad.startsAt) > now) return { ok: false, reason: 'NOT_STARTED' };
  if (ad.endsAt && new Date(ad.endsAt) <= now) return { ok: false, reason: 'ENDED' };
  if (ad.countryCode && countryCode && String(ad.countryCode).toUpperCase() !== String(countryCode).toUpperCase()) return { ok: false, reason: 'OTHER_MARKET' };
  if (!safeHttpsUrl(ad.destinationUrl) || !safeHttpsUrl(ad.imageUrl)) return { ok: false, reason: 'BAD_LINK' };
  return { ok: true };
};

/** What a customer's phone receives. Internal fields (status, who made it, counts) are deliberately absent. */
const toCustomerAd = (ad) => ({
  id: ad.id, title: ad.title, subtitle: ad.subtitle ?? null, advertiserName: ad.advertiserName,
  imageUrl: ad.imageUrl, ctaLabel: ad.ctaLabel ?? null,
});

/** Adds only opaque, non-personal parameters. Existing parameters on the advertiser's link are kept. */
const buildOutboundUrl = (destinationUrl, adId) => {
  const safe = safeHttpsUrl(destinationUrl);
  if (!safe) throw new AppError('This ad has no valid destination link.', 409);
  const u = new URL(safe);
  u.searchParams.set('utm_source', 'runserv');
  u.searchParams.set('utm_medium', 'app_ad');
  u.searchParams.set('utm_campaign', `ad-${String(adId).slice(0, 8)}`);
  return u.toString();
};

// ── Counters ─────────────────────────────────────────────────────────────────
const dayStart = (d = new Date()) => { const x = new Date(d); x.setUTCHours(0, 0, 0, 0); return x; };
const bump = (adId, patch, now = new Date()) => {
  const day = dayStart(now);
  return prisma.adDailyStat.upsert({
    where: { adId_day: { adId, day } },
    update: Object.fromEntries(Object.entries(patch).map(([k, v]) => [k, { increment: v }])),
    create: { adId, day, impressions: 0, clicks: 0, uniqueClicks: 0, ...patch },
  });
};

// One impression per customer per ad per hour. In-process: with several instances it is per instance, which still bounds
// inflation to N per hour (same trade-off as bank-offer impressions).
const seenImpressions = new Map();
const impressionSeen = (userId, adId, nowMs = Date.now()) => {
  if (!userId) return false;
  if (seenImpressions.size > 50000) seenImpressions.clear();
  const key = `${userId}:${adId}`; const hour = Math.floor(nowMs / 3600000);
  if (seenImpressions.get(key) === hour) return true;
  seenImpressions.set(key, hour); return false;
};

// ── Customer side ────────────────────────────────────────────────────────────
const listForCustomer = async ({ countryCode = null, now = new Date() } = {}) => {
  const rows = await prisma.advert.findMany({
    where: {
      status: 'ACTIVE',
      AND: [
        { OR: [{ startsAt: null }, { startsAt: { lte: now } }] },
        { OR: [{ endsAt: null }, { endsAt: { gt: now } }] },
        { OR: [{ countryCode: null }, ...(countryCode ? [{ countryCode: String(countryCode).toUpperCase() }] : [])] },
      ],
    },
    orderBy: [{ displayOrder: 'desc' }, { createdAt: 'asc' }], take: MAX_SERVED * 2,
  });
  return rows.filter((a) => isServable(a, { countryCode, now }).ok).slice(0, MAX_SERVED).map(toCustomerAd);
};

/** The app reports which ads it actually showed. Only servable ads count. */
const recordImpressions = async (adIds, { userId = null, countryCode = null, now = new Date() } = {}) => {
  const ids = [...new Set(adIds)].slice(0, MAX_SERVED);
  let counted = 0;
  for (const id of ids) {
    const ad = await prisma.advert.findUnique({ where: { id } });
    if (!isServable(ad, { countryCode, now }).ok) continue;
    if (impressionSeen(userId, id, now.getTime())) continue;
    await bump(id, { impressions: 1 }, now); counted += 1;
  }
  return counted;
};

const DOUBLE_TAP_MS = 10000;
/**
 * Record a tap, then hand back the advertiser's link. A second tap within a few seconds returns the link without a
 * second count; "unique" counts each customer once per ad per day.
 */
const trackClick = async ({ userId, adId, countryCode = null, now = new Date() }) => {
  const ad = await prisma.advert.findUnique({ where: { id: adId } });
  if (!isServable(ad, { countryCode, now }).ok) throw new AppError('This ad is not available.', 404); // same answer for unknown and unavailable
  const url = buildOutboundUrl(ad.destinationUrl, ad.id);

  const recent = userId ? await prisma.adClick.findFirst({ where: { adId, userId, createdAt: { gte: new Date(now.getTime() - DOUBLE_TAP_MS) } }, select: { id: true } }) : null;
  if (recent) return { url, counted: false };

  const earlierToday = userId ? await prisma.adClick.findFirst({ where: { adId, userId, createdAt: { gte: dayStart(now) } }, select: { id: true } }) : null;
  await prisma.adClick.create({ data: { adId, userId: userId ?? null } });
  await bump(adId, { clicks: 1, ...(earlierToday ? {} : { uniqueClicks: 1 }) }, now);
  return { url, counted: true };
};

// ── Admin side ───────────────────────────────────────────────────────────────
const totalsFor = async (adIds) => {
  if (!adIds.length) return new Map();
  const rows = await prisma.adDailyStat.groupBy({ by: ['adId'], where: { adId: { in: adIds } }, _sum: { impressions: true, clicks: true, uniqueClicks: true } });
  return new Map(rows.map((r) => [r.adId, { impressions: r._sum.impressions ?? 0, clicks: r._sum.clicks ?? 0, uniqueClicks: r._sum.uniqueClicks ?? 0 }]));
};
const ctr = (impressions, clicks) => (impressions > 0 ? Math.round((clicks / impressions) * 10000) / 100 : 0); // percent, 2 dp

/** Where an ad stands for staff: draft/paused, scheduled, live or ended. */
const liveState = (ad, now = new Date()) => {
  if (ad.status === 'DRAFT') return 'DRAFT';
  if (ad.status === 'PAUSED') return 'PAUSED';
  if (ad.startsAt && new Date(ad.startsAt) > now) return 'SCHEDULED';
  if (ad.endsAt && new Date(ad.endsAt) <= now) return 'ENDED';
  return 'LIVE';
};

const withStats = (ad, totals, now) => {
  const t = totals.get(ad.id) ?? { impressions: 0, clicks: 0, uniqueClicks: 0 };
  return { ...ad, liveState: liveState(ad, now), stats: { ...t, ctr: ctr(t.impressions, t.clicks) } };
};

const listAdmin = async ({ status = null, now = new Date() } = {}) => {
  const rows = await prisma.advert.findMany({ where: status && STATUSES.includes(status) ? { status } : {}, orderBy: [{ displayOrder: 'desc' }, { createdAt: 'desc' }], take: 500 });
  const totals = await totalsFor(rows.map((r) => r.id));
  const ads = rows.map((r) => withStats(r, totals, now));
  const sum = (k) => ads.reduce((n, a) => n + a.stats[k], 0);
  return { ads, summary: { total: ads.length, live: ads.filter((a) => a.liveState === 'LIVE').length, impressions: sum('impressions'), clicks: sum('clicks'), uniqueClicks: sum('uniqueClicks'), ctr: ctr(sum('impressions'), sum('clicks')) }, rotationSeconds: rotationSeconds() };
};

const getAdmin = async (id, { days = 30, now = new Date() } = {}) => {
  const ad = await prisma.advert.findUnique({ where: { id } });
  if (!ad) throw new AppError('Ad not found.', 404);
  const since = dayStart(new Date(now.getTime() - (Math.min(90, Math.max(1, Number(days) || 30)) - 1) * 86400000));
  const [daily, totals] = await Promise.all([
    prisma.adDailyStat.findMany({ where: { adId: id, day: { gte: since } }, orderBy: { day: 'asc' } }),
    totalsFor([id]),
  ]);
  return { ad: withStats(ad, totals, now), daily: daily.map((d) => ({ day: d.day, impressions: d.impressions, clicks: d.clicks, uniqueClicks: d.uniqueClicks })) };
};

/** An ad can only go live with everything a customer needs to see and tap. */
const assertCanGoLive = (ad, now = new Date()) => {
  if (!ad.title || !ad.advertiserName) throw new AppError('Add a title and the advertiser’s name before activating.', 409);
  if (!safeHttpsUrl(ad.imageUrl)) throw new AppError('Add an image before activating.', 409);
  if (!safeHttpsUrl(ad.destinationUrl)) throw new AppError('Add the advertiser’s https link before activating.', 409);
  if (ad.endsAt && new Date(ad.endsAt) <= now) throw new AppError('This ad’s end date has already passed. Change it before activating.', 409);
};

const createAd = async ({ input, actor, req }) => {
  const data = validateAdInput(input);
  const ad = await prisma.advert.create({ data: { ...data, status: 'DRAFT', createdById: actor, updatedById: actor } });
  await logActivity({ userId: actor, action: 'ad_created', entityType: 'Advert', entityId: ad.id, details: { title: ad.title, advertiser: ad.advertiserName }, req });
  return ad;
};

const updateAd = async ({ id, input, actor, req }) => {
  const existing = await prisma.advert.findUnique({ where: { id } });
  if (!existing) throw new AppError('Ad not found.', 404);
  const data = validateAdInput(input, { partial: true });
  const merged = { ...existing, ...data };
  if (merged.startsAt && merged.endsAt && new Date(merged.endsAt) <= new Date(merged.startsAt)) throw new AppError('The end date must be after the start date.', 400);
  if (existing.status === 'ACTIVE') assertCanGoLive(merged);   // an edit must not leave a live ad broken
  const ad = await prisma.advert.update({ where: { id }, data: { ...data, updatedById: actor } });
  await logActivity({ userId: actor, action: 'ad_updated', entityType: 'Advert', entityId: id, details: { fields: Object.keys(data) }, req });
  return ad;
};

const setStatus = async ({ id, status, actor, req }) => {
  if (!STATUSES.includes(status)) throw new AppError('Unknown status.', 400);
  const existing = await prisma.advert.findUnique({ where: { id } });
  if (!existing) throw new AppError('Ad not found.', 404);
  if (status === 'ACTIVE') assertCanGoLive(existing);
  const ad = await prisma.advert.update({ where: { id }, data: { status, updatedById: actor } });
  await logActivity({ userId: actor, action: `ad_${status.toLowerCase()}`, entityType: 'Advert', entityId: id, details: { from: existing.status, to: status }, req });
  return ad;
};

const deleteAd = async ({ id, actor, req }) => {
  const existing = await prisma.advert.findUnique({ where: { id } });
  if (!existing) throw new AppError('Ad not found.', 404);
  if (existing.status === 'ACTIVE') throw new AppError('Pause this ad before deleting it.', 409);
  await prisma.advert.delete({ where: { id } });   // stats and click rows go with it
  await logActivity({ userId: actor, action: 'ad_deleted', entityType: 'Advert', entityId: id, details: { title: existing.title }, req });
  return { id, deleted: true };
};

module.exports = {
  STATUSES, MAX, MAX_SERVED, rotationSeconds, safeHttpsUrl, validateAdInput, isServable, toCustomerAd, buildOutboundUrl,
  impressionSeen, listForCustomer, recordImpressions, trackClick, liveState, ctr, listAdmin, getAdmin, assertCanGoLive,
  createAd, updateAd, setStatus, deleteAd,
};
