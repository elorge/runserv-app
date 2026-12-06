-- Migration: driver "fleet code" (a driver shares a short single-use code; the fleet owner enters it to link them).
-- You apply SQL by hand, so:
--   1) Supabase -> SQL editor -> paste this whole file -> Run   (additive, safe to run twice)
--   2) cd backend && npx prisma migrate resolve --applied 20261205110000_fleet_link_code
--   3) npx prisma generate
-- A new table only. Nothing existing is read or changed.

CREATE TABLE IF NOT EXISTS "FleetLinkCode" (
  "id"            TEXT          NOT NULL DEFAULT (gen_random_uuid())::text,
  "userId"        TEXT          NOT NULL,
  "codeHash"      TEXT          NOT NULL,
  "expiresAt"     TIMESTAMPTZ(6) NOT NULL,
  "usedAt"        TIMESTAMPTZ(6),
  "usedByFleetId" TEXT,
  "createdAt"     TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "FleetLinkCode_pkey" PRIMARY KEY ("id"),
  CONSTRAINT "FleetLinkCode_userId_fkey" FOREIGN KEY ("userId") REFERENCES "User"("id") ON DELETE CASCADE ON UPDATE CASCADE
);
CREATE UNIQUE INDEX IF NOT EXISTS "FleetLinkCode_codeHash_key" ON "FleetLinkCode"("codeHash");
CREATE INDEX IF NOT EXISTS "FleetLinkCode_userId_usedAt_idx" ON "FleetLinkCode"("userId", "usedAt");
