ALTER TABLE "MailItem" ADD COLUMN "emailStatus" TEXT, ADD COLUMN "emailedAt" TIMESTAMP(3);
CREATE INDEX "MailItem_emailStatus_idx" ON "MailItem"("emailStatus");
CREATE TABLE "MailConsent" ("userId" TEXT NOT NULL, "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP, CONSTRAINT "MailConsent_pkey" PRIMARY KEY ("userId"));
