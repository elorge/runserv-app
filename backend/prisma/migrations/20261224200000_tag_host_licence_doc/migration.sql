--   2) cd backend && npx prisma migrate resolve --applied 20261224200000_tag_host_licence_doc
--   3) npx prisma generate
ALTER TABLE "TagHost" ADD COLUMN IF NOT EXISTS "licenceDocUrl" TEXT;
