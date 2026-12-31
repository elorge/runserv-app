CREATE TABLE "TripPlan" (
  "id" TEXT NOT NULL DEFAULT (gen_random_uuid())::text,
  "userId" TEXT NOT NULL,
  "countryCode" TEXT NOT NULL,
  "destination" TEXT NOT NULL,
  "year" INTEGER NOT NULL,
  "quarter" INTEGER NOT NULL DEFAULT 0,
  "travellers" INTEGER NOT NULL,
  "groupType" TEXT NOT NULL,
  "budget" DECIMAL(14,2) NOT NULL,
  "currency" TEXT NOT NULL,
  "notes" TEXT,
  "status" TEXT NOT NULL DEFAULT 'ACTIVE',
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "TripPlan_pkey" PRIMARY KEY ("id")
);
CREATE INDEX "TripPlan_userId_status_idx" ON "TripPlan"("userId", "status");
CREATE INDEX "TripPlan_countryCode_year_status_idx" ON "TripPlan"("countryCode", "year", "status");
