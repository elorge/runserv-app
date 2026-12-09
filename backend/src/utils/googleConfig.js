// backend/src/utils/googleConfig.js — which Google OAuth client IDs this server trusts, and why a token was refused.
'use strict';
const jwt = require('jsonwebtoken');

/** Every client ID we accept as the token's audience: web + iOS + Android of BOTH store apps (customer and driver). */
const googleAudiences = (env = process.env) =>
  String(env.GOOGLE_CLIENT_IDS || env.GOOGLE_CLIENT_ID || '').split(',').map((x) => x.trim()).filter(Boolean);

const mask = (id) => (id && id.length > 18 ? `${id.slice(0, 10)}…${id.slice(-26)}` : id || '(none)');

/**
 * A log line that says WHY Google verification failed, without ever including the token. The library's message
 * ("Wrong recipient…", "Token used too late…", "Invalid token signature…") is kept, and for a wrong-audience failure we add
 * the client ID the token was issued for (an ID is not a secret) so a missing entry in GOOGLE_CLIENT_IDS is obvious.
 */
const describeGoogleFailure = (err, idToken, audience = googleAudiences()) => {
  const reason = String(err?.message || err || 'unknown error').split('\n')[0].slice(0, 200);
  let aud = null;
  try { aud = jwt.decode(String(idToken || ''))?.aud ?? null; } catch { /* not a JWT at all */ }
  if (aud === null) return `${reason} (the value sent is not a readable Google ID token)`;
  const listed = audience.includes(aud);
  return `${reason} | token issued for client ${mask(aud)} | ${listed ? 'that client IS in GOOGLE_CLIENT_IDS (check expiry/clock)' : `that client is NOT in GOOGLE_CLIENT_IDS (${audience.length} configured) — add it`}`;
};

/** One line for server start-up: is Google sign-in usable? Null when it is. */
const googleStartupWarning = (env = process.env) =>
  googleAudiences(env).length
    ? null
    : 'Google sign-in is NOT configured: GOOGLE_CLIENT_IDS is empty, so "Continue with Google" will fail in both apps. List the web, iOS and Android client IDs of the customer AND driver apps, comma-separated.';

module.exports = { googleAudiences, describeGoogleFailure, googleStartupWarning };
