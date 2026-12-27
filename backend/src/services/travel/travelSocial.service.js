'use strict';
// Travel social features: group invite links (each friend books and pays their own seat), bring-a-friend credit, "notify me" alerts,
// waitlist, "where next" ideas and votes, recap photos and ratings. Money moves only in friendCredit (wallet credit from the Travel marketing account).
const crypto = require('crypto');
const plan = require('./travelPlan');
const B = require('./travelBooking.service');
const { err } = B;
const num = plan.num;
const OFFER_HOURS = 2;   // an offer holds its place in the count for this long; after that the next person is told
const MARKETING = 'PLATFORM:TRAVEL_MARKETING';
const LIVE = ['HELD', 'RESERVED', 'PAID'];
const COUNTED = ['HELD', 'RESERVED', 'PAID', 'COMPLETED'];
const str = (v, n) => String(v ?? '').trim().slice(0, n);
const newCode = () => crypto.randomBytes(4).toString('hex').toUpperCase();
const notifySafe = async (notify, p) => { try { await notify?.(p); } catch (_) { /* a failed message never blocks the work */ } };

// ── group invites ──
/** The organiser makes (or reuses) one link per event. Friends open it and book their own seat. */
const createInvite = async (prisma, user, eventId, { maxMembers } = {}) => {
  const e = await prisma.travelEvent.findFirst({ where: { id: eventId, status: 'PUBLISHED' }, select: { id: true, slug: true, title: true } });
  if (!e) throw err('Event not found.', 404, 'TRAVEL_NOT_FOUND');
  const mine = await prisma.travelBooking.findFirst({ where: { eventId, userId: user.id, status: { in: COUNTED } }, select: { id: true } });
  if (!mine) throw err('Book your own seat first, then invite your friends.', 409, 'TRAVEL_INVITE_NEEDS_BOOKING');
  const have = await prisma.travelInvite.findFirst({ where: { eventId, organiserId: user.id } });
  if (have) return inviteView(have, e);
  const max = Math.min(Math.max(Math.round(num(maxMembers, 10)), 2), 30);
  for (let i = 0; i < 5; i++) {
    try { return inviteView(await prisma.travelInvite.create({ data: { code: newCode(), eventId, organiserId: user.id, maxMembers: max } }), e); }
    catch (x) { if (x?.code !== 'P2002') throw x; }
  }
  throw err('Could not make the link. Try again.', 500, 'TRAVEL_INVITE');
};
const inviteView = (i, e) => ({ code: i.code, eventId: i.eventId, maxMembers: i.maxMembers, path: `/e/${e.slug}?g=${i.code}`, eventTitle: e.title });

/** Organiser's view: who joined and whether they have paid. Names only, no money detail. */
const inviteStatus = async (prisma, user, eventId) => {
  const inv = await prisma.travelInvite.findFirst({ where: { eventId, organiserId: user.id } });
  if (!inv) return { invite: null, members: [] };
  const e = await prisma.travelEvent.findUnique({ where: { id: eventId }, select: { slug: true, title: true } });
  const rows = await prisma.travelBooking.findMany({ where: { inviteId: inv.id, status: { in: COUNTED } }, orderBy: { createdAt: 'asc' }, include: { user: { select: { firstName: true } } } });
  return { invite: inviteView(inv, e), members: rows.map((b) => ({ name: b.user?.firstName || 'Friend', seats: b.qty, status: b.status, fullyPaid: num(b.paidTotal) >= num(b.total) })) };
};

/** What a friend sees when they open a link: who invited them and whether it is still usable. */
const resolveInvite = async (prisma, code, { userId } = {}) => {
  const inv = await prisma.travelInvite.findUnique({ where: { code: str(code, 20).toUpperCase() } });
  if (!inv) throw err('This invite link is not valid.', 404, 'TRAVEL_INVITE_BAD');
  const [org, used] = await Promise.all([prisma.user.findUnique({ where: { id: inv.organiserId }, select: { firstName: true } }), prisma.travelBooking.count({ where: { inviteId: inv.id, status: { in: COUNTED } } })]);
  return { code: inv.code, eventId: inv.eventId, organiser: org?.firstName || 'A friend', spotsInGroup: Math.max(0, inv.maxMembers - used), isOrganiser: userId === inv.organiserId };
};

/** Used by hold(): returns the invite id to store, or null. A wrong or full link never blocks a normal booking. */
const attachInvite = async (prisma, code, { eventId, userId }) => {
  if (!code) return null;
  const inv = await prisma.travelInvite.findUnique({ where: { code: str(code, 20).toUpperCase() } });
  if (!inv || inv.eventId !== eventId || inv.organiserId === userId) return null;
  const used = await prisma.travelBooking.count({ where: { inviteId: inv.id, status: { in: COUNTED } } });
  return used >= inv.maxMembers ? null : inv.id;
};

// ── bring-a-friend credit ──
/** After an event completes: for each friend who came through a link and is on their first trip, pay both people. Safe to repeat. */
const creditSweep = async (prisma, eventId, { walletOps = require('../walletOps'), notify, settings = require('../countrySettings.service'), now = new Date() } = {}) => {
  const ev = await prisma.travelEvent.findUnique({ where: { id: eventId }, select: { id: true, countryCode: true, currency: true, title: true } });
  if (!ev) return 0;
  const { values } = await settings.getEffectiveSettings(ev.countryCode);
  const amount = plan.r2(num(values.travel_friend_credit_amount));
  if (!(amount > 0)) return 0;
  const cap = Math.round(num(values.travel_friend_credit_monthly_cap, 10));
  const rows = await prisma.travelBooking.findMany({ where: { eventId, status: 'COMPLETED', source: 'GROUP_LINK' }, take: 200 });
  let n = 0;
  for (const b of rows) {
    if (!b.inviteId || (await prisma.travelCredit.findUnique({ where: { bookingId: b.id } }))) continue;
    const inv = await prisma.travelInvite.findUnique({ where: { id: b.inviteId } });
    if (!inv || inv.organiserId === b.userId) continue;
    const before = await prisma.travelBooking.count({ where: { userId: b.userId, status: 'COMPLETED', eventId: { not: eventId } } });
    if (before > 0) continue;   // only a friend's first trip earns credit
    const recent = await prisma.travelCredit.count({ where: { organiserId: inv.organiserId, createdAt: { gte: new Date(+now - 30 * 86400000) } } });
    if (recent >= cap) continue;
    try {
      const done = await prisma.$transaction(async (tx) => {
        try { await tx.travelCredit.create({ data: { bookingId: b.id, organiserId: inv.organiserId, friendId: b.userId, organiserAmount: amount, friendAmount: amount } }); }
        catch (x) { if (x?.code === 'P2002') return false; throw x; }
        for (const [who, role] of [[inv.organiserId, 'organiser'], [b.userId, 'friend']]) {
          const w = await B.ensureWallet(tx, who, ev.currency);
          await walletOps.creditWallet(tx, { id: w.id }, amount, { refType: 'TRAVEL_FRIEND_CREDIT', refId: b.id, memo: 'Travel bring-a-friend credit', actor: null, currency: ev.currency, counter: MARKETING, idempotencyKey: `travel-credit:${b.id}:${role}` });
        }
        return true;
      });
      if (done) {
        n += 1;
        for (const who of [inv.organiserId, b.userId]) await notifySafe(notify, { userId: who, title: 'Travel credit added', message: `${B.money(ev.currency, amount)} was added to your wallet for travelling together.`, type: 'TRAVEL', data: { eventId } });
      }
    } catch (_) { /* the next run tries again; the unique credit row prevents a double payment */ }
  }
  return n;
};

// ── notify me ──
const interestKey = (userId, cc, category, city) => `${userId}|${cc}|${category || '*'}|${String(city || '*').toLowerCase()}`;
const addInterest = async (prisma, user, { category, city } = {}, { settings = require('../countrySettings.service') } = {}) => {
  const cc = user.countryCode || 'NG';
  const { values } = await settings.getEffectiveSettings(cc);
  const cat = category ? str(category, 30).toUpperCase() : null;
  if (cat && !require('./travelEvent.service').CATEGORIES.includes(cat)) throw err('Pick a type from the list.', 400, 'TRAVEL_BAD_CATEGORY');
  const place = str(city, 60) || null;
  if (!cat && !place) throw err('Pick a type of event or a city.', 400, 'TRAVEL_ALERT_EMPTY');
  const key = interestKey(user.id, cc, cat, place);
  const have = await prisma.travelInterest.findMany({ where: { userId: user.id } });
  if (have.some((h) => h.key === key)) return { alerts: have.map(alertView) };
  const max = Math.round(num(values.travel_max_alerts, 5));
  if (have.length >= max) throw err(`You can keep up to ${max} alerts. Remove one first.`, 409, 'TRAVEL_ALERT_LIMIT');
  try { await prisma.travelInterest.create({ data: { key, userId: user.id, countryCode: cc, category: cat, city: place } }); } catch (x) { if (x?.code !== 'P2002') throw x; }
  return { alerts: (await prisma.travelInterest.findMany({ where: { userId: user.id } })).map(alertView) };
};
const alertView = (a) => ({ id: a.id, category: a.category, city: a.city });
const myInterests = async (prisma, user) => ({ alerts: (await prisma.travelInterest.findMany({ where: { userId: user.id } })).map(alertView) });
const removeInterest = async (prisma, user, id) => { await prisma.travelInterest.deleteMany({ where: { id, userId: user.id } }); return myInterests(prisma, user); };

/** Tell people about events that were just published. Claims each event once, so nobody is told twice. Recent events only. */
const interestSweep = async (prisma, { notify, now = new Date(), limit = 20 } = {}) => {
  const events = await prisma.travelEvent.findMany({ where: { status: 'PUBLISHED', interestNotifiedAt: null, publishedAt: { gte: new Date(+now - 3 * 86400000) } }, take: limit });
  let sent = 0;
  for (const e of events) {
    const c = await prisma.travelEvent.updateMany({ where: { id: e.id, interestNotifiedAt: null }, data: { interestNotifiedAt: now } });
    if (c.count !== 1) continue;
    const all = await prisma.travelInterest.findMany({ where: { countryCode: e.countryCode }, take: 5000 });
    const hit = new Set(all.filter((a) => (!a.category || a.category === e.category) && (!a.city || (e.city && a.city.toLowerCase() === String(e.city).toLowerCase()))).map((a) => a.userId));
    for (const userId of hit) { await notifySafe(notify, { userId, title: 'New on Travel', message: `${e.title}${e.city ? ` in ${e.city}` : ''} is open for booking.`, type: 'TRAVEL', data: { eventId: e.id, slug: e.slug } }); sent += 1; }
  }
  return sent;
};

// ── waitlist ──
const joinWaitlist = async (prisma, user, eventId, { qty = 1 } = {}) => {
  const e = await prisma.travelEvent.findFirst({ where: { id: eventId, status: 'PUBLISHED' }, select: { id: true, capacity: true, seatsTaken: true, startAt: true } });
  if (!e) throw err('Event not found.', 404, 'TRAVEL_NOT_FOUND');
  const q = Math.min(Math.max(Math.round(num(qty, 1)), 1), 10);
  if (e.capacity - e.seatsTaken >= q) throw err('There are seats left. You can book now.', 409, 'TRAVEL_SEATS_AVAILABLE');
  if (await prisma.travelBooking.findFirst({ where: { eventId, userId: user.id, status: { in: LIVE } }, select: { id: true } })) throw err('You already have a booking for this event.', 409, 'TRAVEL_ALREADY_BOOKED');
  const have = await prisma.travelWaitlist.findFirst({ where: { eventId, userId: user.id } });
  if (have) await prisma.travelWaitlist.updateMany({ where: { id: have.id }, data: { qty: q } });
  else { try { await prisma.travelWaitlist.create({ data: { eventId, userId: user.id, qty: q } }); } catch (x) { if (x?.code !== 'P2002') throw x; } }
  return { onWaitlist: true, qty: q };
};
const leaveWaitlist = async (prisma, user, eventId) => { await prisma.travelWaitlist.deleteMany({ where: { eventId, userId: user.id } }); return { onWaitlist: false }; };
const waitlistState = async (prisma, user, eventId) => { const w = await prisma.travelWaitlist.findFirst({ where: { eventId, userId: user.id } }); return { onWaitlist: !!w, qty: w?.qty || 0, offered: !!w?.notifiedAt }; };

/** Seats freed: offer them to the people at the front of the line, first come first served. They still have to book; nothing is reserved for them. An open offer counts against the free seats for 2 hours, so the same seat is not offered to two people at once. */
const waitlistSweep = async (prisma, { notify, now = new Date(), limit = 30 } = {}) => {
  const rows = await prisma.travelWaitlist.findMany({ where: { notifiedAt: null }, orderBy: { createdAt: 'asc' }, take: 500 });
  const byEvent = new Map(); for (const w of rows) { if (!byEvent.has(w.eventId)) byEvent.set(w.eventId, []); byEvent.get(w.eventId).push(w); }
  let sent = 0;
  for (const [eventId, list] of byEvent) {
    const e = await prisma.travelEvent.findFirst({ where: { id: eventId, status: 'PUBLISHED', startAt: { gt: now } } });
    if (!e) continue;
    const open = await prisma.travelWaitlist.findMany({ where: { eventId, notifiedAt: { gte: new Date(+now - OFFER_HOURS * 3600000) } } });   // offers still open count against the free seats
    let left = e.capacity - e.seatsTaken - open.reduce((a, w) => a + w.qty, 0);
    for (const w of list) {
      if (sent >= limit || left <= 0) break;
      if (w.qty > left) continue;
      const c = await prisma.travelWaitlist.updateMany({ where: { id: w.id, notifiedAt: null }, data: { notifiedAt: now } });
      if (c.count !== 1) continue;
      left -= w.qty; sent += 1;
      await notifySafe(notify, { userId: w.userId, title: 'A seat opened up', message: `${e.title} has ${w.qty === 1 ? 'a seat' : `${w.qty} seats`} again. Book now before someone else does.`, type: 'TRAVEL', data: { eventId, slug: e.slug } });
    }
  }
  return sent;
};
/** Called by hold(): someone who books leaves the line. */
const leaveAfterBooking = (prisma, userId, eventId) => prisma.travelWaitlist.deleteMany({ where: { eventId, userId } }).catch(() => {});

// ── where next: ideas and votes ──
const ideas = async (prisma, user) => {
  const list = await prisma.travelIdea.findMany({ where: { active: true, countryCode: user.countryCode || 'NG' }, orderBy: { createdAt: 'desc' }, take: 50 });
  const out = [];
  for (const i of list) out.push({ id: i.id, title: i.title, description: i.description, coverUrl: i.coverUrl, votes: await prisma.travelVote.count({ where: { ideaId: i.id } }), voted: !!(await prisma.travelVote.findFirst({ where: { ideaId: i.id, userId: user.id } })) });
  return out.sort((a, b) => b.votes - a.votes);
};
const vote = async (prisma, user, ideaId, on = true) => {
  const i = await prisma.travelIdea.findFirst({ where: { id: ideaId, active: true } });
  if (!i) throw err('That idea is not open for voting.', 404, 'TRAVEL_NOT_FOUND');
  if (on) { try { await prisma.travelVote.create({ data: { ideaId, userId: user.id } }); } catch (x) { if (x?.code !== 'P2002') throw x; } }
  else await prisma.travelVote.deleteMany({ where: { ideaId, userId: user.id } });
  return ideas(prisma, user);
};
const httpsUrl = (v) => { const s = str(v, 500); return /^https:\/\/[^\s]+$/.test(s) ? s : null; };
const saveIdea = async (prisma, input, id) => {
  const title = str(input.title, 80);
  if (!id && title.length < 3) throw err('Give the idea a title.', 400, 'TRAVEL_INVALID');
  const data = {};
  if (input.title !== undefined) { if (title.length < 3) throw err('Give the idea a title.', 400, 'TRAVEL_INVALID'); data.title = title; }
  if (input.description !== undefined) data.description = str(input.description, 500) || null;
  if (input.coverUrl !== undefined) data.coverUrl = httpsUrl(input.coverUrl);
  if (input.active !== undefined) data.active = input.active === true;
  if (input.countryCode !== undefined) data.countryCode = str(input.countryCode, 2).toUpperCase() || 'NG';
  if (id) { const c = await prisma.travelIdea.updateMany({ where: { id }, data }); if (!c.count) throw err('Idea not found.', 404, 'TRAVEL_NOT_FOUND'); return prisma.travelIdea.findUnique({ where: { id } }); }
  return prisma.travelIdea.create({ data: { ...data, title } });
};
const adminIdeas = async (prisma) => {
  const list = await prisma.travelIdea.findMany({ orderBy: { createdAt: 'desc' }, take: 200 });
  const out = []; for (const i of list) out.push({ ...i, votes: await prisma.travelVote.count({ where: { ideaId: i.id } }) });
  return out.sort((a, b) => b.votes - a.votes);
};

// ── recap: photos and ratings ──
const cameBack = (prisma, userId, eventId) => prisma.travelBooking.findFirst({ where: { eventId, userId, status: { in: ['PAID', 'COMPLETED'] } }, select: { id: true, status: true } });
const photoView = (p) => ({ id: p.id, url: p.url, caption: p.caption, status: p.status });
const addPhoto = async (prisma, user, eventId, { url, caption } = {}, { settings = require('../countrySettings.service') } = {}) => {
  const e = await prisma.travelEvent.findUnique({ where: { id: eventId }, select: { id: true, status: true, countryCode: true, startAt: true } });
  if (!e) throw err('Event not found.', 404, 'TRAVEL_NOT_FOUND');
  if (!(await cameBack(prisma, user.id, eventId))) throw err('Only people who booked this event can add photos.', 403, 'TRAVEL_PHOTO_NOT_ATTENDEE');
  if (e.status !== 'COMPLETED' && +new Date(e.startAt) > Date.now()) throw err('Photos open once the event has started.', 409, 'TRAVEL_PHOTO_TOO_EARLY');
  const clean = httpsUrl(url);
  if (!clean || !/^https:\/\/res\.cloudinary\.com\//.test(clean)) throw err('Upload the photo from the app first.', 400, 'TRAVEL_PHOTO_URL');
  const { values } = await settings.getEffectiveSettings(e.countryCode);
  const max = Math.round(num(values.travel_photos_per_person, 6));
  if ((await prisma.travelPhoto.count({ where: { eventId, userId: user.id, status: { not: 'REJECTED' } } })) >= max) throw err(`You can add up to ${max} photos for one event.`, 409, 'TRAVEL_PHOTO_LIMIT');
  return photoView(await prisma.travelPhoto.create({ data: { eventId, userId: user.id, url: clean, caption: str(caption, 140) || null } }));
};
const removePhoto = async (prisma, user, id) => { await prisma.travelPhoto.deleteMany({ where: { id, userId: user.id } }); return { removed: true }; };
/** Public gallery shows approved photos only. The owner also sees their own waiting ones. */
const gallery = async (prisma, user, eventId) => {
  const rows = await prisma.travelPhoto.findMany({ where: { eventId, OR: [{ status: 'APPROVED' }, { userId: user.id }] }, orderBy: { createdAt: 'desc' }, take: 100 });
  return rows.filter((p) => p.status === 'APPROVED' || (p.userId === user.id && p.status !== 'REJECTED')).map((p) => ({ ...photoView(p), mine: p.userId === user.id }));
};
const pendingPhotos = (prisma) => prisma.travelPhoto.findMany({ where: { status: 'PENDING' }, orderBy: { createdAt: 'asc' }, take: 100, include: { event: { select: { title: true } }, user: { select: { firstName: true, lastName: true } } } });
const moderate = async (prisma, id, decision) => {
  if (!['APPROVED', 'REJECTED'].includes(decision)) throw err('Decision must be approve or reject.', 400, 'TRAVEL_INVALID');
  const c = await prisma.travelPhoto.updateMany({ where: { id, status: 'PENDING' }, data: { status: decision } });
  if (c.count !== 1) throw err('That photo was already reviewed.', 409, 'TRAVEL_PHOTO_REVIEWED');
  return { ok: true };
};

const rate = async (prisma, user, bookingId, { rating, comment } = {}, { now = new Date() } = {}) => {
  const b = await B.loadOwn(prisma, user, bookingId, { event: true });
  if (b.status !== 'COMPLETED') throw err('You can rate a trip after it has finished.', 409, 'TRAVEL_RATE_TOO_EARLY');
  const r = Math.round(num(rating, NaN));
  if (!(r >= 1 && r <= 5)) throw err('Give 1 to 5 stars.', 400, 'TRAVEL_BAD_RATING');
  if (b.rating) throw err('You have already rated this trip.', 409, 'TRAVEL_ALREADY_RATED');
  const c = await prisma.travelBooking.updateMany({ where: { id: b.id, rating: null }, data: { rating: r, ratingComment: str(comment, 400) || null, ratedAt: now } });
  if (c.count !== 1) throw err('You have already rated this trip.', 409, 'TRAVEL_ALREADY_RATED');
  const rated = await prisma.travelBooking.findMany({ where: { eventId: b.eventId, rating: { gte: 1 } }, take: 5000 });
  const avg = rated.length ? Math.round(rated.reduce((a, x) => a + x.rating, 0) / rated.length * 100) / 100 : 0;
  await prisma.travelEvent.update({ where: { id: b.eventId }, data: { ratingAvg: avg, ratingCount: rated.length } });
  return { rating: r, ratingAvg: avg, ratingCount: rated.length };
};

module.exports = { createInvite, inviteStatus, resolveInvite, attachInvite, creditSweep, addInterest, myInterests, removeInterest, interestSweep, joinWaitlist, leaveWaitlist, waitlistState, waitlistSweep, leaveAfterBooking, ideas, vote, saveIdea, adminIdeas, addPhoto, removePhoto, gallery, pendingPhotos, moderate, rate, MARKETING };
