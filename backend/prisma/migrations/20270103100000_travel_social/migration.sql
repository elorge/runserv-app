-- Travel and Tours, slice T3: group invites, friend credit, alerts, waitlist, ideas and votes, photos, ratings.
--   2) cd backend && npx prisma migrate resolve --applied 20270103100000_travel_social
--   3) npx prisma generate
DO $$ BEGIN
  IF NOT EXISTS (SELECT 1 FROM information_schema.columns WHERE table_name = 'TravelEvent' AND column_name = 'interestNotifiedAt') THEN
    ALTER TABLE "TravelEvent" ADD COLUMN "interestNotifiedAt" TIMESTAMPTZ(6);
    UPDATE "TravelEvent" SET "interestNotifiedAt" = now() WHERE "status" <> 'DRAFT';   -- events already live are not announced again
  END IF;
END $$;
ALTER TABLE "TravelEvent" ADD COLUMN IF NOT EXISTS "ratingAvg" DECIMAL(3,2) NOT NULL DEFAULT 0;
ALTER TABLE "TravelEvent" ADD COLUMN IF NOT EXISTS "ratingCount" INTEGER NOT NULL DEFAULT 0;
ALTER TABLE "TravelBooking" ADD COLUMN IF NOT EXISTS "inviteId" TEXT;
ALTER TABLE "TravelBooking" ADD COLUMN IF NOT EXISTS "rating" INTEGER;
ALTER TABLE "TravelBooking" ADD COLUMN IF NOT EXISTS "ratingComment" TEXT;
ALTER TABLE "TravelBooking" ADD COLUMN IF NOT EXISTS "ratedAt" TIMESTAMPTZ(6);
DO $$ BEGIN
  ALTER TABLE "TravelBooking" ADD CONSTRAINT "TravelBooking_rating_range" CHECK ("rating" IS NULL OR ("rating" >= 1 AND "rating" <= 5));
EXCEPTION WHEN duplicate_object THEN NULL; END $$;
CREATE INDEX IF NOT EXISTS "TravelBooking_inviteId_idx" ON "TravelBooking"("inviteId");

CREATE TABLE IF NOT EXISTS "TravelInvite" (
  "id" TEXT NOT NULL DEFAULT (gen_random_uuid())::text, "code" TEXT NOT NULL, "eventId" TEXT NOT NULL, "organiserId" TEXT NOT NULL,
  "maxMembers" INTEGER NOT NULL DEFAULT 10, "createdAt" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "TravelInvite_pkey" PRIMARY KEY ("id")
);
CREATE UNIQUE INDEX IF NOT EXISTS "TravelInvite_code_key" ON "TravelInvite"("code");
CREATE INDEX IF NOT EXISTS "TravelInvite_eventId_organiserId_idx" ON "TravelInvite"("eventId", "organiserId");

CREATE TABLE IF NOT EXISTS "TravelCredit" (
  "id" TEXT NOT NULL DEFAULT (gen_random_uuid())::text, "bookingId" TEXT NOT NULL, "organiserId" TEXT NOT NULL, "friendId" TEXT NOT NULL,
  "organiserAmount" DECIMAL(12,2) NOT NULL, "friendAmount" DECIMAL(12,2) NOT NULL, "createdAt" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "TravelCredit_pkey" PRIMARY KEY ("id")
);
CREATE UNIQUE INDEX IF NOT EXISTS "TravelCredit_bookingId_key" ON "TravelCredit"("bookingId");
CREATE INDEX IF NOT EXISTS "TravelCredit_organiserId_createdAt_idx" ON "TravelCredit"("organiserId", "createdAt");

CREATE TABLE IF NOT EXISTS "TravelInterest" (
  "id" TEXT NOT NULL DEFAULT (gen_random_uuid())::text, "key" TEXT NOT NULL, "userId" TEXT NOT NULL, "countryCode" TEXT NOT NULL DEFAULT 'NG',
  "category" TEXT, "city" TEXT, "createdAt" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "TravelInterest_pkey" PRIMARY KEY ("id")
);
CREATE UNIQUE INDEX IF NOT EXISTS "TravelInterest_key_key" ON "TravelInterest"("key");
CREATE INDEX IF NOT EXISTS "TravelInterest_countryCode_category_idx" ON "TravelInterest"("countryCode", "category");
CREATE INDEX IF NOT EXISTS "TravelInterest_userId_idx" ON "TravelInterest"("userId");

CREATE TABLE IF NOT EXISTS "TravelWaitlist" (
  "id" TEXT NOT NULL DEFAULT (gen_random_uuid())::text, "eventId" TEXT NOT NULL, "userId" TEXT NOT NULL, "qty" INTEGER NOT NULL DEFAULT 1,
  "notifiedAt" TIMESTAMPTZ(6), "createdAt" TIMESTAMP(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "TravelWaitlist_pkey" PRIMARY KEY ("id")
);
CREATE UNIQUE INDEX IF NOT EXISTS "TravelWaitlist_eventId_userId_key" ON "TravelWaitlist"("eventId", "userId");
CREATE INDEX IF NOT EXISTS "TravelWaitlist_eventId_notifiedAt_idx" ON "TravelWaitlist"("eventId", "notifiedAt");

CREATE TABLE IF NOT EXISTS "TravelIdea" (
  "id" TEXT NOT NULL DEFAULT (gen_random_uuid())::text, "title" TEXT NOT NULL, "description" TEXT, "coverUrl" TEXT,
  "countryCode" TEXT NOT NULL DEFAULT 'NG', "active" BOOLEAN NOT NULL DEFAULT true, "createdAt" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "TravelIdea_pkey" PRIMARY KEY ("id")
);
CREATE TABLE IF NOT EXISTS "TravelVote" (
  "id" TEXT NOT NULL DEFAULT (gen_random_uuid())::text, "ideaId" TEXT NOT NULL, "userId" TEXT NOT NULL, "createdAt" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "TravelVote_pkey" PRIMARY KEY ("id")
);
CREATE UNIQUE INDEX IF NOT EXISTS "TravelVote_ideaId_userId_key" ON "TravelVote"("ideaId", "userId");

CREATE TABLE IF NOT EXISTS "TravelPhoto" (
  "id" TEXT NOT NULL DEFAULT (gen_random_uuid())::text, "eventId" TEXT NOT NULL, "userId" TEXT NOT NULL, "url" TEXT NOT NULL, "caption" TEXT,
  "status" TEXT NOT NULL DEFAULT 'PENDING', "createdAt" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "TravelPhoto_pkey" PRIMARY KEY ("id"),
  CONSTRAINT "TravelPhoto_eventId_fkey" FOREIGN KEY ("eventId") REFERENCES "TravelEvent"("id") ON DELETE RESTRICT ON UPDATE CASCADE,
  CONSTRAINT "TravelPhoto_userId_fkey" FOREIGN KEY ("userId") REFERENCES "User"("id") ON DELETE RESTRICT ON UPDATE CASCADE
);
CREATE INDEX IF NOT EXISTS "TravelPhoto_eventId_status_idx" ON "TravelPhoto"("eventId", "status");
