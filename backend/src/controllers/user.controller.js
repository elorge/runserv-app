// backend/src/controllers/user.controller.js
const prisma = require('../lib/prisma');
const { validationResult } = require('express-validator');
const { AppError } = require('../middleware/errorHandler');
const bcrypt = require('bcryptjs');
const crypto = require('crypto');
const notificationService = require('../services/notification.service');
const otpService = require('../services/otp.service');
const { logActivity } = require('../utils/auditLog'); // ← ADDED
const { normalizePhoneForStorage } = require('../utils/phone');
const { getCountryByCode } = require('../services/country.service');
const { normalizeLanguage, tr } = require('../utils/supportI18n');
const { pickRecipients } = require('../utils/supportRouting');

/**
 * @desc    Get user profile
 * @route   GET /api/users/profile
 * @access  Private
 */
exports.getProfile = async (req, res) => {
  const user = await prisma.user.findUnique({
    where: { id: req.user.id },
    select: {
      id: true, email: true, phone: true, firstName: true, lastName: true,
      role: true, profileImage: true, isVerified: true, isActive: true,
      createdAt: true, updatedAt: true,
      wallet: { select: { balance: true, currency: true } }
    }
  });

  if (!user) throw new AppError('User not found', 404);

  res.status(200).json({ success: true, data: { user } });
};

/**
 * @desc    Update user profile
 * @route   PUT /api/users/profile
 * @access  Private
 */
exports.updateProfile = async (req, res) => {
  const errors = validationResult(req);
  if (!errors.isEmpty()) {
    return res.status(400).json({ success: false, errors: errors.array() });
  }

  const { firstName, lastName, phone: rawPhone, profileImage } = req.body;

  // Store in the same canonical form registration uses (E.164 for the user's own
  // country; foreign or already-clean numbers pass through unchanged).
  const phone = rawPhone ? normalizePhoneForStorage(rawPhone, req.user.countryCode ?? 'NG') : rawPhone;

  if (phone && phone !== req.user.phone) {
    const existingUser = await prisma.user.findUnique({ where: { phone } });
    if (existingUser) throw new AppError('Phone number already in use', 400);
  }

  const updatedUser = await prisma.user.update({
    where: { id: req.user.id },
    data: {
      ...(firstName && { firstName }),
      ...(lastName  && { lastName  }),
      ...(phone     && { phone     }),
      ...(profileImage && { profileImage }),
    },
    select: {
      id: true, email: true, phone: true, firstName: true, lastName: true,
      role: true, profileImage: true, isVerified: true, createdAt: true,
    },
  });

  res.status(200).json({ success: true, message: 'Profile updated successfully', data: { user: updatedUser } });
};

/**
 * @desc    Update password
 * @route   PUT /api/users/password
 * @access  Private
 */
exports.updatePassword = async (req, res) => {
  const { currentPassword, newPassword } = req.body;

  if (!currentPassword || !newPassword)
    throw new AppError('Please provide current and new password', 400);
  if (newPassword.length < 8)
    throw new AppError('New password must be at least 8 characters', 400);

  const user = await prisma.user.findUnique({ where: { id: req.user.id } });

  const isPasswordValid = await bcrypt.compare(currentPassword, user.password);
  if (!isPasswordValid) throw new AppError('Current password is incorrect', 400);

  // ── OTP gate — flip ENABLE_PASSWORD_CHANGE_OTP=true once provider keys are in ──
if (process.env.ENABLE_PASSWORD_CHANGE_OTP === 'true' &&
      process.env.ENABLE_OTP_DELIVERY        === 'true') {

    const { code, tempToken } = await otpService.createOtp(user.id, 'CHANGE_PASSWORD');

    // FIX: only send via SMS if it's actually enabled. Email always sends
    // since it's the platform default here.
    const smsEnabled = process.env.ENABLE_SMS_DELIVERY === 'true';

    const sendPromises = [otpService.sendOtp(user, code, 'EMAIL')];
    if (smsEnabled) sendPromises.push(otpService.sendOtp(user, code, 'SMS'));

    await Promise.allSettled(sendPromises);

    return res.status(200).json({
      success:     true,
      requiresOtp: true,
      message:     smsEnabled
        ? 'A verification code has been sent to your email and phone.'
        : 'A verification code has been sent to your email.',
      data: {
        tempToken,
        maskedEmail: otpService.maskEmail(user.email),
        ...(smsEnabled && { maskedPhone: otpService.maskPhone(user.phone) }),
      },
    });
  }

  // ── OTP disabled — update directly ───────────────────────────────────────
  const hashedPassword = await bcrypt.hash(newPassword, 10);
  await prisma.user.update({ where: { id: req.user.id }, data: { password: hashedPassword } });

  // ← ADDED
  logActivity({
    userId:     req.user.id,
    action:     'password_changed',
    entityType: 'User',
    entityId:   req.user.id,
    details:    { role: req.user.role, via: 'direct' },
    req,
  });

  await notificationService.notify({
    userId:  req.user.id,
    title:   '🔑 Password Changed',
    message: 'Your account password was changed. If you did not do this, contact support immediately.',
    type:    'SECURITY_CHANGE',
    data:    {},
  }).catch(() => {});

  res.status(200).json({ success: true, message: 'Password updated successfully' });
};

exports.verifyPasswordChangeOtp = async (req, res) => {
  const { code, tempToken, newPassword } = req.body;

  if (!code || !tempToken || !newPassword)
    throw new AppError('Code, session token, and new password are required', 400);
  if (newPassword.length < 8)
    throw new AppError('New password must be at least 8 characters', 400);

  const result = await otpService.verifyOtp(tempToken, String(code));
  if (!result.valid) throw new AppError(result.reason, 400);

  if (result.userId !== req.user.id)
    throw new AppError('Session mismatch', 403);

  const hashedPassword = await bcrypt.hash(newPassword, 10);
  await prisma.user.update({ where: { id: req.user.id }, data: { password: hashedPassword } });

  // ← ADDED
  logActivity({
    userId:     req.user.id,
    action:     'password_changed',
    entityType: 'User',
    entityId:   req.user.id,
    details:    { role: req.user.role, via: 'otp' },
    req,
  });

  await notificationService.notify({
    userId:  req.user.id,
    title:   '🔑 Password Changed',
    message: 'Your account password was changed. If you did not do this, contact support immediately.',
    type:    'SECURITY_CHANGE',
    data:    {},
  }).catch(() => {});

  res.status(200).json({ success: true, message: 'Password updated successfully' });
};

/**
 * @desc    A rider applies to drive or deliver with the SAME account (no second sign-up).
 *          Sets the stored role to DRIVER or DELIVERY_PARTNER. Dispatch is unaffected: nobody receives work until the
 *          Driver app has collected vehicle and documents and an admin approves the profile, exactly as for anyone who
 *          signs up as a driver. In the customer app they keep acting as a customer (utils/actingRole.js).
 * @route   POST /api/users/apply-to-earn   { role: 'DRIVER' | 'DELIVERY_PARTNER' }
 * @access  Private (either app)
 */
exports.applyToEarn = async (req, res) => {
  const errors = validationResult(req);
  if (!errors.isEmpty()) return res.status(400).json({ success: false, errors: errors.array() });

  const want    = req.body.role;
  const current = req.user.accountRole || req.user.role;   // the STORED role, whichever app is calling
  const label   = (r) => (r === 'DRIVER' ? 'driver' : 'courier');

  if (current === want) {
    return res.status(200).json({ success: true, message: `You have already applied as a ${label(want)}.`, data: { role: want, alreadyApplied: true } });
  }
  const isEarner = ['DRIVER', 'DELIVERY_PARTNER'].includes(current);
  if (current !== 'CUSTOMER' && !isEarner) throw new AppError('This account type cannot apply to drive or deliver.', 403);

  // Changing between driver and courier is only possible before any application exists for the first choice.
  if (isEarner) {
    const [dp, pp] = await Promise.all([
      prisma.driverProfile.findUnique({ where: { userId: req.user.id }, select: { id: true } }),
      prisma.deliveryPartnerProfile.findUnique({ where: { userId: req.user.id }, select: { id: true } }),
    ]);
    if (dp || pp) {
      throw Object.assign(new AppError(`Your application is already under way as a ${label(current)}. Contact support if you need to change it.`, 409), { code: 'EARN_ROLE_LOCKED' });
    }
  }

  // Drivers need to be reachable, and payouts must exist where they live (same rule as signing up as a driver).
  if (!req.user.phone) throw Object.assign(new AppError('Add your phone number first. Riders and senders need to be able to call you.', 400), { code: 'PHONE_REQUIRED' });
  const { getRegistrationCountries } = require('../services/country.service');
  const allowed = await getRegistrationCountries(want);
  const home = String(req.user.countryCode || 'NG').toUpperCase();
  if (!allowed.some((c) => c.code === home)) {
    throw new AppError(`Driving and delivery with Runserv are not open in your country yet.`, 400);
  }

  // Conditional write: if the role changed under us (two taps, two devices) nothing is overwritten.
  const changed = await prisma.user.updateMany({ where: { id: req.user.id, role: current }, data: { role: want } });
  if (changed.count !== 1) throw Object.assign(new AppError('Your account changed just now. Please try again.', 409), { code: 'CONFLICT' });

  logActivity({
    userId: req.user.id, action: 'applied_to_earn', entityType: 'User', entityId: req.user.id,
    details: { from: current, to: want, via: req.headers['x-app-variant'] || 'unknown' }, req,
  });

  await notificationService.notify({
    userId:  req.user.id,
    title:   `Your ${label(want)} application has started`,
    message: `Open the Runserv Driver app, sign in with the same details, and add your vehicle and documents. We will review them and let you know.`,
    type:    'profile_started',
    data:    { role: want },
  }).catch(() => {});

  res.status(200).json({ success: true, message: `Great. Next, finish your ${label(want)} application in the Runserv Driver app.`, data: { role: want } });
};

/**
 * @desc    Take back a driver/courier application that has not gone anywhere yet, so the account is a customer again
 *          (for example to open a fleet partner account with the same email).
 * @route   POST /api/users/withdraw-earner-application
 * @access  Private
 * Only while NO driver or courier profile exists: once a profile (vehicle, licence, documents) is on file, or the
 * person has ever been approved, staff must make the change. The write is conditional on the stored role.
 */
exports.withdrawEarnerApplication = async (req, res) => {
  const current = req.user.accountRole || req.user.role;
  if (current === 'CUSTOMER') {
    return res.status(200).json({ success: true, message: 'Your account is already a customer account.', data: { role: 'CUSTOMER', alreadyCustomer: true } });
  }
  if (!['DRIVER', 'DELIVERY_PARTNER'].includes(current)) throw new AppError('This account type cannot be changed here.', 403);

  const [dp, pp] = await Promise.all([
    prisma.driverProfile.findUnique({ where: { userId: req.user.id }, select: { id: true } }),
    prisma.deliveryPartnerProfile.findUnique({ where: { userId: req.user.id }, select: { id: true } }),
  ]);
  if (dp || pp) {
    throw Object.assign(new AppError('Your application already has vehicle or document details on file. Please contact support to change it.', 409), { code: 'EARN_WITHDRAW_LOCKED' });
  }

  const changed = await prisma.user.updateMany({ where: { id: req.user.id, role: current }, data: { role: 'CUSTOMER' } });
  if (changed.count !== 1) throw Object.assign(new AppError('Your account changed just now. Please try again.', 409), { code: 'CONFLICT' });

  logActivity({ userId: req.user.id, action: 'withdrew_earner_application', entityType: 'User', entityId: req.user.id, details: { from: current, to: 'CUSTOMER' }, req });
  res.status(200).json({ success: true, message: 'Your application was withdrawn. This is a customer account again.', data: { role: 'CUSTOMER' } });
};

/**
 * @desc    Upload profile image URL
 * @route   POST /api/users/profile-image
 * @access  Private
 */
exports.uploadProfileImage = async (req, res) => {
  const { imageUrl } = req.body;
  if (!imageUrl) throw new AppError('Image URL is required', 400);

  const updatedUser = await prisma.user.update({
    where: { id: req.user.id },
    data: { profileImage: imageUrl },
    select: { id: true, firstName: true, lastName: true, profileImage: true },
  });

  res.status(200).json({ success: true, message: 'Profile image updated', data: { user: updatedUser } });
};

/**
 * @desc    Delete account (anonymizing hard-delete)
 * @route   DELETE /api/users/account
 * @access  Private
 */
exports.deleteAccount = async (req, res) => {
  const { password } = req.body;
  if (!password) throw new AppError('Password is required to delete account', 400);
  // One account serves both apps. Deleting it from the customer app would also erase the driver/courier side, so that
  // has to be done from the Driver app where the person sees what they are removing.
  if (req.user.accountRole && req.user.accountRole !== req.user.role)
    throw Object.assign(new AppError('This account is also your driver account. To delete it, open the Runserv Driver app and delete it from there.', 409), { code: 'ACCOUNT_SHARED_WITH_DRIVER' });

  const user = await prisma.user.findUnique({
    where: { id: req.user.id },
    include: { wallet: true },
  });
  if (!user) throw new AppError('User not found', 404);

  const isPasswordValid = await bcrypt.compare(password, user.password);
  if (!isPasswordValid) throw new AppError('Incorrect password', 400);

  await require('../services/savings.service').assertNothingSaved(prisma, user.id);

  // Guard: don't delete accounts holding funds — ask them to withdraw first.
  if (user.wallet && Number(user.wallet.balance) > 0) {
    throw new AppError(
      'Please withdraw your wallet balance before deleting your account.',
      400
    );
  }

  const anonymizedEmail = `deleted_${user.id}@runserv.deleted`;
  const anonymizedPhone = `deleted_${user.id}`;

  await prisma.user.update({
    where: { id: user.id },
    data: {
      email:               anonymizedEmail,
      phone:                anonymizedPhone,
      firstName:            'Deleted',
      lastName:             'User',
      password:             crypto.randomBytes(32).toString('hex'), // unusable
      profileImage:         null,
      isActive:             false,
      isDeleted:             true,
      deletedAt:             new Date(),
      emailVerifyToken:      null,
      passwordResetToken:    null,
      twoFactorEnabled:      false,
      twoFactorMethod:       null,
    },
  });

  // ← ADDED — self-service deletion, distinct from admin.controller.js's
  // 'user_deleted' (admin-initiated). Same entityType/entityId, different
  // action string, so the two are distinguishable in the audit trail.
  logActivity({
    userId:     req.user.id,
    action:     'account_deleted_self',
    entityType: 'User',
    entityId:   req.user.id,
    details:    { role: user.role, hadWalletBalance: false },
    req,
  });

  res.status(200).json({ success: true, message: 'Account deleted successfully' });
};

// ─── helper: build per-star breakdown + weighted average from a ratings array ──
function buildRatingBreakdown(ratings) {
  // ratings: array of { rating: number }
  const breakdown = { 1: 0, 2: 0, 3: 0, 4: 0, 5: 0 };
  let weightedSum = 0;

  for (const r of ratings) {
    const star = Math.min(5, Math.max(1, Math.round(r.rating)));
    breakdown[star] = (breakdown[star] || 0) + 1;
    weightedSum += r.rating;
  }

  const total   = ratings.length;
  const average = total > 0 ? weightedSum / total : 0;

  return { breakdown, total, average };
}

/**
 * @desc    Get user statistics
 * @route   GET /api/users/stats
 * @access  Private
 */
exports.getUserStats = async (req, res) => {
  const userId = req.user.id;

  if (req.user.role === 'CUSTOMER') {
    const [totalRides, totalDeliveries, totalSpent, wallet] = await Promise.all([
      prisma.ride.count({ where: { customerId: userId, status: 'COMPLETED' } }),
      prisma.delivery.count({ where: { customerId: userId, status: 'DELIVERED' } }),
      prisma.payment.aggregate({ where: { userId, status: 'COMPLETED' }, _sum: { amount: true } }),
      prisma.wallet.findUnique({ where: { userId }, select: { balance: true } }),
    ]);
    return res.status(200).json({
      success: true,
      data: {
        totalRides, totalDeliveries,
        totalSpent:    totalSpent._sum.amount || 0,
        walletBalance: wallet?.balance        || 0,
      },
    });
  }

  if (req.user.role === 'DRIVER') {
    const [completedRides, totalEarnings, driverProfile, rawRatings] = await Promise.all([
      prisma.ride.count({ where: { driverId: userId, status: 'COMPLETED' } }),
      prisma.ride.aggregate({ where: { driverId: userId, status: 'COMPLETED' }, _sum: { actualFare: true } }),
      prisma.driverProfile.findUnique({ where: { userId }, select: { rating: true, totalRides: true } }),
      // Fetch every rating this driver has received with the comment + ride info
      prisma.rating.findMany({
        where:   { ride: { driverId: userId } },
        select:  { rating: true, comment: true, createdAt: true, ride: { select: { pickupAddress: true, dropoffAddress: true } } },
        orderBy: { createdAt: 'desc' },
      }),
    ]);

    const { breakdown, total, average } = buildRatingBreakdown(rawRatings);

    return res.status(200).json({
      success: true,
      data: {
        completedRides,
        totalEarnings:   totalEarnings._sum.actualFare || 0,
        rating:          average,                  // live-computed weighted average
        totalRides:      driverProfile?.totalRides || 0,
        totalRatings:    total,
        ratingBreakdown: breakdown,                // { 1: N, 2: N, 3: N, 4: N, 5: N }
        // Most-recent ratings so the screen can show what customers said
        recentRatings: rawRatings.slice(0, 20).map(r => ({
          stars:         r.rating,
          comment:       r.comment ?? null,
          createdAt:     r.createdAt,
          pickupAddress: r.ride?.pickupAddress ?? null,
        })),
      },
    });
  }

  if (req.user.role === 'DELIVERY_PARTNER') {
    const [completedDeliveries, totalEarnings, partnerProfile, rawRatings] = await Promise.all([
      prisma.delivery.count({ where: { partnerId: userId, status: 'DELIVERED' } }),
      prisma.delivery.aggregate({ where: { partnerId: userId, status: 'DELIVERED' }, _sum: { actualFee: true } }),
      prisma.deliveryPartnerProfile.findUnique({ where: { userId }, select: { rating: true, totalDeliveries: true } }),
      prisma.rating.findMany({
        where:   { delivery: { partnerId: userId } },
        select:  { rating: true, comment: true, createdAt: true, delivery: { select: { pickupAddress: true, dropoffAddress: true } } },
        orderBy: { createdAt: 'desc' },
      }),
    ]);

    const { breakdown, total, average } = buildRatingBreakdown(rawRatings);

    return res.status(200).json({
      success: true,
      data: {
        completedDeliveries,
        totalEarnings:    totalEarnings._sum.actualFee || 0,
        rating:           average,
        totalDeliveries:  partnerProfile?.totalDeliveries || 0,
        totalRatings:     total,
        ratingBreakdown:  breakdown,
        recentRatings: rawRatings.slice(0, 20).map(r => ({
          stars:         r.rating,
          comment:       r.comment ?? null,
          createdAt:     r.createdAt,
          pickupAddress: r.delivery?.pickupAddress ?? null,
        })),
      },
    });
  }

  res.status(200).json({ success: true, data: {} });
};

/**
 * @desc    Submit a support ticket
 * @route   POST /api/users/support-ticket
 * @access  Private
 */
exports.submitSupportTicket = async (req, res) => {
  const errors = validationResult(req);
  if (!errors.isEmpty())
    return res.status(400).json({ success: false, errors: errors.array() });

  const { subject, description } = req.body;
  const support = require('../services/supportTicket.service');
  let prep;
  try { prep = await support.prepare(prisma, req.user, req.body); } catch (e) { return res.status(e.status || 400).json({ success: false, message: e.message, code: e.code }); }
  const { category, priority } = prep;

  // Ticket belongs to the customer's market, answered in the language they use in the app
  // (falling back to the country's default language).
  const countryCode = String(req.user.countryCode || 'NG').toUpperCase();
  const country     = await getCountryByCode(countryCode);
  const language    = normalizeLanguage(req.body.language, country.languageCode);

  const ticketCount  = await prisma.supportTicket.count();
  const ticketNumber = `TKT-${String(ticketCount + 1).padStart(6, '0')}`;

  const ticket = await prisma.supportTicket.create({
    data: { userId: req.user.id, ticketNumber, subject, description, category, priority, countryCode, language, refType: prep.refType, refId: prep.refId, refLabel: prep.refLabel },
  });
  await support.raiseSafety(ticket);

  const adminUsers = await prisma.user.findMany({
    where:  { role: { in: ['ADMIN', 'SUPER_ADMIN', 'SUPPORT'] }, isActive: true },
    select: { id: true, role: true, supportCountries: true, supportLanguages: true },
  });

  // Only staff covering this country + language are notified (everyone if nobody is assigned).
  const recipients = pickRecipients(adminUsers, { countryCode, language });

  await Promise.allSettled(
    recipients.map(admin =>
      notificationService.notify({
        userId:  admin.id,
        title:   `New Ticket #${ticketNumber}`,
        message: `${subject} — ${category} • ${priority} priority • ${countryCode}/${language.toUpperCase()}${prep.refLabel ? ` • ${prep.refLabel}` : ''}`,
        type:    'new_support_ticket',
        data:    { ticketId: ticket.id, ticketNumber, category, priority, countryCode, language },
      })
    )
  );

  res.status(201).json({
    success: true,
    message: tr(language, 'submitted'),
    data:    { ticket },
  });
};

/**
 * @desc    Get user's own support tickets (list)
 * @route   GET /api/users/support-tickets
 * @access  Private
 */
exports.getSupportTickets = async (req, res) => {
  const { page = 1, limit = 10, status } = req.query;
  const skip = (parseInt(page) - 1) * parseInt(limit);

  const where = { userId: req.user.id };
  if (status) where.status = status;

  const [tickets, total] = await Promise.all([
    prisma.supportTicket.findMany({
      where,
      orderBy: { createdAt: 'desc' },
      skip,
      take: parseInt(limit),
    }),
    prisma.supportTicket.count({ where }),
  ]);

  res.status(200).json({
    success: true,
    data: { tickets, pagination: { total, page: parseInt(page), pages: Math.ceil(total / parseInt(limit)) } },
  });
};

/**
 * @desc    Get a single support ticket with full reply thread (owner only)
 * @route   GET /api/users/support-tickets/:id
 * @access  Private
 */
exports.getSupportTicketById = async (req, res) => {
  const { id } = req.params;

  const ticket = await prisma.supportTicket.findUnique({
    where: { id },
    include: {
      replies: {
        orderBy: { createdAt: 'asc' },
        include: {
          author: {
            select: { id: true, firstName: true, lastName: true, role: true },
          },
        },
      },
    },
  });

  if (!ticket) throw new AppError('Ticket not found', 404);
  if (ticket.userId !== req.user.id) throw new AppError('Unauthorized', 403);

  res.status(200).json({ success: true, data: { ticket } });
};

/**
 * @desc    Customer adds a follow-up reply to their own open ticket
 * @route   POST /api/users/support-tickets/:id/reply
 * @access  Private
 */
exports.addTicketReply = async (req, res) => {
  const errors = validationResult(req);
  if (!errors.isEmpty())
    return res.status(400).json({ success: false, errors: errors.array() });

  const { id }      = req.params;
  const { message } = req.body;

  const ticket = await prisma.supportTicket.findUnique({ where: { id } });

  if (!ticket)                       throw new AppError('Ticket not found', 404);
  if (ticket.userId !== req.user.id) throw new AppError('Unauthorized', 403);
  if (['resolved', 'closed'].includes(ticket.status))
    throw new AppError('Cannot reply to a resolved or closed ticket. Please submit a new ticket if you need further help.', 400);

  const reply = await prisma.ticketReply.create({
    data: {
      ticketId: id,
      authorId: req.user.id,
      message:  message.trim(),
      isAdmin:  false,
    },
    include: {
      author: { select: { id: true, firstName: true, lastName: true, role: true } },
    },
  });

  if (ticket.assignedTo) {
    await notificationService.notify({
      userId:  ticket.assignedTo,
      title:   `Customer replied on #${ticket.ticketNumber}`,
      message: message.trim().slice(0, 120),
      type:    'ticket_customer_reply',
      data:    { ticketId: id, ticketNumber: ticket.ticketNumber },
    }).catch(() => {});
  }

  res.status(201).json({ success: true, message: 'Reply sent', data: { reply } });
};

/**
 * @desc    Submit app feedback
 * @route   POST /api/users/feedback
 * @access  Private
 */
exports.submitFeedback = async (req, res) => {
  const errors = validationResult(req);
  if (!errors.isEmpty())
    return res.status(400).json({ success: false, errors: errors.array() });

  const { rating, comment, category, platform, appVersion } = req.body;

  const feedback = await prisma.appFeedback.create({
    data: { userId: req.user.id, rating, comment, category, platform, appVersion },
  });

  res.status(201).json({ success: true, message: 'Feedback submitted. Thank you!', data: { feedback } });
};

/**
 * @desc    Validate and preview a promo code
 * @route   POST /api/users/apply-promo
 * @access  Private
 */
exports.applyPromoCode = async (req, res) => {
  const errors = validationResult(req);
  if (!errors.isEmpty())
    return res.status(400).json({ success: false, errors: errors.array() });

  const { code, amount, serviceType } = req.body;

  const promo = await prisma.promoCode.findFirst({
    where: {
      code:          code.toUpperCase(),
      isActive:      true,
      validFrom:     { lte: new Date() },
      validUntil:    { gte: new Date() },
      applicableFor: { in: [serviceType, 'both'] },
    },
  });

  if (!promo) throw new AppError('Invalid, expired, or inapplicable promo code', 400);
  if (promo.maxUses && promo.currentUses >= promo.maxUses)
    throw new AppError('Promo code usage limit reached', 400);
  if (promo.minPurchaseAmount && amount < promo.minPurchaseAmount)
    throw new AppError(`Minimum order amount of ₦${promo.minPurchaseAmount} required for this promo`, 400);

  const discountAmount = promo.discountType === 'percentage'
    ? amount * (promo.discountValue / 100)
    : Math.min(promo.discountValue, amount);

  const finalAmount = amount - discountAmount;

  res.status(200).json({
    success: true,
    message: 'Promo code applied!',
    data: {
      code:           promo.code,
      discountType:   promo.discountType,
      discountValue:  promo.discountValue,
      discountAmount: discountAmount.toFixed(2),
      originalAmount: amount.toFixed(2),
      finalAmount:    finalAmount.toFixed(2),
      description:    promo.description,
    },
  });
};

module.exports = exports;
