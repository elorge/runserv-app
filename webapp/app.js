const API = 'https://api.runserv.org/api';
const $ = (s) => document.querySelector(s);
const esc = (v) => String(v ?? '').replace(/[&<>"']/g, (c) => `&#${c.charCodeAt(0)};`);
const money = (n, c = 'NGN') => `${esc(c)} ${Number(n || 0).toLocaleString()}`;
const hhmm = (d) => new Date(d).toLocaleTimeString('en-GB', { hour: '2-digit', minute: '2-digit' });
const day = (d) => new Date(d).toLocaleDateString('en-GB', { dateStyle: 'medium' });
const say = (t) => { $('#msg').textContent = t || ''; $('#msg').hidden = !t; if (t) scrollTo(0, 0); };
const show = (html) => { $('#view').innerHTML = html; };
let token = localStorage.getItem('rs_token');

async function api(path, body, headers = {}, method) {
  const r = await fetch(API + path, { method: method || (body !== undefined ? 'POST' : 'GET'), headers: { 'Content-Type': 'application/json', ...(token && { Authorization: `Bearer ${token}` }), ...headers }, body: body !== undefined ? JSON.stringify(body) : undefined });
  const j = await r.json().catch(() => ({}));
  if (r.status === 401 && token) { token = null; localStorage.removeItem('rs_token'); route(); }
  if (!r.ok) throw Object.assign(new Error(j.message || j.errors?.[0]?.msg || 'Something went wrong. Try again.'), { code: j.code });
  return j.requiresOtp ? { ...j.data, requiresOtp: true } : j.data;
}
const appBanner = () => `<div class="ticket"><b>Get the best experience in the app</b><br>For live tracking, SOS, trip sharing and notifications, get the Runserv app from Google Play or the App Store and sign in with the same email or phone number and password you use here.<div class="stub"><a class="btn" href="https://runserv.org/app/" target="_blank" rel="noopener">Get the app</a></div></div>`;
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

// ---------- Google sign-in ----------
// Paste the WEB client ID from Google Cloud Console (the same one listed in the backend GOOGLE_CLIENT_IDS). Empty = no Google button.
const GOOGLE_CLIENT_ID = '33118178377-agamvhk4aosd532qknv36v38rv2qrbee.apps.googleusercontent.com';
let gsiLoading;
const loadGsi = () => gsiLoading || (gsiLoading = new Promise((res, rej) => {
  const el = document.createElement('script'); el.src = 'https://accounts.google.com/gsi/client'; el.async = true;
  el.onload = res; el.onerror = () => rej(new Error('Could not load Google sign-in.')); document.head.appendChild(el);
}));
async function addGoogle() {
  if (!GOOGLE_CLIENT_ID) return;
  try {
    await loadGsi();
    const box = document.createElement('div'); box.id = 'g_btn'; box.className = 'gbox';
    const or = document.createElement('div'); or.className = 'or'; or.innerHTML = '<span>or</span>';
    $('#view form button.wide').after(or, box);
    window.google.accounts.id.initialize({ client_id: GOOGLE_CLIENT_ID, callback: (r) => run(async () => afterAuth(await api('/auth/google', { idToken: r.credential }))) });
    window.google.accounts.id.renderButton(box, { theme: 'outline', size: 'large', text: 'continue_with', width: 300 });
  } catch (_) { /* password sign-in still works */ }
}

function login() {
  form(`<div class="authhead"><img class="mark" src="assets/logo.webp" alt="Runserv" width="130" height="44"><h1>Welcome back</h1><p>Sign in with the same details you use in the Runserv app.</p></div>${field('id', 'Email or phone', 'text', 'required autocomplete="username"')}${field('password', 'Password', 'password', 'required autocomplete="current-password"')}<button class="wide">Sign in</button><p class="alt">New to Runserv? <a href="#/join">Create an account</a></p>`,
    async (f) => afterAuth(await api('/auth/login', { [f.id.includes('@') ? 'email' : 'phone']: f.id.trim(), password: f.password })));
  addGoogle();
}
function join() {
  form(`<div class="authhead"><img class="mark" src="assets/logo.webp" alt="Runserv" width="130" height="44"><h1>Create your account</h1><p>One account for the website and the Runserv app.</p></div><div class="two">${field('firstName', 'First name')}${field('lastName', 'Last name')}</div>${field('email', 'Email', 'email')}${field('phone', 'Phone number', 'tel')}${field('password', 'Password (8 or more characters)', 'password', 'required minlength="8" autocomplete="new-password"')}<button class="wide">Create account</button><p class="alt">Already have an account? <a href="#/">Sign in</a></p>`,
    async (f) => afterAuth(await api('/auth/register', { ...f, role: 'CUSTOMER', countryCode: 'NG' })));
  addGoogle();
}
function verifyPhone(back) {
  form(`<h1>Verify your phone</h1><p>Needed once before you book.</p>${field('phone', 'Phone number', 'tel')}<button>Send code</button>`, async (f) => {
    const d = await api('/auth/phone/request', { phone: f.phone, countryCode: 'NG' });
    if (d.saved) { show('<h1>Phone saved</h1><p>Phone codes are not switched on yet, so we cannot verify your number here. Please write to support@runserv.org and we will help you book.</p>'); return; }
    form(`<h1>Enter your code</h1><p>Sent to ${esc(d.maskedContact || 'your phone')}.</p>${field('code', 'Code', 'text', 'required inputmode="numeric"')}<button>Verify</button>`,
      async (g) => { await api('/auth/phone/verify', { code: g.code, tempToken: d.tempToken, phoneToken: d.phoneToken }); back(); });
  });
}

async function home() {
  const [wl, tb, tg] = await Promise.all([api('/wallet').catch(() => null), api('/travel/bookings').catch(() => ({ bookings: [] })), api('/tag/bookings').catch(() => ({ bookings: [] }))]);
  const w = wl && (wl.wallet || wl);
  const next = [...(tb.bookings || []).map((k) => [`booking/${k.id}`, k.event?.title, k.ref, k.status]), ...(tg.bookings || []).map((k) => [`ridebooking/${k.id}`, `${k.trip?.from?.label} to ${k.trip?.to?.label}`, k.reference, k.status])].slice(0, 3);
  const card = (href, img, title, text, out) => `<a class="ticket svc" href="${href}"${out ? ' target="_blank" rel="noopener"' : ''}><div class="art"><img src="assets/${img}.png" alt=""></div><b>${title}</b><span>${text}</span></a>`;
  show(`<section class="hero"><div><h1>Where to next?</h1><p>Trips, events and shared rides, paid from one wallet.</p><a class="btn" href="#/travel">Explore trips</a></div><img src="assets/hero_customer.jpg" alt=""></section>
<div class="cards">${card('#/travel', 'van', 'Travel and events', 'Hold your seat on group trips.')}${card('#/ride', 'car_blue', 'Tag along', 'Share a ride going your way.')}${card('https://runserv.org/app/', 'motorcycle', 'Deliveries', 'Send packages in the Runserv app.', true)}</div>
${w ? `<div class="ticket balance">Wallet balance<b>${money(w.balance, w.currency)}</b><a class="btn" href="#/wallet">Add money</a></div>` : ''}
<h3>Your bookings</h3>${next.map(([u, t, r, s]) => `<a class="ticket" href="#/${esc(u)}"><b>${esc(t)}</b><br><small>${esc(r)}, ${esc(String(s).toLowerCase())}</small></a>`).join('') || '<p>Nothing booked yet. Pick a trip or find a ride to get started.</p>'}`);
}
async function trips() {
  const { events } = await api('/travel/events');
  show(`<h1>Travel and events</h1><div class="grid">${events.map((e) => `<a class="ticket" href="#/trip/${esc(e.id)}">${e.coverUrl ? `<img src="${esc(e.coverUrl)}" alt="">` : '<div class="cover"></div>'}<h2>${esc(e.title)}</h2>${esc(e.city)}, ${day(e.startAt)}<div class="stub">${money(e.price, e.currency)}. ${e.soldOut ? 'Sold out' : `${e.seatsLeft} seats left`}</div></a>`).join('') || '<p>No trips are open yet. Check back soon.</p>'}</div>`);
}
async function trip(id) {
  const [{ event: e }, t] = await Promise.all([api(`/travel/events/${id}`), api('/travel/terms')]);
  const terms = t.accepted || !t.terms ? '' : `<details><summary>${esc(t.terms.title)}</summary><p>${esc(t.terms.intro)}</p>${t.terms.sections.map((s) => `<h3>${esc(s.h)}</h3>${s.p.map((p) => `<p>${esc(p)}</p>`).join('')}`).join('')}</details><label><input type="checkbox" required style="width:auto"> I accept the booking terms</label><br>`;
  form(`<h1>${esc(e.title)}</h1><p>${esc(e.city)}, ${day(e.startAt)}. Organised by ${esc(e.organiser)}.</p><p>${esc(e.description)}</p><p>Includes: ${esc((e.includes || []).join(', ') || 'see description')}</p><div class="ticket"><b>${money(e.price, e.currency)} per seat</b></div>${e.isInternational ? '<p>You will add passport details and documents after you book and pay your deposit.</p>' : ''}${e.soldOut ? '<p>Sold out.</p>' : `${field('qty', 'Seats', 'number', 'required min="1" max="10" value="1"')}${terms}<button>Hold my seats</button>`}`, async (f) => {
    if (terms) await api('/travel/terms/accept', { version: t.terms.version });
    try { const { booking } = await api(`/travel/events/${e.id}/hold`, { qty: Number(f.qty) }); location.hash = `#/booking/${booking.id}`; }
    catch (x) { if (x.code !== 'TRAVEL_PHONE_REQUIRED') throw x; verifyPhone(route); }
  });
}
async function mine() {
  const [a, b, tg] = await Promise.all([api('/travel/bookings'), api('/travel/bookings?scope=past'), api('/tag/bookings').catch(() => ({ bookings: [] }))]);
  const trav = [...a.bookings, ...b.bookings].map((k) => `<a class="ticket" href="#/booking/${esc(k.id)}"><b>${esc(k.event?.title)}</b><br>${esc(k.ref)}, ${esc(k.status.toLowerCase())}<div class="stub">Left to pay: ${money(k.outstanding, k.currency)}</div></a>`).join('');
  const rides = (tg.bookings || []).map((k) => `<a class="ticket" href="#/ridebooking/${esc(k.id)}"><b>${esc(k.trip?.from?.label)} to ${esc(k.trip?.to?.label)}</b><br>${esc(k.reference)}, ${esc(String(k.status).toLowerCase())}<div class="stub">${day(k.trip?.departAt)} ${hhmm(k.trip?.departAt)}</div></a>`).join('');
  show(`<h1>My bookings</h1>${trav ? `<h3>Trips and events</h3>${trav}` : ''}${rides ? `<h3>Tag along rides</h3>${rides}` : ''}${trav || rides ? '' : '<p>No bookings yet. <a href="#/travel">Find a trip</a> or <a href="#/ride">find a ride</a>.</p>'}`);
}
async function booking(id) {
  const { booking: b } = await api(`/travel/bookings/${id}`);
  const first = b.paidTotal > 0 ? b.outstanding : (b.planAvailable ? b.depositAmount : b.outstanding);
  const key = crypto.randomUUID(); // reused if this same payment is retried, so it cannot charge twice
  form(`<h1>${esc(b.event?.title)}</h1><div class="ticket">Booking ${esc(b.ref)}, ${b.qty} seat(s), ${esc(b.status.toLowerCase())}<div class="stub">Total ${money(b.total, b.currency)}<br>Paid ${money(b.paidTotal, b.currency)}<br>Left ${money(b.outstanding, b.currency)}</div></div>${b.outstanding > 0 ? `${field('amount', 'Pay from your wallet', 'number', `required min="1" step="any" value="${Number(first)}"`)}${field('pin', 'Transaction PIN (if you have one)', 'password', 'inputmode="numeric"')}<button>Pay</button> <a href="#/wallet">Add money</a> <a href="#/pin">Set a PIN</a>` : ''}<p>${b.event?.isInternational && ['RESERVED', 'PAID'].includes(b.status) ? `<a class="btn" href="#/travellers/${esc(b.id)}">Passport details and documents</a> ` : ''}${b.canTransfer ? `<a class="btn" href="#/transfer/${esc(b.id)}">Transfer my seat</a> ` : ''}${b.canCancel ? `<a class="btn" href="#/cancel/${esc(b.id)}">Cancel booking</a>` : ''}</p>${appBanner()}<p><a href="#/help/TRAVEL_BOOKING/${esc(b.id)}/${esc(b.ref)}">Get help with this booking</a>.</p>`,
    async (f) => { await api(`/travel/bookings/${id}/pay`, { amount: Number(f.amount), idempotencyKey: key }, f.pin ? { 'x-txn-pin': f.pin } : {}); await booking(id); });
}
function walletHistory(h, currency) {
  const list = h?.transactions || [];
  const isIn = (t) => t.type === 'CREDIT' || t.type === 'REFUND';
  const total = (inward) => list.filter((t) => t.status === 'COMPLETED' && isIn(t) === inward).reduce((s, t) => s + Math.abs(Number(t.amount)), 0);
  const row = (t) => `<div class="ticket tx"><div>${esc(t.description)}<small>${new Date(t.createdAt).toLocaleDateString()}${t.status === 'COMPLETED' ? '' : `, ${esc(String(t.status).toLowerCase())}`}</small></div><b class="${isIn(t) ? 'in-money' : ''}">${isIn(t) ? '+' : '−'} ${money(Math.abs(Number(t.amount)), currency)}</b></div>`;
  const body = !h ? '<p>Your history could not load. Refresh to try again.</p>' : list.length
    ? `<div class="sum"><div class="ticket">Money in<b class="in-money">${money(total(true), currency)}</b></div><div class="ticket">Money out<b>${money(total(false), currency)}</b></div></div><h3>Recent transactions</h3>${list.map(row).join('')}`
    : '<h3>Recent transactions</h3><div class="ticket">No transactions yet. Money you add and spend will show here.</div>';
  $('#view').insertAdjacentHTML('beforeend', body);
}
async function wallet() {
  const [d, h] = await Promise.all([api('/wallet'), api('/wallet/transactions?limit=20').catch(() => null)]); const w = d.wallet || d; const ref = localStorage.getItem('rs_topup');
  form(`<h1>Wallet</h1><div class="ticket balance">Wallet balance<b>${money(w.balance, w.currency)}</b></div>${field('amount', 'Amount to add', 'number', 'required min="100"')}${(w.currency || 'NGN') === 'NGN' ? `<div class="chips">${[1000, 5000, 10000, 20000].map((n) => `<button type="button" data-add="${n}">${money(n)}</button>`).join('')}</div>` : ''}<button>Add money</button>${ref ? ' <button type="button" id="check">I have paid, check it</button>' : ''}<p id="pay"></p>`, async (f) => {
    const t = await api('/wallet/topup/start', { amount: Number(f.amount) });
    if (!/^https:\/\//.test(t.checkoutUrl)) throw new Error('Could not open the payment page.');
    localStorage.setItem('rs_topup', t.reference);
    await wallet();
    $('#pay').innerHTML = `<a class="btn" target="_blank" rel="noopener" href="${esc(t.checkoutUrl)}">Open secure payment page</a>`;
  });
  document.querySelectorAll('[data-add]').forEach((b) => { b.onclick = () => { $('#view [name="amount"]').value = b.dataset.add; }; });
  walletHistory(h, w.currency);
  if (ref) $('#check').onclick = () => run(async () => { const r = await api('/wallet/topup/confirm', { reference: ref }); if (r.status === 'COMPLETED' || r.status === 'FAILED') { localStorage.removeItem('rs_topup'); await wallet(); } say(r.status === 'COMPLETED' ? '' : r.message || 'Not confirmed yet. Try again shortly.'); });
}


// ---------- Tag along: find a ride ----------
const uid = () => (crypto.randomUUID ? crypto.randomUUID() : String(Date.now()) + Math.random());
const picked = {};
function placeField(name, label) {
  return `<label>${label}<input id="in_${name}" autocomplete="off" placeholder="Type a place" required></label><div id="sg_${name}"></div><p id="ok_${name}" class="ok"></p>`;
}
function wirePlace(name, session) {
  const inp = $('#in_' + name); let timer;
  inp.oninput = () => {
    picked[name] = null; $('#ok_' + name).textContent = ''; clearTimeout(timer);
    const v = inp.value.trim(); if (v.length < 3) { $('#sg_' + name).innerHTML = ''; return; }
    timer = setTimeout(async () => {
      try {
        const d = await api('/places/autocomplete', { input: v, sessionToken: session });
        const list = d.suggestions || [];
        $('#sg_' + name).innerHTML = list.slice(0, 6).map((p, i) => `<button type="button" class="sg" data-i="${i}">${esc(p.description || p.mainText)}</button>`).join('');
        $('#sg_' + name).querySelectorAll('.sg').forEach((b) => b.onclick = () => run(async () => {
          const p = list[Number(b.dataset.i)]; let lat = p.lat, lng = p.lng;
          if (lat == null || lng == null) { const x = await api('/places/details', { placeId: p.placeId, sessionToken: session }); lat = x.lat; lng = x.lng; }
          if (lat == null || lng == null) throw new Error('Could not find that place. Try another.');
          picked[name] = { lat: Number(lat), lng: Number(lng) }; inp.value = p.description || p.mainText || inp.value;
          $('#sg_' + name).innerHTML = ''; $('#ok_' + name).textContent = 'Place chosen';
        }));
      } catch (_) { /* typing continues */ }
    }, 350);
  };
}
async function ride() {
  const cfg = await api('/tag/config').catch(() => ({ enabled: false }));
  if (!cfg.enabled) { show('<h1>Tag along</h1><p>Tag along is not open in your country yet.</p>'); return; }
  const session = uid(); picked.from = null; picked.to = null;
  const today = new Date().toISOString().slice(0, 10);
  form(`<h1>Find a ride</h1><p>Share a seat on a trip going your way.</p>${placeField('from', 'From')}${placeField('to', 'To')}${field('date', 'Date', 'date', `required min="${today}" value="${today}"`)}<button>Search rides</button>`, async (f) => {
    if (!picked.from || !picked.to) throw new Error('Pick both places from the list that appears as you type.');
    const q = new URLSearchParams({ originLat: picked.from.lat, originLng: picked.from.lng, destLat: picked.to.lat, destLng: picked.to.lng, date: f.date });
    const { trips: list } = await api('/tag/trips?' + q);
    show(`<h1>Rides on ${day(f.date)}</h1>${(list || []).map((t) => `<a class="ticket" href="#/ridetrip/${esc(t.id)}"><b>${hhmm(t.departAt)}: ${esc(t.from?.label)} to ${esc(t.to?.label)}</b><br>${money(t.total, t.currency)} per seat, ${esc(t.seatsLeft)} left${t.womenOnly ? ', women only' : ''}<div class="stub">Host ${esc(t.host?.firstName || '')}${t.vehicle ? `, ${esc(t.vehicle.colour || '')} ${esc(t.vehicle.make || '')} ${esc(t.vehicle.model || '')}` : ''}</div></a>`).join('') || '<p>No rides found for that day. Try another date, or set a ride alert in the app.</p>'}<p><a href="#/ride">Search again</a></p>`);
  });
  wirePlace('from', session); wirePlace('to', session);
}
async function rideTrip(id) {
  const [{ trip: t }, tt] = await Promise.all([api(`/tag/trips/${id}`), api('/tag/terms?role=RIDER')]);
  const terms = tt.accepted || !tt.terms ? '' : `<details><summary>${esc(tt.terms.title || 'Tag along terms')}</summary>${tt.terms.intro ? `<p>${esc(tt.terms.intro)}</p>` : ''}${(tt.terms.sections || []).map((s) => `<h3>${esc(s.h)}</h3>${(s.p || []).map((p) => `<p>${esc(p)}</p>`).join('')}`).join('')}</details><label><input type="checkbox" required style="width:auto"> I accept the Tag along terms</label><br>`;
  const pk = (t.pickups || []).filter((p) => p.id);
  const pickSel = pk.length > 1 ? `<label>Pick-up point<select name="pickupPointId">${pk.map((p) => `<option value="${esc(p.id)}">${esc(p.label)}</option>`).join('')}</select></label>` : '';
  const stops = t.stops || [];
  const stopSel = stops.length ? `<label>Drop-off<select name="stopId"><option value="">${esc(t.to?.label)}</option>${stops.map((s) => `<option value="${esc(s.id)}">${esc(s.label)}</option>`).join('')}</select></label>` : '';
  form(`<h1>${esc(t.from?.label)} to ${esc(t.to?.label)}</h1><p>${day(t.departAt)}, ${hhmm(t.departAt)}. Host ${esc(t.host?.firstName || '')}.</p><div class="ticket"><b>${money(t.total, t.currency)}</b> for one seat<div class="stub">Seat ${money(t.seatPrice, t.currency)} + service fee ${money(t.serviceFee, t.currency)}</div></div>${t.womenOnly ? '<p>Women-only ride. You must be verified in the app first.</p>' : ''}${t.full ? '<p>This ride is full.</p>' : `${pickSel}${stopSel}${field('pin', 'Transaction PIN (if you have one)', 'password', 'inputmode="numeric"')}${terms}<button>Book and pay from my wallet</button> <a href="#/wallet">Add money</a>`}`, async (f) => {
    if (terms) await api('/tag/terms/accept', { version: tt.terms.version, role: 'RIDER' });
    const body = {}; if (f.pickupPointId) body.pickupPointId = f.pickupPointId; if (f.stopId) body.stopId = f.stopId;
    const { booking: b } = await api(`/tag/trips/${id}/book`, body, f.pin ? { 'x-txn-pin': f.pin } : {});
    location.hash = `#/ridebooking/${encodeURIComponent(b.id)}`;
  });
}
async function rideBooking(id) {
  const { booking: b } = await api(`/tag/bookings/${id}`);
  show(`<h1>${esc(b.trip?.from?.label)} to ${esc(b.trip?.to?.label)}</h1><div class="ticket">Booking ${esc(b.reference)}, ${esc(String(b.status).toLowerCase())}<div class="stub">${day(b.trip?.departAt)}, ${hhmm(b.trip?.departAt)}<br>Pick-up: ${esc(b.pickup?.label || b.trip?.from?.label)}<br>Total paid ${money(b.total, b.currency)}</div></div>${b.boardingCode ? `<div class="ticket"><small>Show this code to your host when you board</small><h1>${esc(b.boardingCode)}</h1></div>` : ''}${b.trip?.vehicle ? `<p>Car: ${esc(b.trip.vehicle.colour || '')} ${esc(b.trip.vehicle.make || '')} ${esc(b.trip.vehicle.model || '')}, plate ${esc(b.trip.vehicle.plate || '')}</p>` : ''}${appBanner()}<p><a href="#/help/TAG_BOOKING/${esc(b.id)}/${esc(b.reference)}">Get help with this booking</a>. If anyone is in danger, call 112.</p>`);
}


// ---------- Passport details and documents ----------
const fileToData = (file) => new Promise((res, rej) => {
  if (!file) return rej(new Error('Choose a file first.'));
  if (file.type === 'application/pdf') {
    if (file.size > 4.5 * 1024 * 1024) return rej(new Error('That PDF is too large. Use a file under 4 MB.'));
    const r = new FileReader(); r.onload = () => res(r.result); r.onerror = () => rej(new Error('Could not read the file.')); return r.readAsDataURL(file);
  }
  if (!/^image\/(jpeg|png|webp)$/.test(file.type)) return rej(new Error('Use a JPEG, PNG, WebP or PDF file.'));
  const img = new Image(); const url = URL.createObjectURL(file);
  img.onload = () => { const k = Math.min(1, 1800 / Math.max(img.width, img.height)); const c = document.createElement('canvas'); c.width = Math.round(img.width * k); c.height = Math.round(img.height * k); c.getContext('2d').drawImage(img, 0, 0, c.width, c.height); URL.revokeObjectURL(url); res(c.toDataURL('image/jpeg', 0.85)); };
  img.onerror = () => { URL.revokeObjectURL(url); rej(new Error('Could not read that picture.')); };
  img.src = url;
});
const STAT = { MISSING: 'Not sent', SUBMITTED: 'Sent, waiting for review', APPROVED: 'Approved', REJECTED: 'Needs fixing' };
async function travellers(id) {
  const d = await api(`/travel/bookings/${id}/travellers`);
  if (!d.international) { show('<h1>Passport details</h1><p>This trip does not need passport details.</p>'); return; }
  const nat = '';
  const card = (p) => `<div class="ticket"><b>Traveller ${esc(p.seatNo)}${p.name ? `: ${esc(p.name)}` : ''}</b><div class="stub">${p.detailsSaved ? `Passport saved (ends ${esc(p.last3)}). Kept safely and deleted after the trip.` : 'Passport details not added yet.'}</div>
    ${d.canEdit ? `<form class="det" data-seat="${esc(p.seatNo)}">${field('fullName', 'Full name as on the passport')}${field('passportNumber', 'Passport number')}${field('nationality', 'Nationality (2 letters, for example NG)', 'text', 'required maxlength="2"')}${field('dateOfBirth', 'Date of birth', 'date')}${field('expiryDate', 'Passport expiry date', 'date')}<button>${p.detailsSaved ? 'Replace details' : 'Save details'}</button></form>` : ''}
    ${(p.docs || []).map((x) => `<div class="stub"><b>${esc(x.label)}</b>: ${esc(STAT[x.status] || x.status)}${x.note ? ` (${esc(x.note)})` : ''}${d.canEdit && p.detailsSaved && x.status !== 'APPROVED' ? `<form class="doc" data-seat="${esc(p.seatNo)}" data-key="${esc(x.key)}"><input type="file" name="file" accept="image/jpeg,image/png,image/webp,application/pdf" required><button>${x.status === 'MISSING' ? 'Upload' : 'Upload again'}</button></form>` : ''}</div>`).join('')}</div>`;
  show(`<h1>Passport details</h1><p>We keep these encrypted and only share them with the trip partner when needed to book the trip. We delete them after the trip.</p>${d.travellers.map(card).join('')}<p><a href="#/booking/${esc(id)}">Back to booking</a></p>`);
  document.querySelectorAll('form.det').forEach((f) => f.onsubmit = (e) => { e.preventDefault(); run(async () => {
    const v = Object.fromEntries(new FormData(f)); v.nationality = String(v.nationality).toUpperCase();
    await api(`/travel/bookings/${id}/travellers/${f.dataset.seat}`, v, {}, 'PUT'); await travellers(id); $('#view').insertAdjacentHTML('afterbegin', '<p class="ok">Saved.</p>'); }); });
  document.querySelectorAll('form.doc').forEach((f) => f.onsubmit = (e) => { e.preventDefault(); run(async () => {
    const data = await fileToData(f.file.files[0]);
    const up = await api('/upload/base64', { base64Data: data, folder: 'runserv/travel/docs' });
    await api(`/travel/bookings/${id}/travellers/${f.dataset.seat}/docs/${encodeURIComponent(f.dataset.key)}`, { fileUrl: up.url }, {}, 'PUT'); await travellers(id); $('#view').insertAdjacentHTML('afterbegin', '<p class="ok">Sent. We will review it.</p>'); }); });
}

// ---------- Cancel and transfer ----------
async function cancelBooking(id) {
  const { quote: q } = await api(`/travel/bookings/${id}/cancel-quote`);
  const m = (n) => money(n, q.currency);
  form(`<h1>Cancel this booking?</h1><div class="ticket">You have paid ${m(q.paid)}<div class="stub">You get back <b>${m(q.refund)}</b><br>${q.forfeit > 0 ? `You lose ${m(q.forfeit)} (as in the booking terms)` : 'No charge for cancelling'}${q.resaleNote ? `<br><small>${esc(q.resaleNote)}</small>` : ''}</div></div><p>This cannot be undone.</p><button>Yes, cancel my booking</button> <a href="#/booking/${esc(id)}">No, keep it</a>`, async () => {
    await api(`/travel/bookings/${id}/cancel`, { expectedRefund: q.refund, expectedForfeit: q.forfeit });
    show('<h1>Booking cancelled</h1><p>Any refund goes to your Runserv wallet.</p><p><a href="#/mine">My bookings</a></p>');
  });
}
function transfer(id) {
  form(`<h1>Transfer my seat</h1><p>The other person needs a verified Runserv account in your country, and must have opened Travel once to accept the terms. Your payments move to them with the seat.</p><label>Find them by<select name="by"><option value="email">Email</option><option value="phone">Phone number</option><option value="publicId">Runserv ID</option></select></label>${field('who', 'Their email, phone or Runserv ID')}<button>Transfer seat</button> <a href="#/booking/${esc(id)}">Back</a>`, async (f) => {
    await api(`/travel/bookings/${id}/transfer`, { [f.by]: f.who.trim() });
    show('<h1>Seat transferred</h1><p>The booking now belongs to them.</p><p><a href="#/mine">My bookings</a></p>');
  });
}

// ---------- Transaction PIN ----------
async function pin() {
  const st = await api('/pin/status');
  form(`<h1>Transaction PIN</h1><p>${st.hasTransactionPin ? 'You have a transaction PIN. You can change it here.' : 'You do not have a transaction PIN yet.'} It is a 4-digit number that protects payments from your wallet.</p>${field('pin', 'New 4-digit PIN', 'password', 'required inputmode="numeric" pattern="[0-9]{4}" maxlength="4"')}${field('password', 'Your account password (to confirm it is you)', 'password')}<button>Save PIN</button><p>If you signed up with Google and have no password, set your PIN in the Runserv app.</p>`, async (f) => {
    await api('/pin/transaction/set', { pin: f.pin, password: f.password });
    show('<h1>PIN saved</h1><p>You will use it when you pay from your wallet.</p><p><a href="#/mine">My bookings</a></p>');
  });
}

// ---------- Help ----------
function help(refType, refId, refLabel) {
  const ref = (refType === 'TRAVEL_BOOKING' || refType === 'TAG_BOOKING') && refId ? { refType, refId } : null;
  const cat = refType === 'TAG_BOOKING' ? 'tag_along' : refType === 'TRAVEL_BOOKING' ? 'travel' : 'other';
  const opts = [['travel', 'Travel and tours'], ['tag_along', 'Tag along'], ['payment', 'Payment or wallet'], ['account', 'My account'], ['safety', 'Safety problem'], ['other', 'Something else']];
  form(`<h1>Get help</h1>${ref ? `<p>About booking ${esc(refLabel || '')}</p>` : ''}<p>If anyone is in danger right now, call 112 first.</p><label>What is it about?<select name="category">${opts.map((o) => `<option value="${o[0]}" ${o[0] === cat ? 'selected' : ''}>${o[1]}</option>`).join('')}</select></label>${field('subject', 'Short title', 'text', 'required maxlength="150"')}<label>Tell us what happened<textarea name="description" required rows="5" style="width:100%;padding:12px;border:1px solid #b8c2d6;border-radius:8px;font:inherit"></textarea></label><button>Send</button>`, async (f) => {
    await api('/users/support-ticket', { category: f.category, subject: f.subject, description: f.description, priority: f.category === 'safety' ? 'urgent' : 'medium', ...(ref || {}) });
    show('<h1>Thank you</h1><p>We have your message and will reply by email. You can also write to support@runserv.org.</p><p><a href="#/mine">Back to my bookings</a></p>');
  });
}

const ICONS = { '': 'M4 11l8-7 8 7v9h-5v-6H9v6H4z', travel: 'M3 13l18-9-6 17-3-7z', ride: 'M5 17v2m14-2v2M4 17v-5l2-6h12l2 6v5zM4 12h16', mine: 'M5 5h14v15H5zM8 3v4m8-4v4M5 10h14', wallet: 'M4 7h16v12H4zM4 7l11-3v3m1 6h4', help: 'M12 21a9 9 0 100-18 9 9 0 000 18zm-2.500-11.500a2.500 2.500 0 113.500 2.300c-.700.400-1 .900-1 1.700m0 3h.010', out: 'M10 4H5v16h5m4-12l4 4-4 4m4-4H9' };
function renderNav(page) {
  const at = ['trip', 'booking', 'travellers', 'cancel', 'transfer'].includes(page) ? 'travel' : ['ridetrip', 'ridebooking'].includes(page) ? 'ride' : page;
  const link = (p, label) => `<a href="#/${p}"${at === p ? ' class="on" aria-current="page"' : p === 'out' ? ' class="out"' : ''}><svg viewBox="0 0 24 24" aria-hidden="true"><path d="${ICONS[p]}"/></svg>${label}</a>`;
  document.body.className = token ? 'in' : 'guest';
  $('#nav').innerHTML = token
    ? link('', 'Home') + link('travel', 'Travel') + link('ride', 'Rides') + link('mine', 'My bookings') + link('wallet', 'Wallet') + link('help', 'Help') + link('out', 'Sign out')
    : `<a href="#/"${page !== 'join' ? ' class="on"' : ''}>Sign in</a><a class="cta" href="#/join">Create account</a>`;
}
function openMenu(open) { $('#nav').classList.toggle('open', open); $('#menu').setAttribute('aria-expanded', String(open)); }
$('#menu').onclick = () => openMenu($('#menu').getAttribute('aria-expanded') !== 'true');
$('#nav').addEventListener('click', (e) => { if (e.target.closest('a')) openMenu(false); });
document.addEventListener('keydown', (e) => { if (e.key === 'Escape') openMenu(false); });
function route() {
  openMenu(false);
  const [, page = '', id, id3, id4] = location.hash.split('/'); say('');
  if (page === 'out') { token = null; localStorage.clear(); location.hash = '#/'; return; }
  renderNav(page);
  if (!token) return page === 'join' ? join() : login();
  show('<div class="loader" role="status" aria-label="Loading"><img src="assets/icon-192.png" alt=""></div>');
  const id2 = encodeURIComponent(id || '');
  const go = { travel: trips, trip: () => trip(id2), booking: () => booking(id2), mine, wallet, ride, ridetrip: () => rideTrip(id2), ridebooking: () => rideBooking(id2), travellers: () => travellers(id2), cancel: () => cancelBooking(id2), transfer: async () => transfer(id2), pin, help: async () => help(id ? decodeURIComponent(id) : '', id3 ? decodeURIComponent(id3) : '', id4 ? decodeURIComponent(id4) : '') }[page] || home;
  go().catch((e) => {
    if (e.code === 'TRAVEL_DISABLED') { show('<div class="ticket"><h1>Travel is opening soon</h1><p>Group trips and tours are not open in your country yet. Join the waiting list on our website and we will tell you the day they open.</p><a class="btn" href="https://runserv.org/travel.html">See Travel on our website</a> <a class="btn ghost" href="#/ride">Find a ride</a></div>'); return; }
    show(''); say(e.message);
  });
}
addEventListener('hashchange', route);
route();
