-- Migration: bill / airtime purchases paid from the wallet (BillOrder).
-- You apply SQL by hand, so:
--   1) Supabase -> SQL editor -> paste this whole file -> Run   (additive, safe to run twice)
--   2) cd backend && npx prisma migrate resolve --applied 20261212090000_bill_orders
--   3) npx prisma generate
-- A new table only. Nothing existing is read or changed.

CREATE TABLE IF NOT EXISTS "BillOrder" (
  "id"             TEXT           NOT NULL DEFAULT (gen_random_uuid())::text,
  "userId"         TEXT           NOT NULL,
  "walletId"       TEXT           NOT NULL,
  "category"       TEXT           NOT NULL,
  "billerCode"     TEXT           NOT NULL,
  "itemCode"       TEXT           NOT NULL,
  "customerRef"    TEXT           NOT NULL,
  "amount"         DECIMAL(14,2)  NOT NULL,
  "currency"       TEXT           NOT NULL,
  "country"        TEXT           NOT NULL DEFAULT 'NG',
  "status"         TEXT           NOT NULL DEFAULT 'PENDING',
  "provider"       TEXT           NOT NULL DEFAULT 'flutterwave',
  "reference"      TEXT           NOT NULL,
  "idempotencyKey" TEXT           NOT NULL,
  "token"          TEXT,
  "failureReason"  TEXT,
  "label"          TEXT,
  "createdAt"      TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "updatedAt"      TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "BillOrder_pkey" PRIMARY KEY ("id"),
  CONSTRAINT "BillOrder_userId_fkey" FOREIGN KEY ("userId") REFERENCES "User"("id") ON DELETE CASCADE ON UPDATE CASCADE
);
CREATE UNIQUE INDEX IF NOT EXISTS "BillOrder_reference_key" ON "BillOrder"("reference");
CREATE UNIQUE INDEX IF NOT EXISTS "BillOrder_userId_idempotencyKey_key" ON "BillOrder"("userId", "idempotencyKey");
CREATE INDEX IF NOT EXISTS "BillOrder_userId_createdAt_idx" ON "BillOrder"("userId", "createdAt");
CREATE INDEX IF NOT EXISTS "BillOrder_status_updatedAt_idx" ON "BillOrder"("status", "updatedAt");
