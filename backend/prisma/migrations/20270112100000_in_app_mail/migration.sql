CREATE TABLE "MailCampaign" ("id" TEXT NOT NULL DEFAULT (gen_random_uuid())::text, "subject" TEXT NOT NULL, "body" TEXT NOT NULL, "audience" TEXT NOT NULL, "emailed" BOOLEAN NOT NULL DEFAULT false, "recipients" INTEGER NOT NULL, "sentBy" TEXT NOT NULL, "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP, CONSTRAINT "MailCampaign_pkey" PRIMARY KEY ("id"));
CREATE TABLE "MailItem" ("id" TEXT NOT NULL DEFAULT (gen_random_uuid())::text, "userId" TEXT NOT NULL, "campaignId" TEXT, "subject" TEXT NOT NULL, "body" TEXT NOT NULL, "readAt" TIMESTAMP(3), "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP, CONSTRAINT "MailItem_pkey" PRIMARY KEY ("id"));
CREATE INDEX "MailItem_userId_createdAt_idx" ON "MailItem"("userId", "createdAt");
CREATE INDEX "MailItem_campaignId_idx" ON "MailItem"("campaignId");
CREATE TABLE "MailOptOut" ("email" TEXT NOT NULL, "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP, CONSTRAINT "MailOptOut_pkey" PRIMARY KEY ("email"));
