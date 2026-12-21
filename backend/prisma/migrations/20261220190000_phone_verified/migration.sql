-- Migration: remember when a phone number was verified with an SMS code (NULL = not verified).
-- You apply SQL by hand, so:
--   1) Supabase -> SQL editor -> paste this file -> Run   (safe to run twice)
--   2) cd backend && npx prisma migrate resolve --applied 20261220190000_phone_verified
--   3) npx prisma generate
ALTER TABLE "User" ADD COLUMN IF NOT EXISTS "phoneVerifiedAt" TIMESTAMPTZ(6);
