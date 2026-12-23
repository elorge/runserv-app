-- Wallet-to-wallet transfer fee (set in Admin > Country settings > Wallet). Existing transfers keep fee 0.
-- npx prisma migrate resolve --applied 20261223200000_transfer_fee
-- npx prisma generate
ALTER TABLE "Transfer" ADD COLUMN IF NOT EXISTS "fee" DECIMAL(14,2) NOT NULL DEFAULT 0;
