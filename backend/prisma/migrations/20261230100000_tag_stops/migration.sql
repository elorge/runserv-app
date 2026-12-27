-- Tag Along: drop-off stops along a route, with a part price.
--   2) cd backend && npx prisma migrate resolve --applied 20261230100000_tag_stops
--   3) npx prisma generate
CREATE TABLE IF NOT EXISTS "TagStop" (
  "id" TEXT NOT NULL DEFAULT (gen_random_uuid())::text,
  "routeId" TEXT NOT NULL,
  "label" TEXT NOT NULL,
  "lat" DOUBLE PRECISION NOT NULL,
  "lng" DOUBLE PRECISION NOT NULL,
  "sortOrder" INTEGER NOT NULL DEFAULT 0,
  "priceFraction" DECIMAL(4,3) NOT NULL,
  CONSTRAINT "TagStop_pkey" PRIMARY KEY ("id"),
  CONSTRAINT "TagStop_routeId_fkey" FOREIGN KEY ("routeId") REFERENCES "TagRoute"("id") ON DELETE CASCADE ON UPDATE CASCADE
);
CREATE INDEX IF NOT EXISTS "TagStop_routeId_idx" ON "TagStop"("routeId");
ALTER TABLE "TagBooking" ADD COLUMN IF NOT EXISTS "stopId" TEXT;
DO $$ BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'TagBooking_stopId_fkey') THEN
    ALTER TABLE "TagBooking" ADD CONSTRAINT "TagBooking_stopId_fkey" FOREIGN KEY ("stopId") REFERENCES "TagStop"("id") ON DELETE SET NULL ON UPDATE CASCADE;
  END IF;
END $$;
