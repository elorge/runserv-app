'use strict';
// Locked savings pots. Money leaves the wallet into the pot and returns when the target is reached or the date arrives.
const { AppError } = require('../middleware/errorHandler');
const { debitWallet, creditWallet, walletRef } = require('./walletOps');

// Off until legal sign-off. Only new pots and new money are blocked: people can always get their money back.
const enabled = () => process.env.SAVINGS_ENABLED === 'true';
const mustBeOn = () => { if (!enabled()) throw new AppError('Savings is not open yet.', 403); };
const isOpen = (p, now = new Date()) => Number(p.saved) >= Number(p.target) || new Date(p.unlockAt) <= now;

const list = async (prisma, userId) => ({
  enabled: enabled(),
  pots: (await prisma.savingsPot.findMany({ where: { userId, status: 'ACTIVE' }, orderBy: { createdAt: 'desc' } })).map((p) => ({ ...p, unlocked: isOpen(p) })),
});

const create = async (prisma, userId, { name, target, unlockAt }, now = new Date()) => {
  mustBeOn();
  const label = String(name || '').trim().slice(0, 40);
  const goal = Number(target);
  const date = new Date(unlockAt);
  if (!label) throw new AppError('Name your savings pot.', 400);
  if (!Number.isFinite(goal) || goal < 100 || goal > 10000000) throw new AppError('Choose a target from 100 to 10,000,000.', 400);
  if (!(date > now) || date - now > 366 * 86400000) throw new AppError('Choose a date within the next 12 months.', 400);
  if (await prisma.savingsPot.count({ where: { userId, status: 'ACTIVE' } }) >= 5) throw new AppError('You can have up to 5 savings pots.', 400);
  const w = await walletRef(prisma, { userId });
  return prisma.savingsPot.create({ data: { userId, name: label, target: goal, currency: w.currency, unlockAt: date } });
};

const add = async (prisma, userId, id, { amount, key }) => {
  mustBeOn();
  const n = Math.round(Number(amount) * 100) / 100;
  if (!Number.isFinite(n) || n < 50) throw new AppError('Add at least 50.', 400);
  if (!/^[A-Za-z0-9-]{8,64}$/.test(String(key || ''))) throw new AppError('Please try again.', 400);
  return prisma.$transaction(async (tx) => {
    const hit = await tx.savingsPot.updateMany({ where: { id, userId, status: 'ACTIVE' }, data: { saved: { increment: n } } });
    if (hit.count !== 1) throw new AppError('Savings pot not found.', 404);
    const pot = await tx.savingsPot.findUnique({ where: { id } });
    const w = await walletRef(tx, { userId });
    await debitWallet(tx, { id: w.id }, n, { currency: pot.currency, refType: 'SAVINGS_ADD', refId: key, actor: userId, counter: `SAVINGS:${id}` });
    // The unique reference stops a repeated tap from saving twice.
    await tx.walletTransaction.create({ data: { walletId: w.id, type: 'DEBIT', amount: n, description: `Saved to ${pot.name}`, reference: `SAVE-${userId}-${key}` } });
    return pot;
  });
};

const release = async (prisma, userId, id, now = new Date(), { force = false } = {}) => prisma.$transaction(async (tx) => {
  const pot = await tx.savingsPot.findUnique({ where: { id } });
  if (!pot || pot.userId !== userId || pot.status !== 'ACTIVE') throw new AppError('Savings pot not found.', 404);
  const amount = Number(pot.saved);
  if (amount > 0 && !force && !isOpen(pot, now)) throw new AppError('This pot is locked until you reach the target or the date.', 409);
  // Matching on the saved amount means two requests cannot both pay out.
  const hit = await tx.savingsPot.updateMany({ where: { id, status: 'ACTIVE', saved: pot.saved }, data: { status: 'CLOSED' } });
  if (hit.count !== 1) throw new AppError('This pot just changed. Try again.', 409);
  if (amount > 0) {
    const w = await walletRef(tx, { userId });
    await creditWallet(tx, { id: w.id }, amount, { currency: pot.currency, refType: 'SAVINGS_RELEASE', refId: id, actor: userId, counter: `SAVINGS:${id}` });
    await tx.walletTransaction.create({ data: { walletId: w.id, type: 'CREDIT', amount, description: `Returned from ${pot.name}`, reference: `SAVEOUT-${id}` } });
  }
  return { released: amount };
});

// Deleting an account must never strand money in a pot.
const assertNothingSaved = async (prisma, userId) => {
  const n = await prisma.savingsPot.count({ where: { userId, status: 'ACTIVE', saved: { gt: 0 } } });
  if (n) throw new AppError('This account has money in locked savings. Move it to the wallet and withdraw it first, or ask Runserv support.', 409);
};

// Super admin: what Runserv is holding, and the pots behind it.
const overview = async (prisma) => {
  const where = { status: 'ACTIVE', saved: { gt: 0 } };
  const [totals, pots] = await Promise.all([
    prisma.savingsPot.groupBy({ by: ['currency'], where, _sum: { saved: true }, _count: { _all: true } }),
    prisma.savingsPot.findMany({ where, orderBy: { unlockAt: 'asc' }, take: 200 }),
  ]);
  const users = await prisma.user.findMany({ where: { id: { in: pots.map((p) => p.userId) } }, select: { id: true, firstName: true, lastName: true, phone: true } });
  const who = new Map(users.map((u) => [u.id, u]));
  return {
    enabled: enabled(),
    totals: totals.map((t) => ({ currency: t.currency, held: Number(t._sum.saved), pots: t._count._all })),
    pots: pots.map((p) => ({ ...p, owner: who.get(p.userId) || null })),
  };
};

// Super admin early release, for account closure or hardship. The money can only go to the owner's wallet.
const adminRelease = async (prisma, id, reason) => {
  const why = String(reason || '').trim();
  if (why.length < 5) throw new AppError('Give a reason for the early release.', 400);
  const pot = await prisma.savingsPot.findUnique({ where: { id } });
  if (!pot) throw new AppError('Savings pot not found.', 404);
  const r = await release(prisma, pot.userId, id, new Date(), { force: true });
  return { ...r, userId: pot.userId, reason: why.slice(0, 300) };
};

module.exports = { list, create, add, release, assertNothingSaved, overview, adminRelease };
