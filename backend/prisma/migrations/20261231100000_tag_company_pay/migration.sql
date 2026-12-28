-- Tag Along: a seat paid by the rider's company (from the company wallet). Refunds go back to the company wallet.
ALTER TABLE "TagBooking" ADD COLUMN IF NOT EXISTS "companyId" TEXT;
ALTER TABLE "TagBooking" ADD COLUMN IF NOT EXISTS "corporateTripId" TEXT;
CREATE INDEX IF NOT EXISTS "TagBooking_companyId_idx" ON "TagBooking"("companyId");
