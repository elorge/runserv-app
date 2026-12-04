-- Migration: Home-screen ads (Admin -> Ads). Three tables + one status type.
-- You apply SQL by hand, so:
--   1) Supabase -> SQL editor -> paste this whole file -> Run   (additive, safe to run twice)
--   2) cd backend && npx prisma migrate resolve --applied 20261204090000_home_ads
--   3) npx prisma generate
-- Nothing here touches an existing table: a customer's ride, wallet or profile data is never read or changed.

-- 1) ad status (a new ad is always DRAFT until staff activate it)
DO $$ BEGIN CREATE TYPE "AdStatus" AS ENUM ('DRAFT','ACTIVE','PAUSED'); EXCEPTION WHEN duplicate_object THEN NULL; END $$;

-- 2) the ads themselves
CREATE TABLE IF NOT EXISTS "Advert" (
  "id" TEXT NOT NULL,
  "title" TEXT NOT NULL,
  "subtitle" TEXT,
  "advertiserName" TEXT NOT NULL,
  "imageUrl" TEXT NOT NULL,
  "destinationUrl" TEXT NOT NULL,
  "ctaLabel" TEXT,
  "status" "AdStatus" NOT NULL DEFAULT 'DRAFT',
  "countryCode" TEXT,
  "startsAt" TIMESTAMPTZ(6),
  "endsAt" TIMESTAMPTZ(6),
  "displayOrder" INTEGER NOT NULL DEFAULT 0,
  "createdById" TEXT,
  "updatedById" TEXT,
  "createdAt" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "updatedAt" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "Advert_pkey" PRIMARY KEY ("id"),
  CONSTRAINT "Advert_countryCode_chk" CHECK ("countryCode" IS NULL OR "countryCode" ~ '^[A-Z]{2}$'),
  CONSTRAINT "Advert_window_chk" CHECK ("startsAt" IS NULL OR "endsAt" IS NULL OR "endsAt" > "startsAt"),
  CONSTRAINT "Advert_order_chk" CHECK ("displayOrder" BETWEEN -1000 AND 1000),
  CONSTRAINT "Advert_links_chk" CHECK ("imageUrl" ~ '^https://' AND "destinationUrl" ~ '^https://')
);
CREATE INDEX IF NOT EXISTS "Advert_status_displayOrder_idx" ON "Advert"("status","displayOrder");
CREATE INDEX IF NOT EXISTS "Advert_status_startsAt_endsAt_idx" ON "Advert"("status","startsAt","endsAt");

-- 3) every recorded tap (the customer id stays here; it is never sent to the advertiser)
CREATE TABLE IF NOT EXISTS "AdClick" (
  "id" TEXT NOT NULL,
  "adId" TEXT NOT NULL,
  "userId" TEXT,
  "createdAt" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "AdClick_pkey" PRIMARY KEY ("id"),
  CONSTRAINT "AdClick_ad_fkey" FOREIGN KEY ("adId") REFERENCES "Advert"("id") ON DELETE CASCADE,
  CONSTRAINT "AdClick_user_fkey" FOREIGN KEY ("userId") REFERENCES "User"("id") ON DELETE SET NULL
);
CREATE INDEX IF NOT EXISTS "AdClick_adId_userId_createdAt_idx" ON "AdClick"("adId","userId","createdAt");
CREATE INDEX IF NOT EXISTS "AdClick_userId_createdAt_idx" ON "AdClick"("userId","createdAt");

-- 4) per-ad, per-day counters
CREATE TABLE IF NOT EXISTS "AdDailyStat" (
  "id" TEXT NOT NULL,
  "adId" TEXT NOT NULL,
  "day" DATE NOT NULL,
  "impressions" INTEGER NOT NULL DEFAULT 0,
  "clicks" INTEGER NOT NULL DEFAULT 0,
  "uniqueClicks" INTEGER NOT NULL DEFAULT 0,
  CONSTRAINT "AdDailyStat_pkey" PRIMARY KEY ("id"),
  CONSTRAINT "AdDailyStat_ad_fkey" FOREIGN KEY ("adId") REFERENCES "Advert"("id") ON DELETE CASCADE,
  CONSTRAINT "AdDailyStat_nonneg_chk" CHECK ("impressions" >= 0 AND "clicks" >= 0 AND "uniqueClicks" >= 0)
);
CREATE UNIQUE INDEX IF NOT EXISTS "AdDailyStat_adId_day_key" ON "AdDailyStat"("adId","day");
CREATE INDEX IF NOT EXISTS "AdDailyStat_day_idx" ON "AdDailyStat"("day");

-- 5) same posture as every other table: nothing readable through the Supabase public Data API
ALTER TABLE "Advert" ENABLE ROW LEVEL SECURITY;
ALTER TABLE "AdClick" ENABLE ROW LEVEL SECURITY;
ALTER TABLE "AdDailyStat" ENABLE ROW LEVEL SECURITY;
