-- Login PIN + transaction PIN (hashed; see services/pin.service.js). One row per user, created on first use.
--   2) cd backend && npx prisma migrate resolve --applied 20261224080000_user_pins
--   3) npx prisma generate
CREATE TABLE IF NOT EXISTS "UserPin" (
  "userId"              TEXT NOT NULL,
  "loginPinHash"        TEXT,
  "loginPinSetAt"       TIMESTAMPTZ(6),
  "loginPinFailed"      INTEGER NOT NULL DEFAULT 0,
  "loginPinLockedUntil" TIMESTAMPTZ(6),
  "txnPinHash"          TEXT,
  "txnPinSetAt"         TIMESTAMPTZ(6),
  "txnPinFailed"        INTEGER NOT NULL DEFAULT 0,
  "txnPinLockedUntil"   TIMESTAMPTZ(6),
  "updatedAt"           TIMESTAMPTZ(6) NOT NULL DEFAULT now(),
  CONSTRAINT "UserPin_pkey" PRIMARY KEY ("userId"),
  CONSTRAINT "UserPin_userId_fkey" FOREIGN KEY ("userId") REFERENCES "User"("id") ON DELETE CASCADE ON UPDATE CASCADE
);
