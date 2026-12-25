-- Tag Along slice 4: the day of the trip (live location, per-rider arrival alerts, arrival marker).
ALTER TABLE "TagTrip"
  ADD COLUMN IF NOT EXISTS "lastLat" DOUBLE PRECISION,
  ADD COLUMN IF NOT EXISTS "lastLng" DOUBLE PRECISION,
  ADD COLUMN IF NOT EXISTS "lastAccuracyM" DOUBLE PRECISION,
  ADD COLUMN IF NOT EXISTS "lastLocationAt" TIMESTAMPTZ(6);

ALTER TABLE "TagBooking"
  ADD COLUMN IF NOT EXISTS "alert1SentAt" TIMESTAMPTZ(6),
  ADD COLUMN IF NOT EXISTS "alert2SentAt" TIMESTAMPTZ(6),
  ADD COLUMN IF NOT EXISTS "arrivedAt" TIMESTAMPTZ(6),
  ADD COLUMN IF NOT EXISTS "lastEtaMin" INTEGER;

CREATE TABLE IF NOT EXISTS "TagTripLocation" (
  "id" TEXT NOT NULL DEFAULT (gen_random_uuid())::text,
  "tripId" TEXT NOT NULL,
  "lat" DOUBLE PRECISION NOT NULL,
  "lng" DOUBLE PRECISION NOT NULL,
  "accuracyM" DOUBLE PRECISION,
  "at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "TagTripLocation_pkey" PRIMARY KEY ("id"),
  CONSTRAINT "TagTripLocation_tripId_fkey" FOREIGN KEY ("tripId") REFERENCES "TagTrip"("id") ON DELETE CASCADE ON UPDATE CASCADE
);
CREATE INDEX IF NOT EXISTS "TagTripLocation_tripId_at_idx" ON "TagTripLocation"("tripId", "at");
CREATE INDEX IF NOT EXISTS "TagTripLocation_at_idx" ON "TagTripLocation"("at");

-- Payout release scans completed trips whose payout is due.
CREATE INDEX IF NOT EXISTS "TagTrip_payoutDueAt_idx" ON "TagTrip"("payoutDueAt") WHERE "payoutDoneAt" IS NULL;
