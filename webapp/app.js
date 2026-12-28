const API = 'https://api.runserv.org/api';
const $ = (s) => document.querySelector(s);
const esc = (v) => String(v ?? '').replace(/[&<>"']/g, (c) => `&#${c.charCodeAt(0)};`);
const money = (n, c = 'NGN') => `${esc(c)} ${Number(n || 0).toLocaleString()}`;
const day = (d) => new Date(d).toLocaleDateString('en-GB', { dateStyle: 'medium' });
const say = (t) => { $('#msg').textContent = t || ''; if (t) scrollTo(0, 0); };
const show = (html) => { $('#view').innerHTML = html; };
let token = localStorage.getItem('rs_token');

async function api(path, body, headers = {}) {
  const r = await fetch(API + path, { method: body ? 'POST' : 'GET', headers: { 'Content-Type': 'application/json', ...(token && { Authorization: `Bearer ${token}` }), ...headers }, body: body && JSON.stringify(body) });
  const j = await r.json().catch(() => ({}));
  if (r.status === 401 && token) { token = null; localStorage.removeItem('rs_token'); route(); }
  if (!r.ok) throw Object.assign(new Error(j.message || j.errors?.[0]?.msg || 'Something went wrong. Try again.'), { code: j.code });
  return j.requiresOtp ? { ...j.data, requiresOtp: true } : j.data;
}
// Runs an action once; a second tap while it is running does nothing.
let busy = false;
const run = async (fn) => { if (busy) return; busy = true; say(''); try { await fn(); } catch (e) { say(e.message); } busy = false; };
const form = (html, submit) => { show(`<form>${html}</form>`); $('#view form').onsubmit = (e) => { e.preventDefault(); run(() => submit(Object.fromEntries(new FormData(e.target)))); }; };
const field = (name, label, type = 'text', extra = 'required') => `<label>${label}<input name="${name}" type="${type}" ${extra}></label>`;

function signedIn(d) { token = d.token; localStorage.setItem('rs_token', token); location.hash = '#/'; route(); }
function afterAuth(d) {
  if (!d.requiresOtp) return signedIn(d);
  form(`<h1>Enter your code</h1><p>Sent to ${esc(d.maskedContact || 'you')}.</p>${field('code', '6-digit code', 'text', 'required inputmode="numeric" maxlength="6"')}<button>Confirm</button>`,
    async (f) => signedIn(await api('/auth/verify-otp', { code: f.code, tempToken: d.tempToken })));
}
function login() {
  form(`<h1>Sign in to book trips</h1><p>Use the same details as the Runserv app.</p>${field('id', 'Email or phone')}${field('password', 'Password', 'password')}<button>Sign in</button> <a href="#/join">Create an account</a>`,
    async (f) => afterAuth(await api('/auth/login', { [f.id.includes('@') ? 'email' : 'phone']: f.id.trim(), password: f.password })));
}
function join() {
  form(`<h1>Create your account</h1><p>It works in the app too.</p>${field('firstName', 'First name')}${field('lastName', 'Last name')}${field('email', 'Email', 'email')}${field('phone', 'Phone number', 'tel')}${field('password', 'Password (8 or more)', 'password', 'required minlength="8"')}<button>Create account</button> <a href="#/">Sign in instead</a>`,
    async (f) => afterAuth(await api('/auth/register', { ...f, role: 'CUSTOMER', countryCode: 'NG' })));
}
function verifyPhone(back) {
  form(`<h1>Verify your phone</h1><p>Needed once before you book.</p>${field('phone', 'Phone number', 'tel')}<button>Send code</button>`, async (f) => {
    const d = await api('/auth/phone/request', { phone: f.phone, countryCode: 'NG' });
    form(`<h1>Enter your code</h1>${field('code', 'Code')}<button>Verify</button>`, async (g) => { await api('/auth/phone/verify', { code: g.code, tempToken: d.tempToken }); back(); });
  });
}

async function trips() {
  const { events } = await api('/travel/events');
  show(`<h1>Where to next?</h1>${events.map((e) => `<a class="ticket" href="#/trip/${esc(e.id)}">${e.coverUrl ? `<img src="${esc(e.coverUrl)}" alt="">` : ''}<h2>${esc(e.title)}</h2>${esc(e.city)}, ${day(e.startAt)}<div class="stub">${money(e.price, e.currency)}. ${e.soldOut ? 'Sold out' : `${e.seatsLeft} seats left`}</div></a>`).join('') || '<p>No trips are open yet. Check back soon.</p>'}`);
}
async function trip(id) {
  const [{ event: e }, t] = await Promise.all([api(`/travel/events/${id}`), api('/travel/terms')]);
  const terms = t.accepted || !t.terms ? '' : `<details><summary>${esc(t.terms.title)}</summary><p>${esc(t.terms.intro)}</p>${t.terms.sections.map((s) => `<h3>${esc(s.h)}</h3>${s.p.map((p) => `<p>${esc(p)}</p>`).join('')}`).join('')}</details><label><input type="checkbox" required style="width:auto"> I accept the booking terms</label><br>`;
  form(`<h1>${esc(e.title)}</h1><p>${esc(e.city)}, ${day(e.startAt)}. Organised by ${esc(e.organiser)}.</p><p>${esc(e.description)}</p><p>Includes: ${esc((e.includes || []).join(', ') || 'see description')}</p><div class="ticket"><b>${money(e.price, e.currency)} per seat</b></div>${e.isInternational ? '<p>Passport details and documents are added in the Runserv app.</p>' : ''}${e.soldOut ? '<p>Sold out.</p>' : `${field('qty', 'Seats', 'number', 'required min="1" max="10" value="1"')}${terms}<button>Hold my seats</button>`}`, async (f) => {
    if (terms) await api('/travel/terms/accept', { version: t.terms.version });
    try { const { booking } = await api(`/travel/events/${e.id}/hold`, { qty: Number(f.qty) }); location.hash = `#/booking/${booking.id}`; }
    catch (x) { if (x.code !== 'TRAVEL_PHONE_REQUIRED') throw x; verifyPhone(route); }
  });
}
async function mine() {
  const [a, b] = await Promise.all([api('/travel/bookings'), api('/travel/bookings?scope=past')]);
  show(`<h1>My trips</h1>${[...a.bookings, ...b.bookings].map((k) => `<a class="ticket" href="#/booking/${esc(k.id)}"><b>${esc(k.event?.title)}</b><br>${esc(k.ref)}, ${esc(k.status.toLowerCase())}<div class="stub">Left to pay: ${money(k.outstanding, k.currency)}</div></a>`).join('') || '<p>No bookings yet. <a href="#/">Find a trip</a>.</p>'}`);
}
async function booking(id) {
  const { booking: b } = await api(`/travel/bookings/${id}`);
  const first = b.paidTotal > 0 ? b.outstanding : (b.planAvailable ? b.depositAmount : b.outstanding);
  const key = crypto.randomUUID(); // reused if this same payment is retried, so it cannot charge twice
  form(`<h1>${esc(b.event?.title)}</h1><div class="ticket">Booking ${esc(b.ref)}, ${b.qty} seat(s), ${esc(b.status.toLowerCase())}<div class="stub">Total ${money(b.total, b.currency)}<br>Paid ${money(b.paidTotal, b.currency)}<br>Left ${money(b.outstanding, b.currency)}</div></div>${b.outstanding > 0 ? `${field('amount', 'Pay from your wallet', 'number', `required min="1" step="any" value="${Number(first)}"`)}${field('pin', 'Transaction PIN (if you have one)', 'password', 'inputmode="numeric"')}<button>Pay</button> <a href="#/wallet">Add money</a>` : ''}<p>To cancel, transfer a seat or get help, open this booking in the Runserv app.</p>`,
    async (f) => { await api(`/travel/bookings/${id}/pay`, { amount: Number(f.amount), idempotencyKey: key }, f.pin ? { 'x-txn-pin': f.pin } : {}); await booking(id); });
}
async function wallet() {
  const d = await api('/wallet'); const w = d.wallet || d; const ref = localStorage.getItem('rs_topup');
  form(`<h1>Wallet</h1><div class="ticket"><b>${money(w.balance, w.currency)}</b></div>${field('amount', 'Amount to add', 'number', 'required min="100"')}<button>Add money</button>${ref ? ' <button type="button" id="check">I have paid, check it</button>' : ''}<p id="pay"></p>`, async (f) => {
    const t = await api('/wallet/topup/start', { amount: Number(f.amount) });
    if (!/^https:\/\//.test(t.checkoutUrl)) throw new Error('Could not open the payment page.');
    localStorage.setItem('rs_topup', t.reference);
    await wallet();
    $('#pay').innerHTML = `<a class="btn" target="_blank" rel="noopener" href="${esc(t.checkoutUrl)}">Open secure payment page</a>`;
  });
  if (ref) $('#check').onclick = () => run(async () => { const r = await api('/wallet/topup/confirm', { reference: ref }); if (r.status === 'COMPLETED' || r.status === 'FAILED') { localStorage.removeItem('rs_topup'); await wallet(); } say(r.status === 'COMPLETED' ? '' : r.message || 'Not confirmed yet. Try again shortly.'); });
}

function route() {
  const [, page = '', id] = location.hash.split('/'); say('');
  if (page === 'out') { token = null; localStorage.clear(); location.hash = '#/'; return; }
  if (!token) return page === 'join' ? join() : login();
  show('<p>Loading…</p>');
  const id2 = encodeURIComponent(id || '');
  const go = { trip: () => trip(id2), booking: () => booking(id2), mine, wallet }[page] || trips;
  go().catch((e) => { show(''); say(e.message); });
}
addEventListener('hashchange', route);
route();
