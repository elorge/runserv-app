--   2) cd backend && npx prisma migrate resolve --applied 20261224090000_public_id
--   3) npx prisma generate
ALTER TABLE "User" ADD COLUMN IF NOT EXISTS "publicId" TEXT;
CREATE UNIQUE INDEX IF NOT EXISTS "User_publicId_key" ON "User"("publicId");
