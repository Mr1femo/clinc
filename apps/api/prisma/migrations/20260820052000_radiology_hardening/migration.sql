-- Radiology deepening: org FK, typed substate, per-study records, indexes (additive)

-- Normalize legacy free-text substate before enum cast
UPDATE "RadiologyOrder"
SET "substate" = 'COMPLETED'
WHERE "substate" LIKE 'COMPLETED%';

UPDATE "RadiologyOrder"
SET "substate" = 'PENDING'
WHERE "substate" IS NULL
   OR "substate" NOT IN ('PENDING', 'ACCEPTED', 'IN_PROGRESS', 'COMPLETED', 'CANCELLED', 'REJECTED');

CREATE TYPE "RadiologySubstate" AS ENUM (
  'PENDING',
  'ACCEPTED',
  'IN_PROGRESS',
  'COMPLETED',
  'CANCELLED',
  'REJECTED'
);

ALTER TABLE "RadiologyOrder" ADD COLUMN "organizationId" TEXT;
ALTER TABLE "RadiologyOrder" ADD COLUMN "updatedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP;

UPDATE "RadiologyOrder" ro
SET "organizationId" = co."organizationId"
FROM "ClinicalOrder" co
WHERE ro."clinicalOrderId" = co."id";

ALTER TABLE "RadiologyOrder" ALTER COLUMN "organizationId" SET NOT NULL;

ALTER TABLE "RadiologyOrder"
  ALTER COLUMN "substate" DROP DEFAULT;

ALTER TABLE "RadiologyOrder"
  ALTER COLUMN "substate" TYPE "RadiologySubstate"
  USING ("substate"::"RadiologySubstate");

ALTER TABLE "RadiologyOrder"
  ALTER COLUMN "substate" SET DEFAULT 'PENDING'::"RadiologySubstate";

ALTER TABLE "RadiologyOrder"
  ADD CONSTRAINT "RadiologyOrder_organizationId_fkey"
  FOREIGN KEY ("organizationId") REFERENCES "Organization"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

CREATE TABLE "RadiologyStudyRecord" (
  "id" TEXT NOT NULL,
  "radiologyOrderId" TEXT NOT NULL,
  "orderItemId" TEXT,
  "studyId" TEXT,
  "technicianId" TEXT NOT NULL,
  "studyDone" TEXT NOT NULL,
  "notes" TEXT,
  "completedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "RadiologyStudyRecord_pkey" PRIMARY KEY ("id")
);

ALTER TABLE "RadiologyStudyRecord"
  ADD CONSTRAINT "RadiologyStudyRecord_radiologyOrderId_fkey"
  FOREIGN KEY ("radiologyOrderId") REFERENCES "RadiologyOrder"("id") ON DELETE CASCADE ON UPDATE CASCADE;

ALTER TABLE "RadiologyStudyRecord"
  ADD CONSTRAINT "RadiologyStudyRecord_orderItemId_fkey"
  FOREIGN KEY ("orderItemId") REFERENCES "ClinicalOrderItem"("id") ON DELETE SET NULL ON UPDATE CASCADE;

ALTER TABLE "RadiologyStudyRecord"
  ADD CONSTRAINT "RadiologyStudyRecord_studyId_fkey"
  FOREIGN KEY ("studyId") REFERENCES "RadiologyStudy"("id") ON DELETE SET NULL ON UPDATE CASCADE;

ALTER TABLE "RadiologyStudyRecord"
  ADD CONSTRAINT "RadiologyStudyRecord_technicianId_fkey"
  FOREIGN KEY ("technicianId") REFERENCES "User"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

CREATE INDEX IF NOT EXISTS "RadiologyOrder_organizationId_createdAt_idx" ON "RadiologyOrder"("organizationId", "createdAt");
CREATE INDEX IF NOT EXISTS "RadiologyOrder_organizationId_substate_idx" ON "RadiologyOrder"("organizationId", "substate");
CREATE INDEX IF NOT EXISTS "RadiologyOrder_clinicalOrderId_idx" ON "RadiologyOrder"("clinicalOrderId");
CREATE INDEX IF NOT EXISTS "RadiologyStudyRecord_radiologyOrderId_idx" ON "RadiologyStudyRecord"("radiologyOrderId");
CREATE INDEX IF NOT EXISTS "RadiologyStudyRecord_orderItemId_idx" ON "RadiologyStudyRecord"("orderItemId");
CREATE INDEX IF NOT EXISTS "RadiologyStudyRecord_studyId_idx" ON "RadiologyStudyRecord"("studyId");

CREATE UNIQUE INDEX IF NOT EXISTS "RadiologyStudyRecord_radiologyOrderId_orderItemId_key"
  ON "RadiologyStudyRecord"("radiologyOrderId", "orderItemId")
  WHERE "orderItemId" IS NOT NULL;
