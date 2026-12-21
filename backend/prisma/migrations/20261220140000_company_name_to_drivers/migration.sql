-- Migration: per-company switch "show our name to drivers" (default OFF: drivers only see "Company-paid").
-- You apply SQL by hand, so:
--   1) Supabase -> SQL editor -> paste this file -> Run   (safe to run twice)
--   2) cd backend && npx prisma migrate resolve --applied 20261220140000_company_name_to_drivers
--   3) npx prisma generate
ALTER TABLE "Company" ADD COLUMN IF NOT EXISTS "showNameToDrivers" BOOLEAN NOT NULL DEFAULT false;
