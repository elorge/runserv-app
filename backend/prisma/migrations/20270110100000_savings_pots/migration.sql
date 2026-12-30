CREATE TABLE "SavingsPot" (
  "id" TEXT NOT NULL DEFAULT (gen_random_uuid())::text,
  "userId" TEXT NOT NULL,
  "name" TEXT NOT NULL,
  "target" DECIMAL(14,2) NOT NULL,
  "saved" DECIMAL(14,2) NOT NULL DEFAULT 0 CHECK ("saved" >= 0),
  "currency" TEXT NOT NULL,
  "status" TEXT NOT NULL DEFAULT 'ACTIVE',
  "unlockAt" TIMESTAMP(3) NOT NULL,
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "SavingsPot_pkey" PRIMARY KEY ("id")
);
CREATE INDEX "SavingsPot_userId_status_idx" ON "SavingsPot"("userId", "status");
