-- CreateEnum
CREATE TYPE "ReferralSubstate" AS ENUM ('PENDING', 'ACCEPTED', 'IN_PROGRESS', 'COMPLETED', 'CANCELLED', 'REJECTED');

-- CreateEnum
CREATE TYPE "ReferralDestinationKind" AS ENUM ('INTERNAL_DOCTOR', 'INTERNAL_DEPARTMENT', 'EXTERNAL');

-- CreateTable
CREATE TABLE "ReferralOrder" (
    "id" TEXT NOT NULL,
    "organizationId" TEXT NOT NULL,
    "clinicalOrderId" TEXT NOT NULL,
    "substate" "ReferralSubstate" NOT NULL DEFAULT 'PENDING',
    "destinationKind" "ReferralDestinationKind" NOT NULL,
    "targetDepartmentId" TEXT,
    "targetDoctorId" TEXT,
    "externalName" TEXT,
    "externalSpecialty" TEXT,
    "externalFacility" TEXT,
    "reason" TEXT,
    "clinicalSummary" TEXT,
    "requestedService" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "ReferralOrder_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "ReferralOrder_clinicalOrderId_key" ON "ReferralOrder"("clinicalOrderId");

-- CreateIndex
CREATE INDEX "ReferralOrder_organizationId_createdAt_idx" ON "ReferralOrder"("organizationId", "createdAt");

-- CreateIndex
CREATE INDEX "ReferralOrder_organizationId_substate_idx" ON "ReferralOrder"("organizationId", "substate");

-- CreateIndex
CREATE INDEX "ReferralOrder_organizationId_targetDoctorId_substate_idx" ON "ReferralOrder"("organizationId", "targetDoctorId", "substate");

-- CreateIndex
CREATE INDEX "ReferralOrder_organizationId_targetDepartmentId_substate_idx" ON "ReferralOrder"("organizationId", "targetDepartmentId", "substate");

-- CreateIndex
CREATE INDEX "ReferralOrder_organizationId_destinationKind_idx" ON "ReferralOrder"("organizationId", "destinationKind");

-- CreateIndex
CREATE INDEX "ReferralOrder_clinicalOrderId_idx" ON "ReferralOrder"("clinicalOrderId");

-- AddForeignKey
ALTER TABLE "ReferralOrder" ADD CONSTRAINT "ReferralOrder_organizationId_fkey" FOREIGN KEY ("organizationId") REFERENCES "Organization"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "ReferralOrder" ADD CONSTRAINT "ReferralOrder_clinicalOrderId_fkey" FOREIGN KEY ("clinicalOrderId") REFERENCES "ClinicalOrder"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "ReferralOrder" ADD CONSTRAINT "ReferralOrder_targetDepartmentId_fkey" FOREIGN KEY ("targetDepartmentId") REFERENCES "Department"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "ReferralOrder" ADD CONSTRAINT "ReferralOrder_targetDoctorId_fkey" FOREIGN KEY ("targetDoctorId") REFERENCES "User"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- Backfill legacy REFERRAL clinical orders without a satellite row
INSERT INTO "ReferralOrder" (
    "id",
    "organizationId",
    "clinicalOrderId",
    "substate",
    "destinationKind",
    "requestedService",
    "updatedAt"
)
SELECT
    gen_random_uuid()::text,
    co."organizationId",
    co."id",
    CASE co."status"
        WHEN 'ACCEPTED' THEN 'ACCEPTED'::"ReferralSubstate"
        WHEN 'IN_PROGRESS' THEN 'IN_PROGRESS'::"ReferralSubstate"
        WHEN 'COMPLETED' THEN 'COMPLETED'::"ReferralSubstate"
        WHEN 'CANCELLED' THEN 'CANCELLED'::"ReferralSubstate"
        WHEN 'REJECTED' THEN 'REJECTED'::"ReferralSubstate"
        ELSE 'PENDING'::"ReferralSubstate"
    END,
    'EXTERNAL'::"ReferralDestinationKind",
    COALESCE(
        (SELECT ci."nameEn" FROM "ClinicalOrderItem" ci WHERE ci."orderId" = co."id" ORDER BY ci."id" LIMIT 1),
        'Referral'
    ),
    CURRENT_TIMESTAMP
FROM "ClinicalOrder" co
WHERE co."orderType" = 'REFERRAL'
  AND NOT EXISTS (
      SELECT 1 FROM "ReferralOrder" ro WHERE ro."clinicalOrderId" = co."id"
  );
