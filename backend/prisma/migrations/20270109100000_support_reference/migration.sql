-- Support tickets can point at the booking or trip they are about (Travel booking, Tag along booking).
ALTER TABLE "SupportTicket" ADD COLUMN IF NOT EXISTS "refType" TEXT;
ALTER TABLE "SupportTicket" ADD COLUMN IF NOT EXISTS "refId" TEXT;
ALTER TABLE "SupportTicket" ADD COLUMN IF NOT EXISTS "refLabel" TEXT;
