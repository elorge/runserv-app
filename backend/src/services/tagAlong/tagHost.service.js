'use strict';
// Tag Along host onboarding: a car owner applies (ID, selfie, licence, car), staff approve or reject with a note.
const { AppError } = require('../../middleware/errorHandler');
const { parsePrivateRef } = require('../../utils/storageRef');

// Each document must be a private reference that was uploaded to its own Tag Along folder (so an ID cannot be passed off as a selfie).
const DOC_FOLDER = { idDocUrl: 'runserv/tag/ids/', selfieUrl: 'runserv/tag/selfies/', licenceDocUrl: 'runserv/tag/licence/' };
const docOk = (field, ref) => { const r = parsePrivateRef(ref); return !!r && r.publicId.startsWith(DOC_FOLDER[field]); };

const err = (msg, status, code) => Object.assign(new AppError(msg, status), { code });

const normalizePlate = (p) => String(p || '').toUpperCase().replace(/[\s-]+/g, '');
const clean = (v, max = 60) => String(v ?? '').trim().replace(/\s+/g, ' ').slice(0, max);
const isDateStr = (s) => /^\d{4}-\d{2}-\d{2}$/.test(String(s || '')) && !Number.isNaN(Date.parse(s));
const isHttpUrl = (u) => /^https:\/\/[^\s]+$/i.test(String(u || ''));

/** Pure. Returns { ok, errors:{field:message}, value } */
const validateApplication = (input = {}, { maxSeats = 4, now = new Date() } = {}) => {
  const errors = {};
  const v = input.vehicle || {};
  const today = now.toISOString().slice(0, 10);

  const licenceNumber = clean(input.licenceNumber, 30).toUpperCase();
  if (licenceNumber.length < 5) errors.licenceNumber = 'Enter the number on your driver\'s licence.';
  if (!isDateStr(input.licenceExpiry) || input.licenceExpiry <= today) errors.licenceExpiry = 'Your licence must not be expired.';
  for (const [f, label] of [['idDocUrl', 'a photo of your ID'], ['selfieUrl', 'a selfie'], ['licenceDocUrl', 'a photo of your driver\'s licence']]) {
    if (!docOk(f, input[f])) errors[f] = `Please upload ${label}.`;
  }

  const plate = normalizePlate(v.plate);
  if (!/^[A-Z0-9]{5,10}$/.test(plate)) errors['vehicle.plate'] = 'Enter the plate number as shown on the car.';
  const make = clean(v.make, 30), model = clean(v.model, 30), colour = clean(v.colour, 20);
  if (make.length < 2) errors['vehicle.make'] = 'Enter the car make.';
  if (model.length < 1) errors['vehicle.model'] = 'Enter the car model.';
  if (colour.length < 3) errors['vehicle.colour'] = 'Enter the car colour.';
  const year = v.year === undefined || v.year === null || v.year === '' ? null : Number(v.year);
  if (year !== null && !(Number.isInteger(year) && year >= 1990 && year <= now.getUTCFullYear() + 1)) errors['vehicle.year'] = 'Enter a valid year.';
  const seats = Number(v.seatsOffered);
  if (!(Number.isInteger(seats) && seats >= 1 && seats <= maxSeats)) errors['vehicle.seatsOffered'] = `Offer between 1 and ${maxSeats} seats (not counting yours).`;
  const photos = Array.isArray(v.photoUrls) ? v.photoUrls.filter(Boolean) : [];
  if (photos.length < 1 || photos.length > 4 || !photos.every(isHttpUrl)) errors['vehicle.photoUrls'] = 'Add 1 to 4 clear photos of the car.';
  if (v.insuranceExpiry && !isDateStr(v.insuranceExpiry)) errors['vehicle.insuranceExpiry'] = 'Enter a valid date.';

  if (Object.keys(errors).length) return { ok: false, errors };
  return {
    ok: true, errors: {},
    value: {
      licenceNumber, licenceExpiry: input.licenceExpiry,
      idDocUrl: input.idDocUrl, selfieUrl: input.selfieUrl, licenceDocUrl: input.licenceDocUrl,
      vehicle: { plate, make, model, colour, year, seatsOffered: seats, photoUrls: photos, insuranceExpiry: v.insuranceExpiry || null },
    },
  };
};

const hostView = (h) => h && ({
  id: h.id, status: h.status, strikes: h.strikes, ratingAvg: Number(h.ratingAvg), ratingCount: h.ratingCount, completedTrips: h.completedTrips,
  rejectionReason: h.rejectionReason || null, approvedAt: h.approvedAt, licenceExpiry: h.licenceExpiry,
  hasId: !!h.idDocUrl, hasSelfie: !!h.selfieUrl, hasLicence: !!h.licenceDocUrl,
  vehicles: (h.vehicles || []).map((x) => ({ id: x.id, plate: x.plate, make: x.make, model: x.model, colour: x.colour, year: x.year, seatsOffered: x.seatsOffered, photoUrls: x.photoUrls })),
});

const getMine = async (prisma, userId) => hostView(await prisma.tagHost.findUnique({ where: { userId }, include: { vehicles: true } }));

/** Create or re-submit an application. A rejected host may re-apply; an approved or suspended one may not. */
const apply = async (prisma, user, input, { settings } = {}) => {
  if (!user.phoneVerifiedAt) throw err('Please verify your phone number first.', 403, 'TAG_PHONE_NOT_VERIFIED');
  const svc = settings || require('../countrySettings.service');
  const { values } = await svc.getEffectiveSettings(user.countryCode || 'NG');
  await require('./tagTerms.service').requireAccepted(prisma, user.id, 'HOST', values);
  const check = validateApplication(input, { maxSeats: values.tag_max_seats_per_car });
  if (!check.ok) throw Object.assign(err('Please check the highlighted details.', 422, 'TAG_APPLICATION_INVALID'), { details: { fields: check.errors } });
  const a = check.value;

  const existing = await prisma.tagHost.findUnique({ where: { userId: user.id }, include: { vehicles: true } });
  if (existing?.status === 'APPROVED') throw err('You are already an approved host.', 409, 'TAG_ALREADY_HOST');
  if (existing?.status === 'SUSPENDED') throw err('Your host account is suspended. Please contact support.', 403, 'TAG_HOST_SUSPENDED');

  const plateOwner = await prisma.tagVehicle.findUnique({ where: { plate: a.vehicle.plate } });
  if (plateOwner && plateOwner.hostId !== existing?.id) throw err('That plate number is already registered to another host.', 409, 'TAG_PLATE_TAKEN');

  const hostData = { licenceNumber: a.licenceNumber, licenceExpiry: new Date(a.licenceExpiry), idDocUrl: a.idDocUrl, selfieUrl: a.selfieUrl, licenceDocUrl: a.licenceDocUrl, status: 'PENDING', rejectionReason: null };
  const host = existing
    ? await prisma.tagHost.update({ where: { id: existing.id }, data: hostData })
    : await prisma.tagHost.create({ data: { userId: user.id, ...hostData } });
  const vData = { ...a.vehicle, insuranceExpiry: a.vehicle.insuranceExpiry ? new Date(a.vehicle.insuranceExpiry) : null };
  const vehicle = existing?.vehicles?.[0];
  if (vehicle) await prisma.tagVehicle.update({ where: { id: vehicle.id }, data: vData });
  else await prisma.tagVehicle.create({ data: { hostId: host.id, ...vData } });
  require('../staffAlert').staffAlert({ type: 'tag_host_application', title: 'New Tag Along host application', message: 'A host application is waiting for review.', path: `/tag-along/hosts?focus=${host.id}`, key: host.id });
  return getMine(prisma, user.id);
};

// ── Staff side ───────────────────────────────────────────────────────────────
const DECISIONS = {
  approve:   { from: ['PENDING'],              to: 'APPROVED',  needReason: false, title: 'You are approved to host',   msg: () => 'Your Tag along host application was approved. You can now create your route.' },
  reject:    { from: ['PENDING'],              to: 'REJECTED',  needReason: true,  title: 'Host application update',    msg: (r) => `Your host application was not approved: ${r} You can correct this and apply again.` },
  suspend:   { from: ['APPROVED'],             to: 'SUSPENDED', needReason: true,  title: 'Host account suspended',     msg: (r) => `Your host account has been suspended: ${r}` },
  reinstate: { from: ['SUSPENDED', 'REJECTED'], to: 'APPROVED',  needReason: false, title: 'Host account restored',      msg: () => 'Your Tag along host account is active again.' },
};

const decide = async (prisma, { hostId, action, admin, reason, notify, audit }) => {
  const d = DECISIONS[action];
  if (!d) throw err('Unknown action.', 400, 'TAG_BAD_ACTION');
  const note = clean(reason, 300);
  if (d.needReason && note.length < 5) throw err('Please give a short reason the host can read.', 400, 'TAG_REASON_REQUIRED');
  const host = await prisma.tagHost.findUnique({ where: { id: hostId } });
  if (!host) throw err('Host not found.', 404, 'TAG_NOT_FOUND');
  if (!d.from.includes(host.status)) throw err(`This host is ${host.status.toLowerCase()}; that action does not apply.`, 409, 'TAG_BAD_STATE');
  // Claim atomically so two reviewers cannot decide the same application.
  const r = await prisma.tagHost.updateMany({
    where: { id: hostId, status: host.status },
    data: { status: d.to, rejectionReason: d.to === 'APPROVED' ? null : note || null, approvedAt: d.to === 'APPROVED' ? new Date() : host.approvedAt, approvedBy: d.to === 'APPROVED' ? admin.id : host.approvedBy },
  });
  if (r.count !== 1) throw err('Another reviewer just changed this application.', 409, 'TAG_BAD_STATE');
  if (audit) await audit({ userId: admin.id, action: `tag_host_${action}`, entityType: 'tagHost', entityId: hostId, details: { reason: note || null, from: host.status, to: d.to } });
  if (action === 'suspend') await require('./tagCancel.service').cancelHostFutureTrips(prisma, hostId, { reason: 'The host account was suspended', notify }).catch(() => {});
  if (notify) await notify({ userId: host.userId, title: d.title, message: d.msg(note), type: 'TAG_HOST', data: { status: d.to } }).catch(() => {});
  return { id: hostId, status: d.to };
};

module.exports = { validateApplication, normalizePlate, apply, getMine, decide, hostView, DECISIONS };
