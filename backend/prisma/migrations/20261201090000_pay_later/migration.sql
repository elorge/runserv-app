-- Migration: ride now, pay later (bank-funded), complete: tables, safety limits, account verification, bank message log.
-- If you already ran this SQL by hand in the Supabase SQL editor, do NOT run it again: tell Prisma it is applied with
--   pnpm prisma migrate resolve --applied 20261201090000_pay_later
-- Additive only and safe to run twice. Then: pnpm prisma generate
-- 1) the payment method used on a trip
ALTER TYPE "PaymentMethod" ADD VALUE IF NOT EXISTS 'BANK_PAY_LATER';

-- 2) what a partner bank is allowed to do
ALTER TABLE "BankPartner" ADD COLUMN IF NOT EXISTS "payLaterAdapter" TEXT;
ALTER TABLE "BankPartner" ADD COLUMN IF NOT EXISTS "payLaterExposureCap" DECIMAL(14,2);
ALTER TABLE "BankPartner" ADD COLUMN IF NOT EXISTS "payLaterMaxPerTrip" DECIMAL(14,2);
ALTER TABLE "BankPartner" ADD COLUMN IF NOT EXISTS "payLaterSettlementDays" INTEGER;
ALTER TABLE "BankPartner" ADD COLUMN IF NOT EXISTS "payLaterVerification" TEXT NOT NULL DEFAULT 'OTP';
ALTER TABLE "BankPartner" ADD COLUMN IF NOT EXISTS "nubanBankCode" TEXT;
DO $$ BEGIN
  ALTER TABLE "BankPartner" ADD CONSTRAINT "BankPartner_payLaterVerification_chk" CHECK ("payLaterVerification" IN ('OTP','NONE'));
EXCEPTION WHEN duplicate_object THEN NULL; END $$;
DO $$ BEGIN
  ALTER TABLE "BankPartner" ADD CONSTRAINT "BankPartner_nubanBankCode_chk" CHECK ("nubanBankCode" IS NULL OR "nubanBankCode" ~ '^[0-9]{3}$');
EXCEPTION WHEN duplicate_object THEN NULL; END $$;

-- 3) the terms a bank publishes for its pay-later offer
ALTER TABLE "BankOffer" ADD COLUMN IF NOT EXISTS "payLaterFeePercent" DECIMAL(6,3);
ALTER TABLE "BankOffer" ADD COLUMN IF NOT EXISTS "payLaterRepayDays" INTEGER;
ALTER TABLE "BankOffer" ADD COLUMN IF NOT EXISTS "payLaterMaxLimit" DECIMAL(14,2);

-- 4) status types
DO $$ BEGIN CREATE TYPE "PayLaterLineStatus" AS ENUM ('PENDING','ELIGIBLE','INELIGIBLE','EXPIRED','REVOKED'); EXCEPTION WHEN duplicate_object THEN NULL; END $$;
DO $$ BEGIN CREATE TYPE "PayLaterReservationStatus" AS ENUM ('REQUESTED','RESERVED','CONFIRMED','RELEASED','REVIEW','SETTLED'); EXCEPTION WHEN duplicate_object THEN NULL; END $$;

-- 5) the customer's eligibility answer from one bank (the full account number is never stored: last 4 digits only)
CREATE TABLE IF NOT EXISTS "BankCreditLine" (
  "id" TEXT NOT NULL,
  "userId" TEXT NOT NULL,
  "bankPartnerId" TEXT NOT NULL,
  "offerId" TEXT,
  "status" "PayLaterLineStatus" NOT NULL DEFAULT 'INELIGIBLE',
  "creditLimit" DECIMAL(14,2),
  "available" DECIMAL(14,2),
  "currency" TEXT NOT NULL DEFAULT 'NGN',
  "feePercent" DECIMAL(6,3),
  "repayDays" INTEGER,
  "externalRef" TEXT,
  "pendingRef" TEXT,
  "accountLast4" TEXT,
  "verificationRef" TEXT,
  "verifyAttempts" INTEGER NOT NULL DEFAULT 0,
  "startCount" INTEGER NOT NULL DEFAULT 0,
  "startWindowAt" TIMESTAMPTZ(6),
  "reason" TEXT,
  "consentAt" TIMESTAMPTZ(6),
  "checkedAt" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "expiresAt" TIMESTAMPTZ(6),
  "createdAt" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "updatedAt" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "BankCreditLine_pkey" PRIMARY KEY ("id"),
  CONSTRAINT "BankCreditLine_user_fkey" FOREIGN KEY ("userId") REFERENCES "User"("id") ON DELETE RESTRICT,
  CONSTRAINT "BankCreditLine_bank_fkey" FOREIGN KEY ("bankPartnerId") REFERENCES "BankPartner"("id") ON DELETE RESTRICT,
  CONSTRAINT "BankCreditLine_amounts_chk" CHECK (("creditLimit" IS NULL OR "creditLimit" >= 0) AND ("available" IS NULL OR "available" >= 0)),
  CONSTRAINT "BankCreditLine_last4_chk" CHECK ("accountLast4" IS NULL OR "accountLast4" ~ '^[0-9]{4}$')
);
CREATE UNIQUE INDEX IF NOT EXISTS "BankCreditLine_userId_bankPartnerId_key" ON "BankCreditLine"("userId","bankPartnerId");
CREATE UNIQUE INDEX IF NOT EXISTS "BankCreditLine_pendingRef_key" ON "BankCreditLine"("pendingRef");
CREATE INDEX IF NOT EXISTS "BankCreditLine_bankPartnerId_status_idx" ON "BankCreditLine"("bankPartnerId","status");

-- 6) one fare held at the bank (held -> confirmed -> settled, or released)
CREATE TABLE IF NOT EXISTS "BankPayLaterReservation" (
  "id" TEXT NOT NULL,
  "userId" TEXT NOT NULL,
  "bankPartnerId" TEXT NOT NULL,
  "creditLineId" TEXT NOT NULL,
  "offerId" TEXT,
  "rideId" TEXT,
  "deliveryId" TEXT,
  "idempotencyKey" TEXT NOT NULL,
  "reservedAmount" DECIMAL(14,2) NOT NULL,
  "finalAmount" DECIMAL(14,2),
  "currency" TEXT NOT NULL DEFAULT 'NGN',
  "status" "PayLaterReservationStatus" NOT NULL DEFAULT 'RESERVED',
  "bankRef" TEXT,
  "attempts" INTEGER NOT NULL DEFAULT 0,
  "failureReason" TEXT,
  "settlementRef" TEXT,
  "confirmedAt" TIMESTAMPTZ(6),
  "releasedAt" TIMESTAMPTZ(6),
  "settledAt" TIMESTAMPTZ(6),
  "createdAt" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "updatedAt" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "BankPayLaterReservation_pkey" PRIMARY KEY ("id"),
  CONSTRAINT "BankPayLaterReservation_user_fkey" FOREIGN KEY ("userId") REFERENCES "User"("id") ON DELETE RESTRICT,
  CONSTRAINT "BankPayLaterReservation_bank_fkey" FOREIGN KEY ("bankPartnerId") REFERENCES "BankPartner"("id") ON DELETE RESTRICT,
  CONSTRAINT "BankPayLaterReservation_line_fkey" FOREIGN KEY ("creditLineId") REFERENCES "BankCreditLine"("id") ON DELETE RESTRICT,
  CONSTRAINT "BankPayLaterReservation_amounts_chk" CHECK ("reservedAmount" > 0 AND ("finalAmount" IS NULL OR "finalAmount" >= 0))
);
CREATE UNIQUE INDEX IF NOT EXISTS "BankPayLaterReservation_rideId_key" ON "BankPayLaterReservation"("rideId");
CREATE UNIQUE INDEX IF NOT EXISTS "BankPayLaterReservation_deliveryId_key" ON "BankPayLaterReservation"("deliveryId");
CREATE UNIQUE INDEX IF NOT EXISTS "BankPayLaterReservation_idempotencyKey_key" ON "BankPayLaterReservation"("idempotencyKey");
CREATE INDEX IF NOT EXISTS "BankPayLaterReservation_bankPartnerId_status_idx" ON "BankPayLaterReservation"("bankPartnerId","status");
CREATE INDEX IF NOT EXISTS "BankPayLaterReservation_userId_status_idx" ON "BankPayLaterReservation"("userId","status");

-- 7) every message received from a bank, so a replay can never apply twice
CREATE TABLE IF NOT EXISTS "BankPayLaterEvent" (
  "id" TEXT NOT NULL,
  "bankPartnerId" TEXT NOT NULL,
  "eventId" TEXT NOT NULL,
  "type" TEXT NOT NULL,
  "receivedAt" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "BankPayLaterEvent_pkey" PRIMARY KEY ("id"),
  CONSTRAINT "BankPayLaterEvent_bank_fkey" FOREIGN KEY ("bankPartnerId") REFERENCES "BankPartner"("id") ON DELETE RESTRICT
);
CREATE UNIQUE INDEX IF NOT EXISTS "BankPayLaterEvent_bankPartnerId_eventId_key" ON "BankPayLaterEvent"("bankPartnerId","eventId");

-- 8) same posture as every other table: nothing readable through the Supabase public Data API
ALTER TABLE "BankCreditLine" ENABLE ROW LEVEL SECURITY;
ALTER TABLE "BankPayLaterReservation" ENABLE ROW LEVEL SECURITY;
ALTER TABLE "BankPayLaterEvent" ENABLE ROW LEVEL SECURITY;
