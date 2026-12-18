-- Migration: in-app trip chat (driver <-> passenger, partner <-> sender).
-- You apply SQL by hand, so:
--   1) Supabase -> SQL editor -> paste this whole file -> Run   (additive, safe to run twice)
--   2) cd backend && npx prisma migrate resolve --applied 20261216090000_trip_chat
--   3) npx prisma generate
-- Chat stays OFF until you switch it Live in the admin panel (Trip chat page).

CREATE TABLE IF NOT EXISTS "TripMessage" (
  "id"        TEXT PRIMARY KEY DEFAULT (gen_random_uuid())::text,
  "kind"      TEXT NOT NULL,
  "tripId"    TEXT NOT NULL,
  "senderId"  TEXT NOT NULL,
  "body"      TEXT NOT NULL,
  "quickKey"  TEXT,
  "clientId"  TEXT,
  "flagged"   BOOLEAN NOT NULL DEFAULT false,
  "readAt"    TIMESTAMP(3),
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP
);
CREATE UNIQUE INDEX IF NOT EXISTS "TripMessage_senderId_clientId_key" ON "TripMessage"("senderId","clientId");
CREATE INDEX IF NOT EXISTS "TripMessage_kind_tripId_createdAt_idx" ON "TripMessage"("kind","tripId","createdAt");

CREATE TABLE IF NOT EXISTS "TripMessageReport" (
  "id"         TEXT PRIMARY KEY DEFAULT (gen_random_uuid())::text,
  "messageId"  TEXT NOT NULL REFERENCES "TripMessage"("id") ON DELETE CASCADE,
  "reporterId" TEXT NOT NULL,
  "reason"     TEXT,
  "createdAt"  TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP
);
CREATE UNIQUE INDEX IF NOT EXISTS "TripMessageReport_messageId_reporterId_key" ON "TripMessageReport"("messageId","reporterId");
