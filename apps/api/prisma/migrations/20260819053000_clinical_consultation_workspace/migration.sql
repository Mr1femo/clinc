-- Clinical Consultation Workspace (additive)

CREATE TYPE "ClinicalNoteSection" AS ENUM ('SUBJECTIVE', 'OBJECTIVE', 'ASSESSMENT', 'PLAN', 'OTHER');

ALTER TABLE "ClinicalNote"
  ADD COLUMN IF NOT EXISTS "section" "ClinicalNoteSection" NOT NULL DEFAULT 'OTHER';

CREATE INDEX IF NOT EXISTS "ClinicalNote_encounterId_idx" ON "ClinicalNote"("encounterId");

ALTER TABLE "Diagnosis"
  ADD COLUMN IF NOT EXISTS "updatedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP;

CREATE INDEX IF NOT EXISTS "Diagnosis_encounterId_idx" ON "Diagnosis"("encounterId");

ALTER TABLE "Symptom"
  ADD COLUMN IF NOT EXISTS "updatedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP;

CREATE INDEX IF NOT EXISTS "Symptom_encounterId_idx" ON "Symptom"("encounterId");

ALTER TABLE "TreatmentPlan"
  ADD COLUMN IF NOT EXISTS "followUpOn" DATE,
  ADD COLUMN IF NOT EXISTS "updatedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  ADD COLUMN IF NOT EXISTS "updatedById" TEXT;

CREATE INDEX IF NOT EXISTS "TreatmentPlan_encounterId_idx" ON "TreatmentPlan"("encounterId");

ALTER TABLE "TreatmentPlan"
  ADD CONSTRAINT "TreatmentPlan_updatedById_fkey"
  FOREIGN KEY ("updatedById") REFERENCES "User"("id") ON DELETE SET NULL ON UPDATE CASCADE;

ALTER TABLE "VitalSign"
  ADD COLUMN IF NOT EXISTS "respiratoryRate" INTEGER,
  ADD COLUMN IF NOT EXISTS "heightCm" DECIMAL(5,1);

CREATE INDEX IF NOT EXISTS "VitalSign_encounterId_idx" ON "VitalSign"("encounterId");
CREATE INDEX IF NOT EXISTS "VitalSign_patientId_recordedAt_idx" ON "VitalSign"("patientId", "recordedAt");
