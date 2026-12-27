-- Tag Along: a seat paid by the rider's company (from the company wallet). Refunds go back to the company wallet.
--   2) cd backend && npx prisma migrate resolve --applied 20261231100000_tag_company_pay
--   3) npx prisma generate
ALTER TABLE "TagBooking" ADD COLUMN IF NOT EXISTS "companyId" TEXT;
ALTER TABLE "TagBooking" ADD COLUMN IF NOT EXISTS "corporateTripId" TEXT;
CREATE INDEX IF NOT EXISTS "TagBooking_companyId_idx" ON "TagBooking"("companyId");
