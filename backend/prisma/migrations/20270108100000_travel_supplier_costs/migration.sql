-- Travel: supplier costs (flights, visas, hotels paid by the partner) come off ticket income before Runserv commission.
--   2) cd backend && npx prisma migrate resolve --applied 20270108100000_travel_supplier_costs
--   3) npx prisma generate
ALTER TABLE "TravelEvent" ADD COLUMN IF NOT EXISTS "supplierCosts" JSONB;
ALTER TABLE "TravelSettlement" ADD COLUMN IF NOT EXISTS "supplierCosts" DECIMAL(14,2) NOT NULL DEFAULT 0;
