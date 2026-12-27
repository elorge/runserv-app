-- Tag Along: women-only routes. A woman proves it once with a selfie that staff review.
--   2) cd backend && npx prisma migrate resolve --applied 20261229100000_tag_women_only
--   3) npx prisma generate
ALTER TABLE "User" ADD COLUMN IF NOT EXISTS "womenStatus" TEXT;
ALTER TABLE "User" ADD COLUMN IF NOT EXISTS "womenSelfieUrl" TEXT;
ALTER TABLE "User" ADD COLUMN IF NOT EXISTS "womenVerifiedAt" TIMESTAMPTZ(6);
ALTER TABLE "User" ADD COLUMN IF NOT EXISTS "womenReviewNote" TEXT;
ALTER TABLE "User" ADD COLUMN IF NOT EXISTS "womenReviewedBy" TEXT;
ALTER TABLE "TagRoute" ADD COLUMN IF NOT EXISTS "womenOnly" BOOLEAN NOT NULL DEFAULT false;
CREATE INDEX IF NOT EXISTS "User_womenStatus_idx" ON "User"("womenStatus");
