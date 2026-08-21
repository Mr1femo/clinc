-- Pharmacy deepening: org FK, item linkage, processed-by, indexes, non-negative stock.

ALTER TABLE "PharmacyOrder" ADD COLUMN "organizationId" TEXT;
ALTER TABLE "PharmacyOrder" ADD COLUMN "processedAt" TIMESTAMP(3);
ALTER TABLE "PharmacyOrder" ADD COLUMN "processedById" TEXT;

UPDATE "PharmacyOrder" po
SET "organizationId" = co."organizationId"
FROM "ClinicalOrder" co
WHERE po."clinicalOrderId" = co."id";

ALTER TABLE "PharmacyOrder" ALTER COLUMN "organizationId" SET NOT NULL;

ALTER TABLE "PharmacyOrderItem" ADD COLUMN "medicationId" TEXT;

ALTER TABLE "DispenseItem" ADD COLUMN "pharmacyOrderItemId" TEXT;

-- Link existing pharmacy items to ClinicalOrderItem + Medication when names match.
UPDATE "PharmacyOrderItem" poi
SET
  "orderItemId" = coi."id",
  "medicationId" = coi."medicationId"
FROM "PharmacyOrder" po
JOIN "ClinicalOrderItem" coi ON coi."orderId" = po."clinicalOrderId"
WHERE poi."pharmacyOrderId" = po."id"
  AND poi."orderItemId" IS NULL
  AND poi."medicationName" = coi."nameEn";

UPDATE "DispenseItem" di
SET "pharmacyOrderItemId" = poi."id"
FROM "PharmacyOrderItem" poi
WHERE di."pharmacyOrderItemId" IS NULL
  AND di."orderItemId" IS NOT NULL
  AND poi."orderItemId" = di."orderItemId";

ALTER TABLE "PharmacyOrder"
  ADD CONSTRAINT "PharmacyOrder_organizationId_fkey"
  FOREIGN KEY ("organizationId") REFERENCES "Organization"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

ALTER TABLE "PharmacyOrder"
  ADD CONSTRAINT "PharmacyOrder_processedById_fkey"
  FOREIGN KEY ("processedById") REFERENCES "User"("id") ON DELETE SET NULL ON UPDATE CASCADE;

ALTER TABLE "PharmacyOrderItem"
  ADD CONSTRAINT "PharmacyOrderItem_orderItemId_fkey"
  FOREIGN KEY ("orderItemId") REFERENCES "ClinicalOrderItem"("id") ON DELETE SET NULL ON UPDATE CASCADE;

ALTER TABLE "PharmacyOrderItem"
  ADD CONSTRAINT "PharmacyOrderItem_medicationId_fkey"
  FOREIGN KEY ("medicationId") REFERENCES "Medication"("id") ON DELETE SET NULL ON UPDATE CASCADE;

ALTER TABLE "DispenseItem"
  ADD CONSTRAINT "DispenseItem_pharmacyOrderItemId_fkey"
  FOREIGN KEY ("pharmacyOrderItemId") REFERENCES "PharmacyOrderItem"("id") ON DELETE SET NULL ON UPDATE CASCADE;

CREATE INDEX IF NOT EXISTS "PharmacyOrder_organizationId_createdAt_idx" ON "PharmacyOrder"("organizationId", "createdAt");
CREATE INDEX IF NOT EXISTS "PharmacyOrder_organizationId_substate_idx" ON "PharmacyOrder"("organizationId", "substate");
CREATE INDEX IF NOT EXISTS "PharmacyOrderItem_pharmacyOrderId_idx" ON "PharmacyOrderItem"("pharmacyOrderId");
CREATE INDEX IF NOT EXISTS "PharmacyOrderItem_medicationId_idx" ON "PharmacyOrderItem"("medicationId");
CREATE INDEX IF NOT EXISTS "PharmacyOrderItem_orderItemId_idx" ON "PharmacyOrderItem"("orderItemId");
CREATE INDEX IF NOT EXISTS "InventoryLot_medicationId_idx" ON "InventoryLot"("medicationId");
CREATE INDEX IF NOT EXISTS "InventoryLot_expiryDate_idx" ON "InventoryLot"("expiryDate");

ALTER TABLE "InventoryLot" ADD CONSTRAINT "InventoryLot_quantity_nonnegative" CHECK ("quantity" >= 0);
