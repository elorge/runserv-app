// mobile/src/utils/adverts.js — pure helpers for the Home-screen ads carousel (no React, easy to test).
import { isSafeOutboundUrl } from './offers';

export const MAX_ADS = 8;
export const DEFAULT_ROTATION_SECONDS = 5;

/** Milliseconds each ad stays on screen. The server sends seconds; anything odd falls back to 5 and is kept readable (3–30). */
export const rotationMs = (seconds) => {
  const n = Number(seconds);
  const s = Number.isFinite(n) && n > 0 ? Math.min(30, Math.max(3, Math.round(n))) : DEFAULT_ROTATION_SECONDS;
  return s * 1000;
};

/**
 * What the carousel will show: only ads that have everything needed to draw them (an id, a headline, an https image),
 * no duplicates, at most MAX_ADS, in the order the server chose. Anything else is dropped rather than shown broken.
 */
export const cleanAds = (list) => {
  if (!Array.isArray(list)) return [];
  const seen = new Set();
  const out = [];
  for (const a of list) {
    if (!a || typeof a.id !== 'string' || !a.id || seen.has(a.id)) continue;
    if (typeof a.title !== 'string' || !a.title.trim()) continue;
    if (!isSafeOutboundUrl(a.imageUrl)) continue;
    seen.add(a.id);
    out.push({
      id: a.id,
      title: a.title.trim(),
      subtitle: typeof a.subtitle === 'string' && a.subtitle.trim() ? a.subtitle.trim() : null,
      advertiserName: typeof a.advertiserName === 'string' ? a.advertiserName.trim() : '',
      imageUrl: a.imageUrl,
      ctaLabel: typeof a.ctaLabel === 'string' && a.ctaLabel.trim() ? a.ctaLabel.trim() : null,
    });
    if (out.length >= MAX_ADS) break;
  }
  return out;
};

/** The slide after this one, wrapping to the first. */
export const nextIndex = (index, count) => (count > 0 ? (index + 1) % count : 0);

/** A slide index that is always inside the list (the list can shrink after a refresh or an ad being withdrawn). */
export const clampIndex = (index, count) => (count > 0 ? Math.min(Math.max(0, index | 0), count - 1) : 0);

/**
 * Should the carousel swipe on by itself right now? Never for a single ad, never while the customer is touching it, never
 * when the screen or app is in the background, and never for people who asked their phone to reduce motion.
 */
export const shouldAutoAdvance = ({ count, dragging = false, screenActive = true, appActive = true, reduceMotion = false }) =>
  count > 1 && !dragging && screenActive && appActive && !reduceMotion;

/**
 * Remembers which ads were already reported as seen, so a swipe back and forth or a screen refresh does not send the same
 * impression again. The server also counts at most one per customer per ad per hour; this just saves the requests.
 */
export const createImpressionLedger = (ttlMs = 60 * 60 * 1000) => {
  const at = new Map();
  return {
    /** Of these ids, the ones not reported within the window. They are marked as reported. */
    take(ids, now = Date.now()) {
      const fresh = [];
      for (const id of new Set(ids)) {
        const t = at.get(id);
        if (t === undefined || now - t >= ttlMs) { at.set(id, now); fresh.push(id); }
      }
      return fresh;
    },
    /** A report that failed to send can be tried again. */
    forget(ids) { for (const id of ids) at.delete(id); },
  };
};

/** True when a failed request means "this ad is gone" (withdrawn, ended or not for this market). */
export const isGoneError = (e) => e?.status === 404 || e?.statusCode === 404 || e?.response?.status === 404;
