-- Nursing deepening: org FK, procedure record linkage, indexes (additive)

ALTER TABLE "NursingOrder" ADD COLUMN "organizationId" TEXT;

UPDATE "NursingOrder" no
SET "organizationId" = co."organizationId"
FROM "ClinicalOrder" co
WHERE no."clinicalOrderId" = co."id";

ALTER TABLE "NursingOrder" ALTER COLUMN "organizationId" SET NOT NULL;

ALTER TABLE "NursingProcedureRecord" ADD COLUMN "orderItemId" TEXT;
ALTER TABLE "NursingProcedureRecord" ADD COLUMN "procedureId" TEXT;

UPDATE "NursingProcedureRecord" npr
SET
  "orderItemId" = coi."id",
  "procedureId" = coi."procedureId"
FROM "NursingOrder" no
JOIN "ClinicalOrderItem" coi ON coi."orderId" = no."clinicalOrderId"
WHERE npr."nursingOrderId" = no."id"
  AND npr."orderItemId" IS NULL
  AND npr."procedureDone" = coi."nameEn";

UPDATE "NursingProcedureRecord" npr
SET "orderItemId" = sub."id"
FROM (
  SELECT npr2."id" AS record_id, (
    SELECT coi."id"
    FROM "NursingOrder" no
    JOIN "ClinicalOrderItem" coi ON coi."orderId" = no."clinicalOrderId"
    WHERE no."id" = npr2."nursingOrderId"
    ORDER BY coi."id"
    LIMIT 1
  ) AS "id"
  FROM "NursingProcedureRecord" npr2
  WHERE npr2."orderItemId" IS NULL
) sub
WHERE npr."id" = sub.record_id AND sub."id" IS NOT NULL;

ALTER TABLE "NursingOrder"
  ADD CONSTRAINT "NursingOrder_organizationId_fkey"
  FOREIGN KEY ("organizationId") REFERENCES "Organization"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

ALTER TABLE "NursingProcedureRecord"
  ADD CONSTRAINT "NursingProcedureRecord_orderItemId_fkey"
  FOREIGN KEY ("orderItemId") REFERENCES "ClinicalOrderItem"("id") ON DELETE SET NULL ON UPDATE CASCADE;

ALTER TABLE "NursingProcedureRecord"
  ADD CONSTRAINT "NursingProcedureRecord_procedureId_fkey"
  FOREIGN KEY ("procedureId") REFERENCES "NursingProcedure"("id") ON DELETE SET NULL ON UPDATE CASCADE;

CREATE INDEX IF NOT EXISTS "NursingOrder_organizationId_createdAt_idx" ON "NursingOrder"("organizationId", "createdAt");
CREATE INDEX IF NOT EXISTS "NursingOrder_organizationId_substate_idx" ON "NursingOrder"("organizationId", "substate");
CREATE INDEX IF NOT EXISTS "NursingProcedureRecord_nursingOrderId_idx" ON "NursingProcedureRecord"("nursingOrderId");
CREATE INDEX IF NOT EXISTS "NursingProcedureRecord_orderItemId_idx" ON "NursingProcedureRecord"("orderItemId");
CREATE INDEX IF NOT EXISTS "NursingProcedureRecord_procedureId_idx" ON "NursingProcedureRecord"("procedureId");

CREATE UNIQUE INDEX IF NOT EXISTS "NursingProcedureRecord_nursingOrderId_orderItemId_key"
  ON "NursingProcedureRecord"("nursingOrderId", "orderItemId")
  WHERE "orderItemId" IS NOT NULL;
