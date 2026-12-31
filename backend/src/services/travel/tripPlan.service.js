'use strict';
// My Trip Planner: what customers hope to do this year. A plan is not a booking. The budget is the customer's own figure.
const { AppError } = require('../../middleware/errorHandler');
const { walletRef } = require('../walletOps');

const TYPES = ['SOLO', 'FAMILY', 'GROUP'];
const mine = (prisma, userId) => prisma.tripPlan.findMany({ where: { userId, status: 'ACTIVE' }, orderBy: [{ year: 'asc' }, { quarter: 'asc' }] });

const create = async (prisma, user, d, now = new Date()) => {
  const destination = String(d.destination || '').trim().slice(0, 80);
  const year = Number(d.year); const quarter = Number(d.quarter || 0); const travellers = Number(d.travellers); const budget = Number(d.budget);
  const thisYear = now.getFullYear();
  if (destination.length < 2) throw new AppError('Where would you like to go?', 400);
  if (![thisYear, thisYear + 1].includes(year) || ![0, 1, 2, 3, 4].includes(quarter)) throw new AppError('Choose this year or next year.', 400);
  if (year === thisYear && quarter && quarter < Math.floor(now.getMonth() / 3) + 1) throw new AppError('That quarter has passed.', 400);
  if (!Number.isInteger(travellers) || travellers < 1 || travellers > 500) throw new AppError('Travellers must be 1 to 500.', 400);
  if (!TYPES.includes(d.groupType)) throw new AppError('Choose who is travelling.', 400);
  if (!(budget > 0) || budget > 1e9) throw new AppError('Enter your budget.', 400);
  if (await prisma.tripPlan.count({ where: { userId: user.id, status: 'ACTIVE' } }) >= 20) throw new AppError('You can keep up to 20 plans.', 400);
  const w = await walletRef(prisma, { userId: user.id });
  return prisma.tripPlan.create({ data: { userId: user.id, countryCode: user.countryCode || 'NG', destination, year, quarter, travellers, groupType: d.groupType, budget, currency: w.currency, notes: String(d.notes || '').trim().slice(0, 500) || null } });
};

const remove = async (prisma, userId, id) => {
  const r = await prisma.tripPlan.updateMany({ where: { id, userId, status: 'ACTIVE' }, data: { status: 'REMOVED' } });
  if (r.count !== 1) throw new AppError('Plan not found.', 404);
  return { id };
};

// Staff and partners. Partners never get names, phone numbers or notes: only what they need to plan trips.
const demand = async (prisma, { countries, personal = false, now = new Date() } = {}) => {
  const plans = await prisma.tripPlan.findMany({ where: { status: 'ACTIVE', year: { gte: now.getFullYear() }, ...(countries?.length ? { countryCode: { in: countries } } : {}) }, orderBy: [{ year: 'asc' }, { quarter: 'asc' }], take: 1000 });
  const users = personal ? await prisma.user.findMany({ where: { id: { in: plans.map((p) => p.userId) } }, select: { id: true, firstName: true, lastName: true, phone: true } }) : [];
  const who = new Map(users.map((u) => [u.id, u]));
  return { plans: plans.map((p) => ({ id: p.id, destination: p.destination, year: p.year, quarter: p.quarter, travellers: p.travellers, groupType: p.groupType, budget: Number(p.budget), currency: p.currency, ...(personal ? { notes: p.notes, customer: who.get(p.userId) || null } : {}) })) };
};

// A trip just went live: tell customers who planned that place for that time. Once per person per trip.
// Never throws, so a failed alert cannot stop a trip being published.
const matches = (plan, e) => {
  const want = plan.destination.toLowerCase();
  const city = String(e.city || '').toLowerCase();
  const start = new Date(e.startAt);
  return want.length >= 3 && plan.year === start.getFullYear() && (!plan.quarter || plan.quarter === Math.floor(start.getMonth() / 3) + 1)
    && (`${e.title} ${city} ${e.venueName || ''}`.toLowerCase().includes(want) || (city.length >= 3 && want.includes(city)));
};
const alertPlanners = async (prisma, e, { notify } = require('../notification.service'), now = new Date()) => {
  try {
    if (e.status !== 'PUBLISHED' || new Date(e.startAt) <= now) return 0;
    const plans = await prisma.tripPlan.findMany({ where: { status: 'ACTIVE', countryCode: e.countryCode, year: new Date(e.startAt).getFullYear() } });
    let sent = 0;
    for (const userId of new Set(plans.filter((p) => matches(p, e)).map((p) => p.userId))) {
      const before = await prisma.notification.findFirst({ where: { userId, type: 'travel_plan_match', data: { path: ['eventId'], equals: e.id } } });
      if (before) continue;
      await notify({ userId, type: 'travel_plan_match', title: 'A trip on your planner is open', message: `${e.title} is now open for booking.`, data: { eventId: e.id, route: 'travel' } });
      sent += 1;
    }
    return sent;
  } catch (x) { console.error('[alertPlanners] failed:', x.message); return 0; }
};

module.exports = { mine, create, remove, demand, alertPlanners };
