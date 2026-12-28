-- Travel and Tours: settlement of finished events.
--   2) cd backend && npx prisma migrate resolve --applied 20270105100000_travel_settlement
--   3) npx prisma generate
ALTER TABLE "TravelEvent" ADD COLUMN IF NOT EXISTS "settledAt" TIMESTAMPTZ(6);
CREATE TABLE IF NOT EXISTS "TravelSettlement" (
  "id" TEXT NOT NULL DEFAULT (gen_random_uuid())::text, "eventId" TEXT NOT NULL, "partnerId" TEXT, "currency" TEXT NOT NULL DEFAULT 'NGN',
  "ticketIncome" DECIMAL(14,2) NOT NULL, "forfeitIncome" DECIMAL(14,2) NOT NULL, "poolTotal" DECIMAL(14,2) NOT NULL, "bookingsAmount" DECIMAL(14,2) NOT NULL,
  "marginAmount" DECIMAL(14,2) NOT NULL, "forfeitShare" DECIMAL(14,2) NOT NULL, "revenueAmount" DECIMAL(14,2) NOT NULL, "partnerAmount" DECIMAL(14,2) NOT NULL,
  "status" TEXT NOT NULL DEFAULT 'PENDING', "transferRef" TEXT, "note" TEXT, "settledById" TEXT, "settledAt" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "paidById" TEXT, "paidAt" TIMESTAMPTZ(6),
  CONSTRAINT "TravelSettlement_pkey" PRIMARY KEY ("id"),
  CONSTRAINT "TravelSettlement_split_check" CHECK ("revenueAmount" >= 0 AND "partnerAmount" >= 0 AND "revenueAmount" + "partnerAmount" = "poolTotal")
);
CREATE UNIQUE INDEX IF NOT EXISTS "TravelSettlement_eventId_key" ON "TravelSettlement"("eventId");
CREATE INDEX IF NOT EXISTS "TravelSettlement_partnerId_status_idx" ON "TravelSettlement"("partnerId", "status");
