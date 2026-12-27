'use strict';
// The public page for one live route, built to be shared on WhatsApp, X, Instagram and Facebook (preview card via Open Graph tags).
// Shows only what is already public in the app search: the two places, days, times and the seat price. No driver name, plate or phone.
const baseUrl = () => String(process.env.PUBLIC_API_URL || process.env.API_PUBLIC_URL || 'https://api.runserv.org').replace(/\/+$/, '');
const siteUrl = () => String(process.env.PUBLIC_SITE_URL || 'https://runserv.org').replace(/\/+$/, '');
const esc = (v) => String(v ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const DAYS = ['Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat', 'Sun'];
const dayText = (mask) => { const on = DAYS.filter((_, i) => mask & (1 << i)); if (on.length === 7) return 'Every day'; if (on.join() === 'Mon,Tue,Wed,Thu,Fri') return 'Weekdays'; return on.join(', '); };
const money = (n, c) => `${c} ${Number(n).toLocaleString('en-US')}`;

const shareUrl = (routeId) => `${baseUrl()}/api/tag/share/route/${encodeURIComponent(routeId)}`;

const load = async (prisma, id) => {
  const r = await prisma.tagRoute.findUnique({ where: { id }, select: { id: true, status: true, womenOnly: true, originLabel: true, destLabel: true, daysOfWeek: true, outboundTime: true, returnTime: true, seatPrice: true, returnSeatPrice: true, currency: true, seats: true, distanceKm: true } });
  return r && r.status === 'ACTIVE' && r.womenOnly !== true ? r : null;   // women-only routes are never shown publicly
};

const html = (r) => {
  const title = `${r.originLabel} to ${r.destLabel} on Runserv Tag along`;
  const price = money(r.seatPrice, r.currency);
  const desc = `Share a ride. ${dayText(r.daysOfWeek)}, leaves ${r.outboundTime}${r.returnTime ? `, back ${r.returnTime}` : ''}. Seats from ${price}. Pay from your wallet, no cash in the car.`;
  const link = shareUrl(r.id);
  return `<!doctype html><html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>${esc(title)}</title>
<meta name="description" content="${esc(desc)}"><link rel="canonical" href="${esc(link)}">
<meta property="og:type" content="website"><meta property="og:site_name" content="Runserv"><meta property="og:title" content="${esc(title)}"><meta property="og:description" content="${esc(desc)}"><meta property="og:url" content="${esc(link)}"><meta property="og:image" content="${esc(siteUrl())}/assets/tag-along-share.png">
<meta name="twitter:card" content="summary_large_image"><meta name="twitter:title" content="${esc(title)}"><meta name="twitter:description" content="${esc(desc)}">
<style>body{font-family:Arial,sans-serif;margin:0;background:#0f1115;color:#fff}main{max-width:480px;margin:0 auto;padding:28px 20px}h1{font-size:26px;line-height:1.2;margin:8px 0 4px}p{color:#c9ccd3;margin:6px 0}.card{background:#1a1d24;border-radius:16px;padding:18px;margin-top:18px}.row{display:flex;justify-content:space-between;padding:6px 0;border-bottom:1px solid #2a2e38}.row:last-child{border:0}.btn{display:block;text-align:center;background:#F26B1D;color:#fff;font-weight:700;text-decoration:none;border-radius:12px;padding:14px;margin-top:20px}small{color:#8a8f9a}</style></head>
<body><main><small>RUNSERV TAG ALONG</small><h1>${esc(r.originLabel)} to ${esc(r.destLabel)}</h1><p>A seat in a driver's car on a route they already drive.</p>
<div class="card"><div class="row"><span>Days</span><b>${esc(dayText(r.daysOfWeek))}</b></div><div class="row"><span>Leaves</span><b>${esc(r.outboundTime)}</b></div>${r.returnTime ? `<div class="row"><span>Returns</span><b>${esc(r.returnTime)}</b></div>` : ''}<div class="row"><span>Seat from</span><b>${esc(price)}</b></div>${r.distanceKm ? `<div class="row"><span>Distance</span><b>${esc(Math.round(r.distanceKm))} km</b></div>` : ''}</div>
<a class="btn" href="${esc(siteUrl())}/tag-along.html?route=${encodeURIComponent(r.id)}">Open in the Runserv app</a>
<p><small>Pay from your Runserv wallet. The driver never collects cash. The exact price, pickup points and trip times are shown in the app.</small></p></main></body></html>`;
};

module.exports = { load, html, shareUrl, dayText };
