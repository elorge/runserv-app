'use strict';
// Move a seat to another Runserv person (free, until the transfer cutoff before the event). What was paid and what is still owed move with it.
const B = require('./travelBooking.service');
const terms = require('./travelTerms.service');
const { err, addEvent } = B;
const num = (v, d = 0) => (v === null || v === undefined || Number.isNaN(Number(v)) ? d : Number(v));

const findRecipient = async (prisma, { email, phone, publicId }) => {
  const or = [];
  if (email) or.push({ email: String(email).trim().toLowerCase() });
  if (phone) or.push({ phone: String(phone).trim() });
  if (publicId) or.push({ publicId: String(publicId).trim().toUpperCase() });
  if (!or.length) throw err('Give the email, phone number or Runserv ID of the person.', 400, 'TRAVEL_BAD_RECIPIENT');
  const u = await prisma.user.findFirst({ where: { OR: or }, select: { id: true, firstName: true, lastName: true, phoneVerifiedAt: true, isSuspended: true, countryCode: true } });
  if (!u) throw err('No Runserv account matches that. They need to sign up first.', 404, 'TRAVEL_RECIPIENT_NOT_FOUND');
  return u;
};

const transfer = async (prisma, user, bookingId, to, { notify, now = new Date() } = {}) => {
  const b = await B.loadOwn(prisma, user, bookingId);
  if (!['RESERVED', 'PAID'].includes(b.status)) throw err('Only a booked seat can be transferred.', 409, 'TRAVEL_BAD_STATE');
  if (b.sponsorCodeId) throw err('A company seat cannot be transferred. Hand it back so your company can give it to someone else.', 409, 'TRAVEL_SPONSOR_NO_TRANSFER');
  const cutoff = +new Date(b.event.startAt) - num(b.planSnapshot?.transferCutoffHours, 48) * 3600000;
  if (+now >= cutoff) throw err('It is too close to the event to transfer this seat.', 409, 'TRAVEL_TRANSFER_CLOSED');
  const r = await findRecipient(prisma, to || {});
  if (r.id === user.id) throw err('That is your own account.', 400, 'TRAVEL_BAD_RECIPIENT');
  if (r.isSuspended || !r.phoneVerifiedAt || (r.countryCode || 'NG') !== b.event.countryCode) throw err('That person cannot receive this seat. They need a verified Runserv account in the same country.', 409, 'TRAVEL_RECIPIENT_NOT_ELIGIBLE');
  if (!(await terms.hasAccepted(prisma, r.id))) throw err('That person must open Travel in the Runserv app and accept the terms first.', 409, 'TRAVEL_RECIPIENT_TERMS');
  if (await prisma.travelBooking.findFirst({ where: { eventId: b.eventId, userId: r.id, status: { in: B.LIVE } }, select: { id: true } })) throw err('That person already has a booking for this event.', 409, 'TRAVEL_RECIPIENT_BOOKED');
  try {
    await prisma.$transaction(async (tx) => {
      const c = await tx.travelBooking.updateMany({ where: { id: b.id, userId: user.id, status: b.status, paidTotal: b.paidTotal }, data: { userId: r.id, autoPay: false } });
      if (c.count !== 1) throw err('Your booking changed. Please check it and try again.', 409, 'TRAVEL_BOOKING_CHANGED');
      await tx.travelTransfer.create({ data: { bookingId: b.id, fromUserId: user.id, toUserId: r.id } });
      await addEvent(tx, b.id, 'TRANSFERRED', { from: user.id, to: r.id }, user.id);
    });
  } catch (x) {
    if (x?.code === 'P2002') throw err('That person already has a booking for this event.', 409, 'TRAVEL_RECIPIENT_BOOKED');
    throw x;
  }
  if (notify) {
    notify({ userId: r.id, title: 'A seat was transferred to you', message: `You now have a seat for ${b.event.title}. Open My trips to see what is paid and what is due.`, type: 'TRAVEL_TRANSFER', data: { bookingId: b.id } }).catch(() => {});
    notify({ userId: user.id, title: 'Seat transferred', message: `Your seat for ${b.event.title} now belongs to ${r.firstName}.`, type: 'TRAVEL_TRANSFER', data: { bookingId: b.id } }).catch(() => {});
  }
  return { bookingId: b.id, transferredTo: { firstName: r.firstName } };
};
module.exports = { transfer };
