-- Migration: service fee on bill orders (your margin on each bill payment).
-- You apply SQL by hand, so:
--   1) Supabase -> SQL editor -> paste this whole file -> Run   (additive, safe to run twice; needs the BillOrder migration first)
--   2) cd backend && npx prisma migrate resolve --applied 20261212120000_bill_order_fee
--   3) npx prisma generate
-- "amount" stays the bill itself (what the provider is paid); "fee" is your service fee. The customer is charged amount + fee.

ALTER TABLE "BillOrder" ADD COLUMN IF NOT EXISTS "fee" DECIMAL(14,2) NOT NULL DEFAULT 0;
