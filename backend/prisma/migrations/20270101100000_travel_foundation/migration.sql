-- Travel, Tours & Experiences, slice T1: partners and events (bookings and payments come in T2).
--   2) cd backend && npx prisma migrate resolve --applied 20270101100000_travel_foundation
--   3) npx prisma generate
CREATE TABLE IF NOT EXISTS "TravelPartner" (
  "id" TEXT NOT NULL DEFAULT (gen_random_uuid())::text,
  "name" TEXT NOT NULL, "legalName" TEXT, "rcNumber" TEXT, "licenceType" TEXT, "licenceNumber" TEXT, "licenceDocUrl" TEXT,
  "licenceExpiresAt" DATE, "contactEmail" TEXT, "phone" TEXT,
  "status" TEXT NOT NULL DEFAULT 'ACTIVE',
  "forfeitRunservSharePercent" DECIMAL(5,2) NOT NULL DEFAULT 40,
  "marginPercent" DECIMAL(5,2) NOT NULL DEFAULT 0,
  "notes" TEXT,
  "createdAt" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "updatedAt" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "TravelPartner_pkey" PRIMARY KEY ("id")
);

CREATE TABLE IF NOT EXISTS "TravelPartnerUser" (
  "id" TEXT NOT NULL DEFAULT (gen_random_uuid())::text,
  "partnerId" TEXT NOT NULL, "userId" TEXT NOT NULL,
  "role" TEXT NOT NULL DEFAULT 'APPROVER',
  "createdAt" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "TravelPartnerUser_pkey" PRIMARY KEY ("id"),
  CONSTRAINT "TravelPartnerUser_partnerId_fkey" FOREIGN KEY ("partnerId") REFERENCES "TravelPartner"("id") ON DELETE CASCADE ON UPDATE CASCADE,
  CONSTRAINT "TravelPartnerUser_userId_fkey" FOREIGN KEY ("userId") REFERENCES "User"("id") ON DELETE CASCADE ON UPDATE CASCADE
);
CREATE UNIQUE INDEX IF NOT EXISTS "TravelPartnerUser_userId_key" ON "TravelPartnerUser"("userId");
CREATE INDEX IF NOT EXISTS "TravelPartnerUser_partnerId_idx" ON "TravelPartnerUser"("partnerId");

CREATE TABLE IF NOT EXISTS "TravelEvent" (
  "id" TEXT NOT NULL DEFAULT (gen_random_uuid())::text,
  "slug" TEXT NOT NULL, "title" TEXT NOT NULL, "category" TEXT NOT NULL,
  "summary" TEXT, "description" TEXT, "coverUrl" TEXT, "gallery" JSONB,
  "venueName" TEXT, "venueAddress" TEXT, "city" TEXT,
  "countryCode" TEXT NOT NULL DEFAULT 'NG',
  "startAt" TIMESTAMPTZ(6) NOT NULL, "endAt" TIMESTAMPTZ(6),
  "capacity" INTEGER NOT NULL, "minParticipants" INTEGER NOT NULL DEFAULT 0, "decisionAt" TIMESTAMPTZ(6),
  "price" DECIMAL(12,2) NOT NULL, "currency" TEXT NOT NULL DEFAULT 'NGN',
  "includes" JSONB, "excludes" JSONB, "itinerary" JSONB, "organiserLabel" TEXT,
  "isInternational" BOOLEAN NOT NULL DEFAULT false, "destinationCountry" TEXT, "travelDocsRequired" JSONB,
  "partnerId" TEXT,
  "partnerApproval" TEXT NOT NULL DEFAULT 'NOT_REQUIRED',
  "partnerApprovedById" TEXT, "partnerApprovedAt" TIMESTAMPTZ(6), "partnerNote" TEXT,
  "status" TEXT NOT NULL DEFAULT 'DRAFT',
  "publishedAt" TIMESTAMPTZ(6), "featured" BOOLEAN NOT NULL DEFAULT false,
  "seatsTaken" INTEGER NOT NULL DEFAULT 0,
  "planEnabled" BOOLEAN NOT NULL DEFAULT true,
  "depositPercent" DECIMAL(5,2) NOT NULL DEFAULT 25,
  "finalDueDaysBefore" INTEGER NOT NULL DEFAULT 7,
  "graceHours" INTEGER NOT NULL DEFAULT 24,
  "tiers" JSONB,
  "transferCutoffHours" INTEGER NOT NULL DEFAULT 48,
  "resaleFeePercent" DECIMAL(5,2) NOT NULL DEFAULT 10,
  "forfeitRunservSharePercent" DECIMAL(5,2) NOT NULL DEFAULT 40,
  "extras" JSONB, "terms" TEXT, "cancellationText" TEXT, "internalNotes" TEXT, "createdById" TEXT,
  "createdAt" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "updatedAt" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "TravelEvent_pkey" PRIMARY KEY ("id"),
  CONSTRAINT "TravelEvent_partnerId_fkey" FOREIGN KEY ("partnerId") REFERENCES "TravelPartner"("id") ON DELETE SET NULL ON UPDATE CASCADE
);
CREATE UNIQUE INDEX IF NOT EXISTS "TravelEvent_slug_key" ON "TravelEvent"("slug");
CREATE INDEX IF NOT EXISTS "TravelEvent_status_startAt_idx" ON "TravelEvent"("status", "startAt");
CREATE INDEX IF NOT EXISTS "TravelEvent_countryCode_status_idx" ON "TravelEvent"("countryCode", "status");
CREATE INDEX IF NOT EXISTS "TravelEvent_partnerId_idx" ON "TravelEvent"("partnerId");
