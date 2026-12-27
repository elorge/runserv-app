-- Tag Along women-only: a photo ID showing her face is checked together with the selfie.
--   2) cd backend && npx prisma migrate resolve --applied 20261229110000_tag_women_id
--   3) npx prisma generate
ALTER TABLE "User" ADD COLUMN IF NOT EXISTS "womenIdUrl" TEXT;
