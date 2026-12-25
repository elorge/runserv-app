--   2) cd backend && npx prisma migrate resolve --applied 20261224100000_tag_along
--   3) npx prisma generate
-- Tag Along (slice 0): tables only. Nothing reads them until TAG_ALONG_ENABLED=true and the country setting `tag_enabled` is on.
DO $$ BEGIN CREATE TYPE "TagHostStatus"    AS ENUM ('PENDING','APPROVED','REJECTED','SUSPENDED'); EXCEPTION WHEN duplicate_object THEN NULL; END $$;
DO $$ BEGIN CREATE TYPE "TagRouteStatus"   AS ENUM ('DRAFT','PENDING_REVIEW','ACTIVE','PAUSED','CLOSED','REJECTED'); EXCEPTION WHEN duplicate_object THEN NULL; END $$;
DO $$ BEGIN CREATE TYPE "TagDirection"     AS ENUM ('OUTBOUND','RETURN'); EXCEPTION WHEN duplicate_object THEN NULL; END $$;
DO $$ BEGIN CREATE TYPE "TagTripStatus"    AS ENUM ('SCHEDULED','FULL','EN_ROUTE','IN_PROGRESS','COMPLETED','CANCELLED'); EXCEPTION WHEN duplicate_object THEN NULL; END $$;
DO $$ BEGIN CREATE TYPE "TagBookingStatus" AS ENUM ('HELD','BOARDED','COMPLETED','CANCELLED_FREE','CANCELLED_LATE','NO_SHOW','REFUNDED'); EXCEPTION WHEN duplicate_object THEN NULL; END $$;

CREATE TABLE IF NOT EXISTS "TagHost" (
  "id" TEXT NOT NULL DEFAULT (gen_random_uuid())::text, "userId" TEXT NOT NULL,
  "status" "TagHostStatus" NOT NULL DEFAULT 'PENDING', "licenceNumber" TEXT, "licenceExpiry" DATE,
  "idDocUrl" TEXT, "selfieUrl" TEXT, "strikes" INTEGER NOT NULL DEFAULT 0,
  "ratingAvg" DECIMAL(3,2) NOT NULL DEFAULT 0, "ratingCount" INTEGER NOT NULL DEFAULT 0, "completedTrips" INTEGER NOT NULL DEFAULT 0,
  "approvedAt" TIMESTAMPTZ(6), "approvedBy" TEXT, "rejectionReason" TEXT,
  "createdAt" TIMESTAMPTZ(6) NOT NULL DEFAULT now(), "updatedAt" TIMESTAMPTZ(6) NOT NULL DEFAULT now(),
  CONSTRAINT "TagHost_pkey" PRIMARY KEY ("id"),
  CONSTRAINT "TagHost_userId_fkey" FOREIGN KEY ("userId") REFERENCES "User"("id") ON DELETE CASCADE ON UPDATE CASCADE
);
CREATE UNIQUE INDEX IF NOT EXISTS "TagHost_userId_key" ON "TagHost"("userId");
CREATE INDEX IF NOT EXISTS "TagHost_status_idx" ON "TagHost"("status");

CREATE TABLE IF NOT EXISTS "TagVehicle" (
  "id" TEXT NOT NULL DEFAULT (gen_random_uuid())::text, "hostId" TEXT NOT NULL, "plate" TEXT NOT NULL,
  "make" TEXT NOT NULL, "model" TEXT NOT NULL, "colour" TEXT NOT NULL, "year" INTEGER,
  "seatsOffered" INTEGER NOT NULL DEFAULT 3, "photoUrls" TEXT[] NOT NULL DEFAULT ARRAY[]::TEXT[], "insuranceExpiry" DATE,
  "status" TEXT NOT NULL DEFAULT 'ACTIVE', "createdAt" TIMESTAMPTZ(6) NOT NULL DEFAULT now(),
  CONSTRAINT "TagVehicle_pkey" PRIMARY KEY ("id"),
  CONSTRAINT "TagVehicle_hostId_fkey" FOREIGN KEY ("hostId") REFERENCES "TagHost"("id") ON DELETE CASCADE ON UPDATE CASCADE
);
CREATE UNIQUE INDEX IF NOT EXISTS "TagVehicle_plate_key" ON "TagVehicle"("plate");
CREATE INDEX IF NOT EXISTS "TagVehicle_hostId_idx" ON "TagVehicle"("hostId");

CREATE TABLE IF NOT EXISTS "TagRoute" (
  "id" TEXT NOT NULL DEFAULT (gen_random_uuid())::text, "hostId" TEXT NOT NULL, "vehicleId" TEXT NOT NULL,
  "countryCode" TEXT NOT NULL DEFAULT 'NG',
  "originLabel" TEXT NOT NULL, "originLat" DOUBLE PRECISION NOT NULL, "originLng" DOUBLE PRECISION NOT NULL,
  "destLabel" TEXT NOT NULL, "destLat" DOUBLE PRECISION NOT NULL, "destLng" DOUBLE PRECISION NOT NULL,
  "corridorKey" TEXT, "distanceKm" DOUBLE PRECISION, "daysOfWeek" INTEGER NOT NULL DEFAULT 0,
  "outboundTime" TEXT NOT NULL, "returnTime" TEXT, "seats" INTEGER NOT NULL,
  "seatPrice" DECIMAL(14,2) NOT NULL, "returnSeatPrice" DECIMAL(14,2), "currency" TEXT NOT NULL DEFAULT 'NGN',
  "feePercentOverride" DECIMAL(5,2), "priceCapOverride" DECIMAL(14,2), "priceFloorOverride" DECIMAL(14,2),
  "startsOn" DATE NOT NULL, "endsOn" DATE,
  "status" "TagRouteStatus" NOT NULL DEFAULT 'PENDING_REVIEW', "reviewNote" TEXT, "reviewedBy" TEXT, "reviewedAt" TIMESTAMPTZ(6),
  "createdAt" TIMESTAMPTZ(6) NOT NULL DEFAULT now(), "updatedAt" TIMESTAMPTZ(6) NOT NULL DEFAULT now(),
  CONSTRAINT "TagRoute_pkey" PRIMARY KEY ("id"),
  CONSTRAINT "TagRoute_hostId_fkey" FOREIGN KEY ("hostId") REFERENCES "TagHost"("id") ON DELETE CASCADE ON UPDATE CASCADE,
  CONSTRAINT "TagRoute_vehicleId_fkey" FOREIGN KEY ("vehicleId") REFERENCES "TagVehicle"("id") ON DELETE RESTRICT ON UPDATE CASCADE,
  CONSTRAINT "TagRoute_seats_check" CHECK ("seats" BETWEEN 1 AND 8)
);
CREATE INDEX IF NOT EXISTS "TagRoute_hostId_idx" ON "TagRoute"("hostId");
CREATE INDEX IF NOT EXISTS "TagRoute_status_idx" ON "TagRoute"("status");
CREATE INDEX IF NOT EXISTS "TagRoute_corridorKey_idx" ON "TagRoute"("corridorKey");
CREATE INDEX IF NOT EXISTS "TagRoute_countryCode_status_idx" ON "TagRoute"("countryCode","status");

CREATE TABLE IF NOT EXISTS "TagPickupPoint" (
  "id" TEXT NOT NULL DEFAULT (gen_random_uuid())::text, "routeId" TEXT NOT NULL, "label" TEXT NOT NULL,
  "lat" DOUBLE PRECISION NOT NULL, "lng" DOUBLE PRECISION NOT NULL, "sortOrder" INTEGER NOT NULL DEFAULT 0, "offsetMinutes" INTEGER NOT NULL DEFAULT 0,
  CONSTRAINT "TagPickupPoint_pkey" PRIMARY KEY ("id"),
  CONSTRAINT "TagPickupPoint_routeId_fkey" FOREIGN KEY ("routeId") REFERENCES "TagRoute"("id") ON DELETE CASCADE ON UPDATE CASCADE
);
CREATE INDEX IF NOT EXISTS "TagPickupPoint_routeId_idx" ON "TagPickupPoint"("routeId");

CREATE TABLE IF NOT EXISTS "TagTrip" (
  "id" TEXT NOT NULL DEFAULT (gen_random_uuid())::text, "routeId" TEXT NOT NULL, "hostId" TEXT NOT NULL,
  "direction" "TagDirection" NOT NULL, "tripDate" DATE NOT NULL, "departAt" TIMESTAMPTZ(6) NOT NULL,
  "seats" INTEGER NOT NULL, "seatsTaken" INTEGER NOT NULL DEFAULT 0,
  "seatPrice" DECIMAL(14,2) NOT NULL, "currency" TEXT NOT NULL DEFAULT 'NGN', "feePercent" DECIMAL(5,2) NOT NULL,
  "status" "TagTripStatus" NOT NULL DEFAULT 'SCHEDULED',
  "startedAt" TIMESTAMPTZ(6), "completedAt" TIMESTAMPTZ(6), "cancelledAt" TIMESTAMPTZ(6), "cancelReason" TEXT,
  "payoutDueAt" TIMESTAMPTZ(6), "payoutDoneAt" TIMESTAMPTZ(6), "alert1SentAt" TIMESTAMPTZ(6), "alert2SentAt" TIMESTAMPTZ(6),
  "createdAt" TIMESTAMPTZ(6) NOT NULL DEFAULT now(),
  CONSTRAINT "TagTrip_pkey" PRIMARY KEY ("id"),
  CONSTRAINT "TagTrip_routeId_fkey" FOREIGN KEY ("routeId") REFERENCES "TagRoute"("id") ON DELETE CASCADE ON UPDATE CASCADE,
  CONSTRAINT "TagTrip_hostId_fkey" FOREIGN KEY ("hostId") REFERENCES "TagHost"("id") ON DELETE RESTRICT ON UPDATE CASCADE,
  -- Two people can never take the last seat: the count can never pass the seats on offer.
  CONSTRAINT "TagTrip_seats_check" CHECK ("seatsTaken" >= 0 AND "seatsTaken" <= "seats")
);
CREATE UNIQUE INDEX IF NOT EXISTS "TagTrip_routeId_tripDate_direction_key" ON "TagTrip"("routeId","tripDate","direction");
CREATE INDEX IF NOT EXISTS "TagTrip_departAt_idx" ON "TagTrip"("departAt");
CREATE INDEX IF NOT EXISTS "TagTrip_status_idx" ON "TagTrip"("status");
CREATE INDEX IF NOT EXISTS "TagTrip_hostId_idx" ON "TagTrip"("hostId");

CREATE TABLE IF NOT EXISTS "TagBooking" (
  "id" TEXT NOT NULL DEFAULT (gen_random_uuid())::text, "reference" TEXT NOT NULL, "tripId" TEXT NOT NULL, "commuterId" TEXT NOT NULL,
  "pickupPointId" TEXT, "status" "TagBookingStatus" NOT NULL DEFAULT 'HELD',
  "seatPrice" DECIMAL(14,2) NOT NULL, "serviceFee" DECIMAL(14,2) NOT NULL, "total" DECIMAL(14,2) NOT NULL,
  "hostCommission" DECIMAL(14,2) NOT NULL DEFAULT 0, "hostPayout" DECIMAL(14,2), "cancelFee" DECIMAL(14,2),
  "currency" TEXT NOT NULL DEFAULT 'NGN', "bundleId" TEXT, "boardingCodeHash" TEXT, "boardingAttempts" INTEGER NOT NULL DEFAULT 0,
  "boardedAt" TIMESTAMPTZ(6), "cancelledAt" TIMESTAMPTZ(6), "ratingByCommuter" INTEGER, "ratingByHost" INTEGER,
  "createdAt" TIMESTAMPTZ(6) NOT NULL DEFAULT now(),
  CONSTRAINT "TagBooking_pkey" PRIMARY KEY ("id"),
  CONSTRAINT "TagBooking_tripId_fkey" FOREIGN KEY ("tripId") REFERENCES "TagTrip"("id") ON DELETE RESTRICT ON UPDATE CASCADE,
  CONSTRAINT "TagBooking_commuterId_fkey" FOREIGN KEY ("commuterId") REFERENCES "User"("id") ON DELETE RESTRICT ON UPDATE CASCADE,
  CONSTRAINT "TagBooking_pickupPointId_fkey" FOREIGN KEY ("pickupPointId") REFERENCES "TagPickupPoint"("id") ON DELETE SET NULL ON UPDATE CASCADE
);
CREATE UNIQUE INDEX IF NOT EXISTS "TagBooking_reference_key" ON "TagBooking"("reference");
CREATE INDEX IF NOT EXISTS "TagBooking_tripId_idx" ON "TagBooking"("tripId");
CREATE INDEX IF NOT EXISTS "TagBooking_commuterId_idx" ON "TagBooking"("commuterId");
CREATE INDEX IF NOT EXISTS "TagBooking_status_idx" ON "TagBooking"("status");
CREATE INDEX IF NOT EXISTS "TagBooking_bundleId_idx" ON "TagBooking"("bundleId");
-- One live booking per commuter per trip (cancelled and refunded ones do not count).
CREATE UNIQUE INDEX IF NOT EXISTS "TagBooking_one_live_per_trip" ON "TagBooking"("tripId","commuterId")
  WHERE "status" IN ('HELD','BOARDED','COMPLETED');

CREATE TABLE IF NOT EXISTS "TagWaitlist" (
  "id" TEXT NOT NULL DEFAULT (gen_random_uuid())::text, "tripId" TEXT NOT NULL, "userId" TEXT NOT NULL,
  "createdAt" TIMESTAMPTZ(6) NOT NULL DEFAULT now(), "notifiedAt" TIMESTAMPTZ(6), "expiresAt" TIMESTAMPTZ(6),
  CONSTRAINT "TagWaitlist_pkey" PRIMARY KEY ("id"),
  CONSTRAINT "TagWaitlist_tripId_fkey" FOREIGN KEY ("tripId") REFERENCES "TagTrip"("id") ON DELETE CASCADE ON UPDATE CASCADE,
  CONSTRAINT "TagWaitlist_userId_fkey" FOREIGN KEY ("userId") REFERENCES "User"("id") ON DELETE CASCADE ON UPDATE CASCADE
);
CREATE UNIQUE INDEX IF NOT EXISTS "TagWaitlist_tripId_userId_key" ON "TagWaitlist"("tripId","userId");
CREATE INDEX IF NOT EXISTS "TagWaitlist_tripId_createdAt_idx" ON "TagWaitlist"("tripId","createdAt");

CREATE TABLE IF NOT EXISTS "TagRouteInterest" (
  "id" TEXT NOT NULL DEFAULT (gen_random_uuid())::text, "userId" TEXT NOT NULL, "countryCode" TEXT NOT NULL DEFAULT 'NG',
  "originLabel" TEXT NOT NULL, "originLat" DOUBLE PRECISION NOT NULL, "originLng" DOUBLE PRECISION NOT NULL,
  "destLabel" TEXT NOT NULL, "destLat" DOUBLE PRECISION NOT NULL, "destLng" DOUBLE PRECISION NOT NULL,
  "corridorKey" TEXT, "daysOfWeek" INTEGER NOT NULL DEFAULT 0, "preferredTime" TEXT, "notifiedAt" TIMESTAMPTZ(6),
  "createdAt" TIMESTAMPTZ(6) NOT NULL DEFAULT now(),
  CONSTRAINT "TagRouteInterest_pkey" PRIMARY KEY ("id"),
  CONSTRAINT "TagRouteInterest_userId_fkey" FOREIGN KEY ("userId") REFERENCES "User"("id") ON DELETE CASCADE ON UPDATE CASCADE
);
CREATE INDEX IF NOT EXISTS "TagRouteInterest_corridorKey_idx" ON "TagRouteInterest"("corridorKey");
CREATE INDEX IF NOT EXISTS "TagRouteInterest_userId_idx" ON "TagRouteInterest"("userId");

CREATE TABLE IF NOT EXISTS "TagReport" (
  "id" TEXT NOT NULL DEFAULT (gen_random_uuid())::text, "tripId" TEXT, "reporterId" TEXT NOT NULL, "againstUserId" TEXT,
  "kind" TEXT NOT NULL, "details" TEXT, "status" TEXT NOT NULL DEFAULT 'OPEN', "resolvedBy" TEXT, "resolution" TEXT, "resolvedAt" TIMESTAMPTZ(6),
  "createdAt" TIMESTAMPTZ(6) NOT NULL DEFAULT now(),
  CONSTRAINT "TagReport_pkey" PRIMARY KEY ("id"),
  CONSTRAINT "TagReport_tripId_fkey" FOREIGN KEY ("tripId") REFERENCES "TagTrip"("id") ON DELETE SET NULL ON UPDATE CASCADE
);
CREATE INDEX IF NOT EXISTS "TagReport_status_idx" ON "TagReport"("status");
CREATE INDEX IF NOT EXISTS "TagReport_tripId_idx" ON "TagReport"("tripId");

CREATE TABLE IF NOT EXISTS "TagTripEvent" (
  "id" TEXT NOT NULL DEFAULT (gen_random_uuid())::text, "tripId" TEXT NOT NULL, "bookingId" TEXT, "type" TEXT NOT NULL,
  "actorId" TEXT, "payload" JSONB, "at" TIMESTAMPTZ(6) NOT NULL DEFAULT now(),
  CONSTRAINT "TagTripEvent_pkey" PRIMARY KEY ("id"),
  CONSTRAINT "TagTripEvent_tripId_fkey" FOREIGN KEY ("tripId") REFERENCES "TagTrip"("id") ON DELETE CASCADE ON UPDATE CASCADE
);
CREATE INDEX IF NOT EXISTS "TagTripEvent_tripId_at_idx" ON "TagTripEvent"("tripId","at");
