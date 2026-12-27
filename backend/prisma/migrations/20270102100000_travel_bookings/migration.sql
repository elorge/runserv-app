-- Travel and Tours, slice T2: bookings, payments, refunds, timeline, transfers, reminder log.
--   2) cd backend && npx prisma migrate resolve --applied 20270102100000_travel_bookings
--   3) npx prisma generate
ALTER TABLE "TravelEvent" ADD COLUMN IF NOT EXISTS "resaleEvaluatedAt" TIMESTAMPTZ(6);
ALTER TABLE "TravelEvent" ADD COLUMN IF NOT EXISTS "cancelReason" TEXT;

CREATE TABLE IF NOT EXISTS "TravelBooking" (
  "id" TEXT NOT NULL DEFAULT (gen_random_uuid())::text,
  "ref" TEXT NOT NULL, "eventId" TEXT NOT NULL, "userId" TEXT NOT NULL,
  "qty" INTEGER NOT NULL,
  "unitPrice" DECIMAL(12,2) NOT NULL, "extrasTotal" DECIMAL(12,2) NOT NULL DEFAULT 0, "total" DECIMAL(12,2) NOT NULL,
  "status" TEXT NOT NULL DEFAULT 'HELD',
  "paidTotal" DECIMAL(12,2) NOT NULL DEFAULT 0, "forfeitedTotal" DECIMAL(12,2) NOT NULL DEFAULT 0, "refundedTotal" DECIMAL(12,2) NOT NULL DEFAULT 0,
  "balanceDueAt" TIMESTAMPTZ(6), "graceEndsAt" TIMESTAMPTZ(6), "holdExpiresAt" TIMESTAMPTZ(6),
  "planSnapshot" JSONB NOT NULL, "attendees" JSONB, "extras" JSONB, "pickupPoint" TEXT,
  "autoPay" BOOLEAN NOT NULL DEFAULT false, "source" TEXT NOT NULL DEFAULT 'APP',
  "checkedInAt" TIMESTAMPTZ(6), "resaleEligible" BOOLEAN NOT NULL DEFAULT false, "withdrawnAt" TIMESTAMPTZ(6), "endReason" TEXT,
  "createdAt" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "updatedAt" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "TravelBooking_pkey" PRIMARY KEY ("id"),
  CONSTRAINT "TravelBooking_eventId_fkey" FOREIGN KEY ("eventId") REFERENCES "TravelEvent"("id") ON DELETE RESTRICT ON UPDATE CASCADE,
  CONSTRAINT "TravelBooking_userId_fkey" FOREIGN KEY ("userId") REFERENCES "User"("id") ON DELETE RESTRICT ON UPDATE CASCADE,
  CONSTRAINT "TravelBooking_paid_nonneg" CHECK ("paidTotal" >= 0 AND "forfeitedTotal" >= 0 AND "refundedTotal" >= 0),
  CONSTRAINT "TravelBooking_paid_cap" CHECK ("paidTotal" <= "total")
);
CREATE UNIQUE INDEX IF NOT EXISTS "TravelBooking_ref_key" ON "TravelBooking"("ref");
CREATE INDEX IF NOT EXISTS "TravelBooking_eventId_status_idx" ON "TravelBooking"("eventId", "status");
CREATE INDEX IF NOT EXISTS "TravelBooking_userId_status_idx" ON "TravelBooking"("userId", "status");
CREATE INDEX IF NOT EXISTS "TravelBooking_status_balanceDueAt_idx" ON "TravelBooking"("status", "balanceDueAt");
-- one live booking per person per event (a hold, a deposit-paid or a fully paid seat)
CREATE UNIQUE INDEX IF NOT EXISTS "TravelBooking_one_live_per_user_event" ON "TravelBooking"("eventId", "userId") WHERE "status" IN ('HELD', 'RESERVED', 'PAID');

CREATE TABLE IF NOT EXISTS "TravelPayment" (
  "id" TEXT NOT NULL DEFAULT (gen_random_uuid())::text,
  "bookingId" TEXT NOT NULL, "userId" TEXT NOT NULL,
  "amount" DECIMAL(12,2) NOT NULL, "kind" TEXT NOT NULL, "method" TEXT NOT NULL DEFAULT 'WALLET',
  "reference" TEXT NOT NULL, "status" TEXT NOT NULL DEFAULT 'SUCCESS',
  "createdAt" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "TravelPayment_pkey" PRIMARY KEY ("id"),
  CONSTRAINT "TravelPayment_bookingId_fkey" FOREIGN KEY ("bookingId") REFERENCES "TravelBooking"("id") ON DELETE RESTRICT ON UPDATE CASCADE
);
CREATE UNIQUE INDEX IF NOT EXISTS "TravelPayment_reference_key" ON "TravelPayment"("reference");
CREATE INDEX IF NOT EXISTS "TravelPayment_bookingId_idx" ON "TravelPayment"("bookingId");

CREATE TABLE IF NOT EXISTS "TravelRefund" (
  "id" TEXT NOT NULL DEFAULT (gen_random_uuid())::text,
  "bookingId" TEXT NOT NULL, "amount" DECIMAL(12,2) NOT NULL, "forfeited" DECIMAL(12,2) NOT NULL DEFAULT 0,
  "reason" TEXT NOT NULL, "approvedById" TEXT,
  "createdAt" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "TravelRefund_pkey" PRIMARY KEY ("id"),
  CONSTRAINT "TravelRefund_bookingId_fkey" FOREIGN KEY ("bookingId") REFERENCES "TravelBooking"("id") ON DELETE RESTRICT ON UPDATE CASCADE
);
CREATE INDEX IF NOT EXISTS "TravelRefund_bookingId_idx" ON "TravelRefund"("bookingId");

CREATE TABLE IF NOT EXISTS "TravelBookingEvent" (
  "id" TEXT NOT NULL DEFAULT (gen_random_uuid())::text,
  "bookingId" TEXT NOT NULL, "type" TEXT NOT NULL, "data" JSONB, "actorId" TEXT,
  "at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "TravelBookingEvent_pkey" PRIMARY KEY ("id"),
  CONSTRAINT "TravelBookingEvent_bookingId_fkey" FOREIGN KEY ("bookingId") REFERENCES "TravelBooking"("id") ON DELETE RESTRICT ON UPDATE CASCADE
);
CREATE INDEX IF NOT EXISTS "TravelBookingEvent_bookingId_at_idx" ON "TravelBookingEvent"("bookingId", "at");

CREATE TABLE IF NOT EXISTS "TravelTransfer" (
  "id" TEXT NOT NULL DEFAULT (gen_random_uuid())::text,
  "bookingId" TEXT NOT NULL, "fromUserId" TEXT NOT NULL, "toUserId" TEXT NOT NULL,
  "at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "TravelTransfer_pkey" PRIMARY KEY ("id"),
  CONSTRAINT "TravelTransfer_bookingId_fkey" FOREIGN KEY ("bookingId") REFERENCES "TravelBooking"("id") ON DELETE RESTRICT ON UPDATE CASCADE
);
CREATE INDEX IF NOT EXISTS "TravelTransfer_bookingId_idx" ON "TravelTransfer"("bookingId");

CREATE TABLE IF NOT EXISTS "TravelReminderLog" (
  "id" TEXT NOT NULL DEFAULT (gen_random_uuid())::text,
  "bookingId" TEXT NOT NULL, "key" TEXT NOT NULL,
  "at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "TravelReminderLog_pkey" PRIMARY KEY ("id")
);
CREATE UNIQUE INDEX IF NOT EXISTS "TravelReminderLog_bookingId_key_key" ON "TravelReminderLog"("bookingId", "key");
