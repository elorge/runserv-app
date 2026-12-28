-- Travel and Tours, slice T5: transport (pickup points, shuttles, event-day updates).
--   2) cd backend && npx prisma migrate resolve --applied 20270106100000_travel_transport
--   3) npx prisma generate
ALTER TABLE "TravelEvent" ADD COLUMN IF NOT EXISTS "pickupPoints" JSONB;
ALTER TABLE "TravelBooking" ADD COLUMN IF NOT EXISTS "pickupId" TEXT;
ALTER TABLE "TravelBooking" ADD COLUMN IF NOT EXISTS "boardedAt" TIMESTAMPTZ(6);
CREATE TABLE IF NOT EXISTS "TravelShuttle" (
  "id" TEXT NOT NULL DEFAULT (gen_random_uuid())::text, "eventId" TEXT NOT NULL, "pickupId" TEXT, "label" TEXT NOT NULL, "fleetName" TEXT,
  "driverName" TEXT, "driverPhone" TEXT, "plate" TEXT, "seats" INTEGER, "createdAt" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "TravelShuttle_pkey" PRIMARY KEY ("id")
);
CREATE INDEX IF NOT EXISTS "TravelShuttle_eventId_idx" ON "TravelShuttle"("eventId");
CREATE TABLE IF NOT EXISTS "TravelUpdate" (
  "id" TEXT NOT NULL DEFAULT (gen_random_uuid())::text, "eventId" TEXT NOT NULL, "kind" TEXT NOT NULL DEFAULT 'INFO', "message" TEXT NOT NULL,
  "createdById" TEXT, "notified" INTEGER NOT NULL DEFAULT 0, "createdAt" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "TravelUpdate_pkey" PRIMARY KEY ("id")
);
CREATE INDEX IF NOT EXISTS "TravelUpdate_eventId_createdAt_idx" ON "TravelUpdate"("eventId", "createdAt");
