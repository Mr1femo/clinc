-- Laboratory deepening: real FKs and queue/result/sample indexes (additive)

ALTER TABLE "LabOrder"
  ADD CONSTRAINT "LabOrder_organizationId_fkey"
  FOREIGN KEY ("organizationId") REFERENCES "Organization"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

ALTER TABLE "LabOrder"
  ADD CONSTRAINT "LabOrder_acceptedById_fkey"
  FOREIGN KEY ("acceptedById") REFERENCES "User"("id") ON DELETE SET NULL ON UPDATE CASCADE;

ALTER TABLE "LabResult"
  ADD CONSTRAINT "LabResult_organizationId_fkey"
  FOREIGN KEY ("organizationId") REFERENCES "Organization"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

CREATE INDEX IF NOT EXISTS "LabOrder_organizationId_createdAt_idx" ON "LabOrder"("organizationId", "createdAt");
CREATE INDEX IF NOT EXISTS "LabOrder_organizationId_substate_idx" ON "LabOrder"("organizationId", "substate");
CREATE INDEX IF NOT EXISTS "LabResult_organizationId_createdAt_idx" ON "LabResult"("organizationId", "createdAt");
CREATE INDEX IF NOT EXISTS "LabResult_labOrderId_version_idx" ON "LabResult"("labOrderId", "version");
CREATE INDEX IF NOT EXISTS "LabSample_labOrderId_idx" ON "LabSample"("labOrderId");
