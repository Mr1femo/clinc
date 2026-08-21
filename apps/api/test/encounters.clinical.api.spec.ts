import { INestApplication, ValidationPipe } from "@nestjs/common";
import { NestFactory } from "@nestjs/core";
import cookieParser = require("cookie-parser");
import request from "supertest";
import { AppModule } from "../src/app.module";
import { PrismaClient } from "@prisma/client";
import { computeBmi } from "../src/encounters/vitals.util";

const PASSWORD = "Password123!";

describe("Clinical consultation workspace", () => {
  let app: INestApplication;
  let prisma: PrismaClient;
  let receptionToken: string;
  let doctorAhmed: string;
  let doctorAli: string;
  let adminToken: string;
  let managerToken: string;
  let nurseToken: string;
  let orgBToken: string;
  let patientId: string;
  let departmentId: string;
  let encounterId: string;
  let noteId: string;
  let diagnosisId: string;
  let diagnosisId2: string;
  let symptomId: string;
  let planId: string;
  const stamp = Date.now().toString().slice(-8);
  const phone = `0572${stamp}`.slice(0, 10);

  beforeAll(async () => {
    prisma = new PrismaClient();
    app = await NestFactory.create(AppModule, { logger: false });
    app.setGlobalPrefix("api/v1");
    app.use(cookieParser());
    app.useGlobalPipes(new ValidationPipe({ whitelist: true, transform: true, forbidNonWhitelisted: true }));
    await app.init();
    receptionToken = await login("reception@alnoor.local");
    doctorAhmed = await login("dr.ahmed@alnoor.local");
    doctorAli = await login("dr.ali@alnoor.local");
    adminToken = await login("admin@alnoor.local");
    managerToken = await login("manager@alnoor.local");
    nurseToken = await login("nurse@alnoor.local");
    orgBToken = await login("orgb.user@iso.local").catch(() => "");
    const doctors = await request(app.getHttpServer())
      .get("/api/v1/doctors")
      .set("Authorization", `Bearer ${receptionToken}`)
      .expect(200);
    const ali = doctors.body.find((d: any) => d.email === "dr.ali@alnoor.local") ?? doctors.body[1];
    departmentId = ali.homeClinicId || ali.homeClinic?.id;
    const patient = await request(app.getHttpServer())
      .post("/api/v1/patients")
      .set("Authorization", `Bearer ${receptionToken}`)
      .send({
        fullNameAr: "مريض الاستشارة",
        fullNameEn: `Consult Patient ${stamp}`,
        dateOfBirth: "1988-05-05",
        gender: "FEMALE",
        phone,
        forceCreate: true,
      })
      .expect(201);
    patientId = patient.body.id;
    await request(app.getHttpServer())
      .post(`/api/v1/patients/${patientId}/allergies`)
      .set("Authorization", `Bearer ${doctorAli}`)
      .send({ substance: "Penicillin", severity: "SEVERE" })
      .expect(201);
    await request(app.getHttpServer())
      .post(`/api/v1/patients/${patientId}/conditions`)
      .set("Authorization", `Bearer ${receptionToken}`)
      .send({ nameAr: "سكري مبلغ", nameEn: "Reported diabetes", source: "PATIENT_REPORTED" })
      .expect(201);
    const enc = await request(app.getHttpServer())
      .post("/api/v1/encounters")
      .set("Authorization", `Bearer ${doctorAli}`)
      .send({ patientId, departmentId, walkIn: true, chiefComplaint: "صداع" })
      .expect(201);
    encounterId = enc.body.id;
  }, 60000);

  afterAll(async () => {
    try {
      const patients = await prisma.patient.findMany({ where: { phone: { startsWith: "0572" } } });
      const ids = patients.map((p) => p.id);
      if (ids.length) {
        await prisma.vitalSign.deleteMany({ where: { patientId: { in: ids } } });
        await prisma.patientTimelineEvent.deleteMany({ where: { patientId: { in: ids } } });
        await prisma.clinicalNote.deleteMany({ where: { encounter: { patientId: { in: ids } } } });
        await prisma.diagnosis.deleteMany({ where: { encounter: { patientId: { in: ids } } } });
        await prisma.symptom.deleteMany({ where: { encounter: { patientId: { in: ids } } } });
        await prisma.treatmentPlan.deleteMany({ where: { encounter: { patientId: { in: ids } } } });
        await prisma.encounter.deleteMany({ where: { patientId: { in: ids } } });
        await prisma.appointment.deleteMany({ where: { patientId: { in: ids } } });
        await prisma.patientAllergy.deleteMany({ where: { patientId: { in: ids } } });
        await prisma.chronicCondition.deleteMany({ where: { patientId: { in: ids } } });
        await prisma.patient.deleteMany({ where: { id: { in: ids } } });
      }
    } finally {
      await app.close();
      await prisma.$disconnect();
    }
  });

  async function login(email: string) {
    const res = await request(app.getHttpServer()).post("/api/v1/auth/login").send({ email, password: PASSWORD });
    if (res.status !== 201) throw new Error(`login ${email} ${res.status}`);
    return res.body.accessToken as string;
  }

  it("computes BMI without persisting it", () => {
    expect(computeBmi(70, 170)).toBe(24.2);
    expect(computeBmi(null, 170)).toBeNull();
  });

  it("lets the treating doctor write and blocks another doctor", async () => {
    await request(app.getHttpServer())
      .post(`/api/v1/encounters/${encounterId}/notes`)
      .set("Authorization", `Bearer ${doctorAhmed}`)
      .send({ body: "should fail" })
      .expect(403);
    const note = await request(app.getHttpServer())
      .post(`/api/v1/encounters/${encounterId}/notes`)
      .set("Authorization", `Bearer ${doctorAli}`)
      .send({ body: "Initial SOAP-free note", section: "OTHER" })
      .expect(201);
    noteId = note.body.id;
    expect(note.body.section).toBe("OTHER");
  });

  it("rejects reception clinical writes and redacts encounter GET", async () => {
    await request(app.getHttpServer())
      .post(`/api/v1/encounters/${encounterId}/notes`)
      .set("Authorization", `Bearer ${receptionToken}`)
      .send({ body: "reception note" })
      .expect(403);
    await request(app.getHttpServer())
      .post(`/api/v1/encounters/${encounterId}/vitals`)
      .set("Authorization", `Bearer ${receptionToken}`)
      .send({ systolic: 120, diastolic: 80 })
      .expect(403);
    const asReception = await request(app.getHttpServer())
      .get(`/api/v1/encounters/${encounterId}`)
      .set("Authorization", `Bearer ${receptionToken}`)
      .expect(200);
    expect(asReception.body.notes).toBeUndefined();
    expect(asReception.body.diagnoses).toBeUndefined();
    expect(asReception.body.symptoms).toBeUndefined();
    expect(asReception.body.treatmentPlans).toBeUndefined();
    expect(asReception.body.orders).toBeUndefined();
    expect(asReception.body.vitals).toBeUndefined();
    expect(asReception.body.patient.allergies).toBeUndefined();
    expect(asReception.body.patient.chronicConditions).toBeUndefined();
    expect(asReception.body.patient.currentMeds).toBeUndefined();
    expect(asReception.body.patient.fullNameAr).toBeTruthy();
    expect(asReception.body.patient.mrn).toBeTruthy();
  });

  it("redacts manager and center admin by default", async () => {
    for (const token of [managerToken, adminToken]) {
      const res = await request(app.getHttpServer())
        .get(`/api/v1/encounters/${encounterId}`)
        .set("Authorization", `Bearer ${token}`)
        .expect(200);
      expect(res.body.notes).toBeUndefined();
      expect(res.body.diagnoses).toBeUndefined();
      expect(res.body.vitals).toBeUndefined();
      expect(res.body.patient.allergies).toBeUndefined();
      expect(res.body.patient.chronicConditions).toBeUndefined();
      expect(res.body.patient.currentMeds).toBeUndefined();
    }
  });

  it("isolates organizations", async () => {
    if (!orgBToken) return;
    const encRes = await request(app.getHttpServer())
      .get(`/api/v1/encounters/${encounterId}`)
      .set("Authorization", `Bearer ${orgBToken}`);
    expect([403, 404]).toContain(encRes.status);
    const noteRes = await request(app.getHttpServer())
      .post(`/api/v1/encounters/${encounterId}/notes`)
      .set("Authorization", `Bearer ${orgBToken}`)
      .send({ body: "cross" });
    expect([403, 404]).toContain(noteRes.status);
  });

  it("supports note PATCH, timeline, and audit without body", async () => {
    await request(app.getHttpServer())
      .patch(`/api/v1/encounters/${encounterId}/notes/${noteId}`)
      .set("Authorization", `Bearer ${doctorAli}`)
      .send({ body: "Updated clinical note", section: "ASSESSMENT" })
      .expect(200);
    const created = await prisma.patientTimelineEvent.findFirst({
      where: { encounterId, eventType: "clinical_note.created" },
    });
    const updated = await prisma.patientTimelineEvent.findFirst({
      where: { encounterId, eventType: "clinical_note.updated" },
    });
    expect(created?.encounterId).toBe(encounterId);
    expect(updated?.encounterId).toBe(encounterId);
    const audit = await prisma.auditLog.findFirst({ where: { entityId: noteId, action: "clinical-note.updated" } });
    const json = JSON.stringify(audit?.newJson ?? {});
    expect(json).not.toContain("Updated clinical note");
    expect(audit?.newJson).toMatchObject({ encounterId, noteId });
  });

  it("supports symptoms create/PATCH and timeline", async () => {
    const created = await request(app.getHttpServer())
      .post(`/api/v1/encounters/${encounterId}/symptoms`)
      .set("Authorization", `Bearer ${doctorAli}`)
      .send({ nameAr: "صداع", nameEn: "Headache", notes: "since morning" })
      .expect(201);
    symptomId = created.body.id;
    await request(app.getHttpServer())
      .patch(`/api/v1/encounters/${encounterId}/symptoms/${symptomId}`)
      .set("Authorization", `Bearer ${doctorAli}`)
      .send({ notes: "worsening" })
      .expect(200);
    const event = await prisma.patientTimelineEvent.findFirst({
      where: { encounterId, eventType: "symptom.added" },
    });
    expect(event?.encounterId).toBe(encounterId);
  });

  it("supports diagnoses, primary switching, and audit without names", async () => {
    const first = await request(app.getHttpServer())
      .post(`/api/v1/encounters/${encounterId}/diagnoses`)
      .set("Authorization", `Bearer ${doctorAli}`)
      .send({ nameAr: "صداع توتري", nameEn: "Tension headache", icd10: "G44.2", isPrimary: true })
      .expect(201);
    diagnosisId = first.body.id;
    const second = await request(app.getHttpServer())
      .post(`/api/v1/encounters/${encounterId}/diagnoses`)
      .set("Authorization", `Bearer ${doctorAli}`)
      .send({ nameAr: "شقيقة", nameEn: "Migraine", icd10: "G43.9", isPrimary: true })
      .expect(201);
    diagnosisId2 = second.body.id;
    const list = await request(app.getHttpServer())
      .get(`/api/v1/encounters/${encounterId}`)
      .set("Authorization", `Bearer ${doctorAli}`)
      .expect(200);
    const primary = list.body.diagnoses.filter((d: any) => d.isPrimary);
    expect(primary).toHaveLength(1);
    expect(primary[0].id).toBe(diagnosisId2);
    await request(app.getHttpServer())
      .patch(`/api/v1/encounters/${encounterId}/diagnoses/${diagnosisId}`)
      .set("Authorization", `Bearer ${doctorAli}`)
      .send({ isPrimary: true })
      .expect(200);
    const after = await request(app.getHttpServer())
      .get(`/api/v1/encounters/${encounterId}`)
      .set("Authorization", `Bearer ${doctorAli}`)
      .expect(200);
    expect(after.body.diagnoses.find((d: any) => d.id === diagnosisId).isPrimary).toBe(true);
    expect(after.body.diagnoses.find((d: any) => d.id === diagnosisId2).isPrimary).toBe(false);
    const audit = await prisma.auditLog.findFirst({ where: { entityId: diagnosisId2, action: "diagnosis.added" } });
    const json = JSON.stringify(audit?.newJson ?? {});
    expect(json).not.toContain("Migraine");
    expect(json).not.toContain("شقيقة");
    expect(audit?.newJson).toMatchObject({
      encounterId,
      diagnosisId: diagnosisId2,
      icd10: "G43.9",
      isPrimary: true,
    });
  });

  it("supports treatment plans with follow-up, PATCH, timeline, and audit without body", async () => {
    const created = await request(app.getHttpServer())
      .post(`/api/v1/encounters/${encounterId}/treatment-plans`)
      .set("Authorization", `Bearer ${doctorAli}`)
      .send({ body: "Rest and hydration", followUpOn: "2026-09-01" })
      .expect(201);
    planId = created.body.id;
    expect(String(created.body.followUpOn)).toContain("2026-09-01");
    await request(app.getHttpServer())
      .patch(`/api/v1/encounters/${encounterId}/treatment-plans/${planId}`)
      .set("Authorization", `Bearer ${doctorAli}`)
      .send({ body: "Rest, hydration, follow-up clinic", followUpOn: "2026-09-08" })
      .expect(200);
    const createdEv = await prisma.patientTimelineEvent.findFirst({
      where: { encounterId, eventType: "treatment_plan.created" },
    });
    const updatedEv = await prisma.patientTimelineEvent.findFirst({
      where: { encounterId, eventType: "treatment_plan.updated" },
    });
    expect(createdEv?.encounterId).toBe(encounterId);
    expect(updatedEv?.encounterId).toBe(encounterId);
    const audit = await prisma.auditLog.findFirst({
      where: { entityId: planId, action: "treatment-plan.created" },
    });
    const json = JSON.stringify(audit?.newJson ?? {});
    expect(json).not.toContain("Rest and hydration");
    expect(audit?.newJson).toMatchObject({ encounterId, planId });
  });

  it("records vitals from the encounter, derives patient, validates, and computes BMI", async () => {
    await request(app.getHttpServer())
      .post(`/api/v1/encounters/${encounterId}/vitals`)
      .set("Authorization", `Bearer ${doctorAli}`)
      .send({})
      .expect(400);
    await request(app.getHttpServer())
      .post(`/api/v1/encounters/${encounterId}/vitals`)
      .set("Authorization", `Bearer ${doctorAli}`)
      .send({ systolic: 80, diastolic: 90 })
      .expect(400);
    await request(app.getHttpServer())
      .post(`/api/v1/encounters/${encounterId}/vitals`)
      .set("Authorization", `Bearer ${doctorAli}`)
      .send({ spo2: 101 })
      .expect(400);
    await request(app.getHttpServer())
      .post(`/api/v1/encounters/${encounterId}/vitals`)
      .set("Authorization", `Bearer ${doctorAli}`)
      .send({ temperature: 50 })
      .expect(400);
    const row = await request(app.getHttpServer())
      .post(`/api/v1/encounters/${encounterId}/vitals`)
      .set("Authorization", `Bearer ${doctorAli}`)
      .send({
        systolic: 120,
        diastolic: 80,
        heartRate: 72,
        respiratoryRate: 16,
        temperature: 36.8,
        spo2: 98,
        glucose: 95,
        weightKg: 70,
        heightCm: 170,
      })
      .expect(201);
    expect(row.body.patientId).toBe(patientId);
    expect(row.body.encounterId).toBe(encounterId);
    expect(row.body.bmi).toBe(24.2);
    expect(row.body.weightKg).toBe(70);
    expect(row.body.heightCm).toBe(170);
    expect(row.body.respiratoryRate).toBe(16);
    const stored = await prisma.vitalSign.findFirst({ where: { id: row.body.id } });
    expect((stored as any)?.bmi).toBeUndefined();
    const event = await prisma.patientTimelineEvent.findFirst({
      where: { encounterId, eventType: "vitals.recorded" },
    });
    expect(event?.encounterId).toBe(encounterId);
    const audit = await prisma.auditLog.findFirst({ where: { entityId: row.body.id, action: "vitals.recorded" } });
    const json = JSON.stringify(audit?.newJson ?? {});
    expect(json).not.toContain("120");
    expect(audit?.newJson).toMatchObject({ encounterId, vitalSignId: row.body.id });
    const nurseMismatch = await request(app.getHttpServer())
      .post("/api/v1/nursing/vitals")
      .set("Authorization", `Bearer ${nurseToken}`)
      .send({ patientId: "00000000-0000-0000-0000-000000000001", encounterId, systolic: 118, diastolic: 76 });
    expect([400, 404]).toContain(nurseMismatch.status);
  });

  it("blocks clinical writes after the patient is archived and allows them after restore", async () => {
    await request(app.getHttpServer())
      .post(`/api/v1/patients/${patientId}/archive`)
      .set("Authorization", `Bearer ${receptionToken}`)
      .expect(201);
    await request(app.getHttpServer())
      .post(`/api/v1/encounters/${encounterId}/notes`)
      .set("Authorization", `Bearer ${doctorAli}`)
      .send({ body: "after archive" })
      .expect(400);
    await request(app.getHttpServer())
      .post(`/api/v1/encounters/${encounterId}/vitals`)
      .set("Authorization", `Bearer ${doctorAli}`)
      .send({ heartRate: 80 })
      .expect(400);
    await request(app.getHttpServer())
      .post(`/api/v1/patients/${patientId}/restore`)
      .set("Authorization", `Bearer ${receptionToken}`)
      .expect(201);
    await request(app.getHttpServer())
      .patch(`/api/v1/encounters/${encounterId}`)
      .set("Authorization", `Bearer ${doctorAli}`)
      .send({ chiefComplaint: "صداع مستمر" })
      .expect(200);
  });

  it("makes CLOSED and CANCELLED encounters immutable", async () => {
    await request(app.getHttpServer())
      .post(`/api/v1/encounters/${encounterId}/close`)
      .set("Authorization", `Bearer ${doctorAli}`)
      .expect(201);
    await request(app.getHttpServer())
      .post(`/api/v1/encounters/${encounterId}/notes`)
      .set("Authorization", `Bearer ${doctorAli}`)
      .send({ body: "late" })
      .expect(400);
    await request(app.getHttpServer())
      .patch(`/api/v1/encounters/${encounterId}/notes/${noteId}`)
      .set("Authorization", `Bearer ${doctorAli}`)
      .send({ body: "late patch" })
      .expect(400);
    await request(app.getHttpServer())
      .post(`/api/v1/encounters/${encounterId}/vitals`)
      .set("Authorization", `Bearer ${doctorAli}`)
      .send({ heartRate: 70 })
      .expect(400);
    const cancelled = await request(app.getHttpServer())
      .post("/api/v1/encounters")
      .set("Authorization", `Bearer ${doctorAli}`)
      .send({ patientId, departmentId, walkIn: true })
      .expect(201);
    await request(app.getHttpServer())
      .post(`/api/v1/encounters/${cancelled.body.id}/cancel`)
      .set("Authorization", `Bearer ${doctorAli}`)
      .expect(201);
    await request(app.getHttpServer())
      .post(`/api/v1/encounters/${cancelled.body.id}/symptoms`)
      .set("Authorization", `Bearer ${doctorAli}`)
      .send({ nameAr: "لا", nameEn: "no" })
      .expect(400);
    const cancelEvent = await prisma.patientTimelineEvent.findFirst({
      where: { encounterId: cancelled.body.id, eventType: "encounter.cancelled" },
    });
    expect(cancelEvent?.encounterId).toBe(cancelled.body.id);
  });

  it("filters this-visit timeline by encounterId", async () => {
    const events = await request(app.getHttpServer())
      .get(`/api/v1/patients/${patientId}/timeline?encounterId=${encounterId}`)
      .set("Authorization", `Bearer ${doctorAli}`)
      .expect(200);
    expect(events.body.length).toBeGreaterThan(0);
    expect(events.body.every((e: any) => e.encounterId === encounterId)).toBe(true);
    const types = new Set(events.body.map((e: any) => e.eventType));
    expect(types.has("encounter.started")).toBe(true);
    expect(types.has("encounter.closed")).toBe(true);
    expect(types.has("clinical_note.created")).toBe(true);
    expect(types.has("clinical_note.updated")).toBe(true);
    expect(types.has("symptom.added")).toBe(true);
    expect(types.has("diagnosis.added")).toBe(true);
    expect(types.has("treatment_plan.created")).toBe(true);
    expect(types.has("treatment_plan.updated")).toBe(true);
    expect(types.has("vitals.recorded")).toBe(true);
  });
});
