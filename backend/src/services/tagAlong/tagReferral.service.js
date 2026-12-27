'use strict';
// Referral credit. The code is the person's Runserv ID. A new rider applies it before their first Tag trip; once that trip is paid
// out, BOTH people get the credit in their wallet, funded from PLATFORM:TAG_MARKETING. Paid once (the PENDING row is claimed).
const { AppError } = require('../../middleware/errorHandler');
const ledger = require('../ledger.service');

const MARKETING = 'PLATFORM:TAG_MARKETING';
const err = (msg, status, code) => Object.assign(new AppError(msg, status), { code });
const num = (v) => Number(v) || 0;

const me = async (prisma, user, { settings = require('../countrySettings.service') } = {}) => {
  const { values, currency } = await settings.getEffectiveSettings(user.countryCode || 'NG');
  const u = await prisma.user.findUnique({ where: { id: user.id }, select: { publicId: true } });
  const given = await prisma.tagReferral.findUnique({ where: { refereeId: user.id } });
  const made = await prisma.tagReferral.findMany({ where: { referrerId: user.id } });
  return {
    enabled: values.tag_referral_enabled === true, amount: num(values.tag_referral_credit_amount), currency,
    code: u?.publicId || null,
    appliedCode: given ? true : false, appliedStatus: given?.status || null,
    invited: made.length, rewarded: made.filter((r) => r.status === 'REWARDED').length,
  };
};

const apply = async (prisma, user, code, { settings = require('../countrySettings.service') } = {}) => {
  const { values } = await settings.getEffectiveSettings(user.countryCode || 'NG');
  if (values.tag_referral_enabled !== true) throw err('Referral credit is not running right now.', 409, 'TAG_REFERRAL_OFF');
  const clean = String(code || '').trim().toUpperCase();
  if (!/^[A-Z0-9-]{4,20}$/.test(clean)) throw err('That code does not look right.', 400, 'TAG_REFERRAL_CODE');
  const meRow = await prisma.user.findUnique({ where: { id: user.id }, select: { id: true, phoneVerifiedAt: true, publicId: true } });
  if (!meRow?.phoneVerifiedAt) throw err('Verify your phone number first.', 403, 'TAG_PHONE_REQUIRED');
  const referrer = await prisma.user.findUnique({ where: { publicId: clean }, select: { id: true, countryCode: true } });
  if (!referrer || referrer.id === user.id) throw err('That code does not belong to anyone else.', 404, 'TAG_REFERRAL_CODE');
  if (await prisma.tagReferral.findUnique({ where: { refereeId: user.id } })) throw err('You have already used a code.', 409, 'TAG_REFERRAL_USED');
  const rode = await prisma.tagBooking.count({ where: { commuterId: user.id, status: { in: ['HELD', 'BOARDED', 'COMPLETED'] } } });
  if (rode > 0) throw err('Codes only work before your first Tag along trip.', 409, 'TAG_REFERRAL_LATE');
  const loop = await prisma.tagReferral.findFirst({ where: { referrerId: user.id, refereeId: referrer.id } });
  if (loop) throw err('That person joined with your code, so you cannot use theirs.', 409, 'TAG_REFERRAL_LOOP');
  await prisma.tagReferral.create({ data: { referrerId: referrer.id, refereeId: user.id } });
  return { applied: true };
};

/** Call after a rider's booking has been paid out. Rewards both people the first time only. Never throws. */
const onTripPaid = async (prisma, riderId, { walletOps = require('../walletOps'), notify, settings = require('../countrySettings.service'), now = new Date() } = {}) => {
  try {
    const ref = await prisma.tagReferral.findUnique({ where: { refereeId: riderId } });
    if (!ref || ref.status !== 'PENDING') return { rewarded: false };
    const rider = await prisma.user.findUnique({ where: { id: riderId }, select: { countryCode: true } });
    const { values, currency } = await settings.getEffectiveSettings(rider?.countryCode || 'NG');
    const amount = num(values.tag_referral_credit_amount);
    if (values.tag_referral_enabled !== true || amount <= 0) return { rewarded: false };
    const cap = num(values.tag_referral_monthly_cap) || 10;
    const recent = await prisma.tagReferral.count({ where: { referrerId: ref.referrerId, status: 'REWARDED', rewardedAt: { gte: new Date(now.getTime() - 30 * 86400000) } } });
    if (recent >= cap) return { rewarded: false, capped: true };
    const done = await prisma.$transaction(async (tx) => {
      const claimed = await tx.tagReferral.updateMany({ where: { id: ref.id, status: 'PENDING' }, data: { status: 'REWARDED', amount, currency, rewardedAt: now } });
      if (claimed.count !== 1) return false;
      for (const [who, role] of [[ref.referrerId, 'referrer'], [ref.refereeId, 'referee']]) {
        let w = await tx.wallet.findUnique({ where: { userId: who }, select: { id: true, currency: true } });
        if (!w) w = await tx.wallet.create({ data: { userId: who, balance: 0, currency }, select: { id: true, currency: true } });
        await walletOps.creditWallet(tx, { id: w.id }, amount, { refType: 'TAG_REFERRAL', refId: ref.id, memo: 'Tag Along referral credit', actor: null, currency, counter: MARKETING, idempotencyKey: `tag-referral:${ref.id}:${role}` });
        await tx.walletTransaction.create({ data: { walletId: w.id, type: 'CREDIT', amount, description: 'Tag Along referral credit', status: 'COMPLETED', reference: `TAGREF-${ref.id}-${role}` } });
      }
      return true;
    });
    if (done && notify) for (const who of [ref.referrerId, ref.refereeId]) Promise.resolve(notify({ userId: who, title: 'Referral credit', message: `${currency} ${amount.toLocaleString()} was added to your wallet.`, type: 'TAG_REFERRAL', data: { referralId: ref.id } })).catch(() => {});
    return { rewarded: !!done, amount };
  } catch (_) { return { rewarded: false }; }
};

module.exports = { me, apply, onTripPaid, MARKETING };
