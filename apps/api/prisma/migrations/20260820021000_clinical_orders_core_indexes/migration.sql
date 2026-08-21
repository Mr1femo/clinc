-- Clinical Orders Core indexes (additive)
CREATE INDEX IF NOT EXISTS "ClinicalOrder_organizationId_createdAt_idx" ON "ClinicalOrder"("organizationId", "createdAt");
CREATE INDEX IF NOT EXISTS "ClinicalOrder_organizationId_status_idx" ON "ClinicalOrder"("organizationId", "status");
CREATE INDEX IF NOT EXISTS "ClinicalOrder_organizationId_patientId_idx" ON "ClinicalOrder"("organizationId", "patientId");
CREATE INDEX IF NOT EXISTS "ClinicalOrder_organizationId_encounterId_idx" ON "ClinicalOrder"("organizationId", "encounterId");
CREATE INDEX IF NOT EXISTS "ClinicalOrder_organizationId_orderType_idx" ON "ClinicalOrder"("organizationId", "orderType");
CREATE INDEX IF NOT EXISTS "ClinicalOrder_organizationId_departmentId_idx" ON "ClinicalOrder"("organizationId", "departmentId");
CREATE INDEX IF NOT EXISTS "ClinicalOrderItem_orderId_idx" ON "ClinicalOrderItem"("orderId");
