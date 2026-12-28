-- Travel and Tours, slice T4: company-sponsored seats, codes, team outing quotes.
--   2) cd backend && npx prisma migrate resolve --applied 20270104100000_travel_company
--   3) npx prisma generate
ALTER TABLE "TravelBooking" ADD COLUMN IF NOT EXISTS "companyId" TEXT;
ALTER TABLE "TravelBooking" ADD COLUMN IF NOT EXISTS "sponsorCodeId" TEXT;
CREATE INDEX IF NOT EXISTS "TravelBooking_companyId_idx" ON "TravelBooking"("companyId");

CREATE TABLE IF NOT EXISTS "TravelSponsorship" (
  "id" TEXT NOT NULL DEFAULT (gen_random_uuid())::text, "ref" TEXT NOT NULL, "companyId" TEXT NOT NULL, "eventId" TEXT NOT NULL,
  "qty" INTEGER NOT NULL, "unitPrice" DECIMAL(12,2) NOT NULL, "total" DECIMAL(12,2) NOT NULL, "currency" TEXT NOT NULL DEFAULT 'NGN',
  "purchaseKey" TEXT NOT NULL, "createdById" TEXT, "createdAt" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "TravelSponsorship_pkey" PRIMARY KEY ("id")
);
CREATE UNIQUE INDEX IF NOT EXISTS "TravelSponsorship_ref_key" ON "TravelSponsorship"("ref");
CREATE UNIQUE INDEX IF NOT EXISTS "TravelSponsorship_companyId_purchaseKey_key" ON "TravelSponsorship"("companyId", "purchaseKey");
CREATE INDEX IF NOT EXISTS "TravelSponsorship_companyId_createdAt_idx" ON "TravelSponsorship"("companyId", "createdAt");
CREATE INDEX IF NOT EXISTS "TravelSponsorship_eventId_idx" ON "TravelSponsorship"("eventId");

CREATE TABLE IF NOT EXISTS "TravelSponsorCode" (
  "id" TEXT NOT NULL DEFAULT (gen_random_uuid())::text, "sponsorshipId" TEXT NOT NULL, "companyId" TEXT NOT NULL, "eventId" TEXT NOT NULL,
  "code" TEXT NOT NULL, "unitPrice" DECIMAL(12,2) NOT NULL, "status" TEXT NOT NULL DEFAULT 'AVAILABLE', "label" TEXT, "claimedById" TEXT,
  "bookingId" TEXT, "claimedAt" TIMESTAMPTZ(6), "voidedAt" TIMESTAMPTZ(6), "createdAt" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "TravelSponsorCode_pkey" PRIMARY KEY ("id")
);
CREATE UNIQUE INDEX IF NOT EXISTS "TravelSponsorCode_code_key" ON "TravelSponsorCode"("code");
CREATE INDEX IF NOT EXISTS "TravelSponsorCode_sponsorshipId_idx" ON "TravelSponsorCode"("sponsorshipId");
CREATE INDEX IF NOT EXISTS "TravelSponsorCode_eventId_status_idx" ON "TravelSponsorCode"("eventId", "status");
DO $$ BEGIN
  ALTER TABLE "TravelSponsorCode" ADD CONSTRAINT "TravelSponsorCode_status_check" CHECK ("status" IN ('AVAILABLE','CLAIMED','VOID'));
EXCEPTION WHEN duplicate_object THEN NULL; END $$;

CREATE TABLE IF NOT EXISTS "TravelQuoteRequest" (
  "id" TEXT NOT NULL DEFAULT (gen_random_uuid())::text, "companyId" TEXT NOT NULL, "requestedById" TEXT NOT NULL, "eventId" TEXT,
  "title" TEXT NOT NULL, "people" INTEGER NOT NULL, "preferredDate" TIMESTAMPTZ(6), "notes" TEXT, "status" TEXT NOT NULL DEFAULT 'OPEN',
  "response" TEXT, "quoteAmount" DECIMAL(14,2), "respondedById" TEXT, "respondedAt" TIMESTAMPTZ(6), "createdAt" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "TravelQuoteRequest_pkey" PRIMARY KEY ("id")
);
CREATE INDEX IF NOT EXISTS "TravelQuoteRequest_companyId_createdAt_idx" ON "TravelQuoteRequest"("companyId", "createdAt");
CREATE INDEX IF NOT EXISTS "TravelQuoteRequest_status_idx" ON "TravelQuoteRequest"("status");
