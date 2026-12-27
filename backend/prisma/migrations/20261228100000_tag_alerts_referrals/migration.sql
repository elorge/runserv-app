-- Tag Along: route alerts ("Notify me") and referral credit.
--   2) cd backend && npx prisma migrate resolve --applied 20261228100000_tag_alerts_referrals
--   3) npx prisma generate
CREATE TABLE IF NOT EXISTS "TagRouteAlert" (
  "id" TEXT NOT NULL DEFAULT (gen_random_uuid())::text,
  "userId" TEXT NOT NULL,
  "countryCode" TEXT NOT NULL DEFAULT 'NG',
  "originLabel" TEXT NOT NULL, "originLat" DOUBLE PRECISION NOT NULL, "originLng" DOUBLE PRECISION NOT NULL,
  "destLabel" TEXT NOT NULL, "destLat" DOUBLE PRECISION NOT NULL, "destLng" DOUBLE PRECISION NOT NULL,
  "createdAt" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "lastHitAt" TIMESTAMPTZ(6),
  CONSTRAINT "TagRouteAlert_pkey" PRIMARY KEY ("id"),
  CONSTRAINT "TagRouteAlert_userId_fkey" FOREIGN KEY ("userId") REFERENCES "User"("id") ON DELETE CASCADE ON UPDATE CASCADE
);
CREATE INDEX IF NOT EXISTS "TagRouteAlert_userId_idx" ON "TagRouteAlert"("userId");
CREATE INDEX IF NOT EXISTS "TagRouteAlert_countryCode_idx" ON "TagRouteAlert"("countryCode");

CREATE TABLE IF NOT EXISTS "TagRouteAlertHit" (
  "id" TEXT NOT NULL DEFAULT (gen_random_uuid())::text,
  "alertId" TEXT NOT NULL,
  "routeId" TEXT NOT NULL,
  "createdAt" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "TagRouteAlertHit_pkey" PRIMARY KEY ("id"),
  CONSTRAINT "TagRouteAlertHit_alertId_fkey" FOREIGN KEY ("alertId") REFERENCES "TagRouteAlert"("id") ON DELETE CASCADE ON UPDATE CASCADE
);
CREATE UNIQUE INDEX IF NOT EXISTS "TagRouteAlertHit_alertId_routeId_key" ON "TagRouteAlertHit"("alertId", "routeId");

CREATE TABLE IF NOT EXISTS "TagReferral" (
  "id" TEXT NOT NULL DEFAULT (gen_random_uuid())::text,
  "referrerId" TEXT NOT NULL,
  "refereeId" TEXT NOT NULL,
  "status" TEXT NOT NULL DEFAULT 'PENDING',
  "amount" DECIMAL(14,2),
  "currency" TEXT,
  "createdAt" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "rewardedAt" TIMESTAMPTZ(6),
  CONSTRAINT "TagReferral_pkey" PRIMARY KEY ("id"),
  CONSTRAINT "TagReferral_referrerId_fkey" FOREIGN KEY ("referrerId") REFERENCES "User"("id") ON DELETE CASCADE ON UPDATE CASCADE,
  CONSTRAINT "TagReferral_refereeId_fkey" FOREIGN KEY ("refereeId") REFERENCES "User"("id") ON DELETE CASCADE ON UPDATE CASCADE
);
CREATE UNIQUE INDEX IF NOT EXISTS "TagReferral_refereeId_key" ON "TagReferral"("refereeId");
CREATE INDEX IF NOT EXISTS "TagReferral_referrerId_status_idx" ON "TagReferral"("referrerId", "status");
