-- Tag Along women-only: a photo ID showing her face is checked together with the selfie.
ALTER TABLE "User" ADD COLUMN IF NOT EXISTS "womenIdUrl" TEXT;
