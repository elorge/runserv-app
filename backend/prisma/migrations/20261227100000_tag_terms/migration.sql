-- Tag Along: record that a person accepted a version of the rider or host terms.
-- npx prisma migrate resolve --applied 20261227100000_tag_terms
CREATE TABLE IF NOT EXISTS "TagTermsAcceptance" (
  "id" TEXT NOT NULL DEFAULT (gen_random_uuid())::text,
  "userId" TEXT NOT NULL,
  "role" TEXT NOT NULL,
  "version" TEXT NOT NULL,
  "ip" TEXT,
  "acceptedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "TagTermsAcceptance_pkey" PRIMARY KEY ("id"),
  CONSTRAINT "TagTermsAcceptance_userId_fkey" FOREIGN KEY ("userId") REFERENCES "User"("id") ON DELETE CASCADE ON UPDATE CASCADE
);
CREATE UNIQUE INDEX IF NOT EXISTS "TagTermsAcceptance_userId_role_version_key" ON "TagTermsAcceptance"("userId", "role", "version");
CREATE INDEX IF NOT EXISTS "TagTermsAcceptance_userId_idx" ON "TagTermsAcceptance"("userId");
