-- Travel and Tours, slice T7: international (traveller passport details, document checklist, vacation requests).
--   2) cd backend && npx prisma migrate resolve --applied 20270107100000_travel_international
--   3) npx prisma generate
CREATE TABLE IF NOT EXISTS "TravelTraveller" (
  "id" TEXT NOT NULL DEFAULT (gen_random_uuid())::text, "bookingId" TEXT NOT NULL, "eventId" TEXT NOT NULL, "userId" TEXT NOT NULL, "seatNo" INTEGER NOT NULL,
  "payload" JSONB, "last3" TEXT, "docs" JSONB, "deleteAfter" TIMESTAMPTZ(6) NOT NULL, "deletedAt" TIMESTAMPTZ(6), "submittedAt" TIMESTAMPTZ(6),
  "createdAt" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP, CONSTRAINT "TravelTraveller_pkey" PRIMARY KEY ("id")
);
CREATE UNIQUE INDEX IF NOT EXISTS "TravelTraveller_bookingId_seatNo_key" ON "TravelTraveller"("bookingId", "seatNo");
CREATE INDEX IF NOT EXISTS "TravelTraveller_eventId_idx" ON "TravelTraveller"("eventId");
CREATE INDEX IF NOT EXISTS "TravelTraveller_deleteAfter_idx" ON "TravelTraveller"("deleteAfter");
CREATE TABLE IF NOT EXISTS "TravelDataAccess" (
  "id" TEXT NOT NULL DEFAULT (gen_random_uuid())::text, "eventId" TEXT NOT NULL, "actorType" TEXT NOT NULL, "actorId" TEXT NOT NULL, "reason" TEXT NOT NULL,
  "count" INTEGER NOT NULL DEFAULT 0, "createdAt" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP, CONSTRAINT "TravelDataAccess_pkey" PRIMARY KEY ("id")
);
CREATE INDEX IF NOT EXISTS "TravelDataAccess_eventId_createdAt_idx" ON "TravelDataAccess"("eventId", "createdAt");
CREATE TABLE IF NOT EXISTS "TravelVacationRequest" (
  "id" TEXT NOT NULL DEFAULT (gen_random_uuid())::text, "userId" TEXT NOT NULL, "destination" TEXT NOT NULL, "travellers" INTEGER NOT NULL DEFAULT 1,
  "fromDate" TIMESTAMPTZ(6), "toDate" TIMESTAMPTZ(6), "budget" DECIMAL(14,2), "notes" TEXT, "status" TEXT NOT NULL DEFAULT 'OPEN', "reply" TEXT,
  "replyAmount" DECIMAL(14,2), "repliedAt" TIMESTAMPTZ(6), "createdAt" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "TravelVacationRequest_pkey" PRIMARY KEY ("id"),
  CONSTRAINT "TravelVacationRequest_userId_fkey" FOREIGN KEY ("userId") REFERENCES "User"("id") ON DELETE RESTRICT ON UPDATE CASCADE
);
CREATE INDEX IF NOT EXISTS "TravelVacationRequest_userId_status_idx" ON "TravelVacationRequest"("userId", "status");
CREATE INDEX IF NOT EXISTS "TravelVacationRequest_status_createdAt_idx" ON "TravelVacationRequest"("status", "createdAt");
