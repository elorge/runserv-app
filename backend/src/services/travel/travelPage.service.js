'use strict';
// Public share page for one event: /e/:slug (preview card on WhatsApp, X, Instagram, Facebook). Only fields already public in the app.
const esc = (v) => String(v ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const base = () => String(process.env.PUBLIC_API_URL || process.env.API_PUBLIC_URL || 'https://api.runserv.org').replace(/\/+$/, '');
const site = () => String(process.env.PUBLIC_SITE_URL || 'https://runserv.org').replace(/\/+$/, '');
const shareUrl = (slug) => `${base()}/e/${encodeURIComponent(slug)}`;
const load = (prisma, slug) => prisma.travelEvent.findFirst({ where: { slug, status: { in: ['PUBLISHED', 'CLOSED'] } }, select: { slug: true, title: true, summary: true, coverUrl: true, city: true, startAt: true, price: true, currency: true, capacity: true, seatsTaken: true, status: true } });
const html = (e, { group } = {}) => {
  const when = new Date(e.startAt).toLocaleDateString('en-GB', { day: 'numeric', month: 'long', year: 'numeric', timeZone: 'Africa/Lagos' });
  const price = `${e.currency} ${Number(e.price).toLocaleString('en-US')}`;
  const left = Math.max(0, e.capacity - e.seatsTaken);
  const desc = `${e.summary ? `${e.summary} ` : ''}${when}${e.city ? `, ${e.city}` : ''}. From ${price}. Pay small small from your wallet.`;
  const img = e.coverUrl && /^https:\/\//.test(e.coverUrl) ? e.coverUrl : `${site()}/assets/tag-along-share.png`;
  const link = shareUrl(e.slug);
  return `<!doctype html><html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>${esc(e.title)} | Runserv Travel</title>
<meta name="description" content="${esc(desc)}"><link rel="canonical" href="${esc(link)}">
<meta property="og:type" content="website"><meta property="og:site_name" content="Runserv"><meta property="og:title" content="${esc(e.title)}"><meta property="og:description" content="${esc(desc)}"><meta property="og:url" content="${esc(link)}"><meta property="og:image" content="${esc(img)}">
<meta name="twitter:card" content="summary_large_image"><meta name="twitter:title" content="${esc(e.title)}"><meta name="twitter:description" content="${esc(desc)}">
<style>body{font-family:Arial,sans-serif;margin:0;background:#0f1115;color:#fff}main{max-width:480px;margin:0 auto;padding:20px}img{width:100%;border-radius:16px;display:block}h1{font-size:26px;margin:14px 0 4px}p{color:#c9ccd3}.card{background:#1a1d24;border-radius:16px;padding:16px;margin-top:16px}.row{display:flex;justify-content:space-between;padding:6px 0;border-bottom:1px solid #2a2e38}.row:last-child{border:0}.btn{display:block;text-align:center;background:#F26B1D;color:#fff;font-weight:700;text-decoration:none;border-radius:12px;padding:14px;margin-top:18px}small{color:#8a8f9a}</style></head>
<body><main>${e.coverUrl && /^https:\/\//.test(e.coverUrl) ? `<img src="${esc(e.coverUrl)}" alt="">` : ''}<small>RUNSERV TRAVEL</small><h1>${esc(e.title)}</h1>${e.summary ? `<p>${esc(e.summary)}</p>` : ''}
<div class="card"><div class="row"><span>When</span><b>${esc(when)}</b></div>${e.city ? `<div class="row"><span>Where</span><b>${esc(e.city)}</b></div>` : ''}<div class="row"><span>From</span><b>${esc(price)}</b></div><div class="row"><span>Seats left</span><b>${e.status === 'PUBLISHED' ? left : 'Sales closed'}</b></div>${group ? '<div class="row"><span>Group</span><b>You were invited. Book your own seat.</b></div>' : ''}</div>
<a class="btn" href="${esc(site())}/?travel=${encodeURIComponent(e.slug)}${group ? `&g=${encodeURIComponent(group)}` : ''}">Open in the Runserv app</a></main></body></html>`;
};
module.exports = { load, html, shareUrl };
