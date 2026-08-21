-- Appointments & Encounters hardening
CREATE INDEX IF NOT EXISTS "Appointment_organizationId_startsAt_idx" ON "Appointment"("organizationId", "startsAt");
CREATE INDEX IF NOT EXISTS "Appointment_organizationId_status_idx" ON "Appointment"("organizationId", "status");
CREATE INDEX IF NOT EXISTS "Appointment_organizationId_doctorId_startsAt_idx" ON "Appointment"("organizationId", "doctorId", "startsAt");
CREATE INDEX IF NOT EXISTS "Appointment_organizationId_patientId_startsAt_idx" ON "Appointment"("organizationId", "patientId", "startsAt");

CREATE INDEX IF NOT EXISTS "Encounter_organizationId_startedAt_idx" ON "Encounter"("organizationId", "startedAt");
CREATE INDEX IF NOT EXISTS "Encounter_organizationId_status_idx" ON "Encounter"("organizationId", "status");
CREATE INDEX IF NOT EXISTS "Encounter_organizationId_patientId_idx" ON "Encounter"("organizationId", "patientId");

-- Null-out any timeline encounter ids that do not point at a real encounter
UPDATE "PatientTimelineEvent" t
SET "encounterId" = NULL
WHERE t."encounterId" IS NOT NULL
  AND NOT EXISTS (SELECT 1 FROM "Encounter" e WHERE e."id" = t."encounterId");

ALTER TABLE "PatientTimelineEvent"
  ADD CONSTRAINT "PatientTimelineEvent_encounterId_fkey"
  FOREIGN KEY ("encounterId") REFERENCES "Encounter"("id") ON DELETE SET NULL ON UPDATE CASCADE;

CREATE INDEX IF NOT EXISTS "PatientTimelineEvent_encounterId_idx" ON "PatientTimelineEvent"("encounterId");
