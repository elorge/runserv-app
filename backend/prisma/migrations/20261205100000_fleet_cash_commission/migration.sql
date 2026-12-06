-- Migration: fleet cash commission netting.
-- You apply SQL by hand, so:
--   1) Supabase -> SQL editor -> paste this whole file -> Run   (additive, safe to run twice)
--   2) cd backend && npx prisma migrate resolve --applied 20261205100000_fleet_cash_commission
--   3) npx prisma generate
-- Existing rows keep their meaning: every earlier trip is "not cash" (false) and every earlier statement has 0 cash collected, so no
-- existing statement total changes. Only trips completed after this deploy can be marked cash.

ALTER TABLE "FleetTrip"       ADD COLUMN IF NOT EXISTS "collectedInCash"     BOOLEAN       NOT NULL DEFAULT false;
ALTER TABLE "FleetSettlement" ADD COLUMN IF NOT EXISTS "cashCollectedAmount" DECIMAL(14,2) NOT NULL DEFAULT 0;
