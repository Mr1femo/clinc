import { INestApplication, ValidationPipe } from "@nestjs/common";
import { NestFactory } from "@nestjs/core";
import cookieParser = require("cookie-parser");
import request from "supertest";
import { AppModule } from "../src/app.module";
import { PrismaClient } from "@prisma/client";
import * as bcrypt from "bcryptjs";

const PASSWORD = "Password123!";

describe("Patient module API", () => {
  let app: INestApplication;
  let prisma: PrismaClient;
  let receptionToken: string;
  let doctorToken: string;
  let orgBToken: string;
  let createdId: string;
  const stamp = Date.now().toString().slice(-8);
  const phone = `0599${stamp}`.slice(0, 10);

  beforeAll(async () => {
    prisma = new PrismaClient();
    app = await NestFactory.create(AppModule, { logger: false });
    app.setGlobalPrefix("api/v1");
    app.use(cookieParser());
    app.useGlobalPipes(new ValidationPipe({ whitelist: true, transform: true, forbidNonWhitelisted: true }));
    await app.init();

    receptionToken = await login("reception@alnoor.local");
    doctorToken = await login("dr.ahmed@alnoor.local");
    orgBToken = await provisionOrgB();
  }, 60000);

  afterAll(async () => {
    try {
      await prisma.patient.deleteMany({ where: { OR: [{ phone: { startsWith: "0599" } }, { phone: { startsWith: "0588" } }] } });
      const iso = await prisma.organization.findFirst({ where: { nameEn: "Isolation Center" } });
      if (iso) {
        await prisma.session.deleteMany({ where: { user: { organizationId: iso.id } } });
        await prisma.auditLog.deleteMany({ where: { organizationId: iso.id } });
        await prisma.notification.deleteMany({ where: { organizationId: iso.id } });
        await prisma.numberSequence.deleteMany({ where: { organizationId: iso.id } });
        await prisma.userRole.deleteMany({ where: { organizationId: iso.id } });
        await prisma.user.deleteMany({ where: { organizationId: iso.id } });
        await prisma.role.deleteMany({ where: { organizationId: iso.id } });
        await prisma.auditLog.deleteMany({ where: { organizationId: iso.id } });
        await prisma.organization.delete({ where: { id: iso.id } });
      }
    } finally {
      await app.close();
      await prisma.$disconnect();
    }
  });

  async function login(email: string) {
    const res = await request(app.getHttpServer())
      .post("/api/v1/auth/login")
      .send({ email, password: PASSWORD })
      .expect(201);
    return res.body.accessToken as string;
  }

  async function provisionOrgB() {
    const leftover = await prisma.user.findUnique({ where: { email: "orgb.user@iso.local" } });
    if (leftover) return login("orgb.user@iso.local");
    const perm = await prisma.permission.findUnique({ where: { key: "patient:read" } });
    const org = await prisma.organization.create({
      data: { nameAr: "مركز عزل", nameEn: "Isolation Center" },
    });
    const role = await prisma.role.create({
      data: {
        organizationId: org.id,
        key: "RECEPTIONIST",
        nameAr: "استقبال",
        nameEn: "Reception",
        permissions: perm ? { create: { permissionId: perm.id } } : undefined,
      },
    });
    const user = await prisma.user.create({
      data: {
        organizationId: org.id,
        email: "orgb.user@iso.local",
        passwordHash: await bcrypt.hash(PASSWORD, 8),
        fullNameAr: "مستخدم ب",
        fullNameEn: "Org B User",
        userRoles: { create: { roleId: role.id, organizationId: org.id } },
      },
    });
    void user;
    const res = await request(app.getHttpServer())
      .post("/api/v1/auth/login")
      .send({ email: "orgb.user@iso.local", password: PASSWORD });
    return res.body.accessToken as string;
  }

  it("rejects unauthenticated access", async () => {
    await request(app.getHttpServer()).get("/api/v1/patients").expect(401);
  });

  it("creates a patient with MRN, org, and audit", async () => {
    const res = await request(app.getHttpServer())
      .post("/api/v1/patients")
      .set("Authorization", `Bearer ${receptionToken}`)
      .send({
        fullNameAr: "اختبار المريض",
        fullNameEn: `Test Patient ${stamp}`,
        dateOfBirth: "1990-05-01",
        gender: "MALE",
        phone,
        email: `test.${stamp}@alnoor.local`,
      })
      .expect(201);
    createdId = res.body.id;
    expect(res.body.patientNumber || res.body.mrn).toMatch(/^MRN-\d{4}-\d{4}$/);
    expect(res.body.status).toBe("ACTIVE");
    const audit = await prisma.auditLog.findFirst({
      where: { entityId: createdId, action: "patient.created" },
    });
    expect(audit).toBeTruthy();
    const json = JSON.stringify(audit?.newJson ?? {});
    expect(json).not.toContain(`Test Patient ${stamp}`);
    expect(json).not.toContain(phone);
    expect(audit?.newJson).toMatchObject({ mrn: expect.any(String), status: "ACTIVE" });
  });

  it("detects duplicates and does not merge", async () => {
    const res = await request(app.getHttpServer())
      .post("/api/v1/patients")
      .set("Authorization", `Bearer ${receptionToken}`)
      .send({
        fullNameAr: "اختبار المريض",
        fullNameEn: `Test Patient ${stamp}`,
        dateOfBirth: "1990-05-01",
        gender: "MALE",
        phone,
      })
      .expect(409);
    const payload = res.body.message?.code ? res.body.message : res.body;
    expect(payload.code || res.body.code).toBe("POSSIBLE_DUPLICATE");
    const check = await request(app.getHttpServer())
      .post("/api/v1/patients/duplicates")
      .set("Authorization", `Bearer ${receptionToken}`)
      .send({
        fullNameAr: "اختبار المريض",
        fullNameEn: `Test Patient ${stamp}`,
        dateOfBirth: "1990-05-01",
        phone,
      })
      .expect(201);
    expect(check.body.possibleDuplicate).toBe(true);
  });

  it("allows force create after warning", async () => {
    const res = await request(app.getHttpServer())
      .post("/api/v1/patients")
      .set("Authorization", `Bearer ${receptionToken}`)
      .send({
        fullNameAr: "اختبار المريض",
        fullNameEn: `Test Patient ${stamp}`,
        dateOfBirth: "1990-05-01",
        gender: "MALE",
        phone,
        forceCreate: true,
      })
      .expect(201);
    expect(res.body.id).not.toBe(createdId);
  });

  it("denies organization B access to organization A patient", async () => {
    await request(app.getHttpServer())
      .get(`/api/v1/patients/${createdId}`)
      .set("Authorization", `Bearer ${orgBToken}`)
      .expect(404);
  });

  it("returns 404 for unknown ids", async () => {
    await request(app.getHttpServer())
      .get("/api/v1/patients/00000000-0000-0000-0000-000000000000")
      .set("Authorization", `Bearer ${receptionToken}`)
      .expect(404);
  });

  it("searches by MRN, name, and phone with pagination", async () => {
    const byPhone = await request(app.getHttpServer())
      .get(`/api/v1/patients?q=${phone}&page=1&pageSize=5`)
      .set("Authorization", `Bearer ${receptionToken}`)
      .expect(200);
    expect(byPhone.body.items.length).toBeGreaterThan(0);
    expect(byPhone.body.total).toBeGreaterThan(0);
    const mrn = byPhone.body.items[0].patientNumber;
    const byMrn = await request(app.getHttpServer())
      .get(`/api/v1/patients?q=${mrn}`)
      .set("Authorization", `Bearer ${receptionToken}`)
      .expect(200);
    expect(byMrn.body.items.some((p: any) => p.patientNumber === mrn)).toBe(true);
    const byName = await request(app.getHttpServer())
      .get(`/api/v1/patients?q=Test%20Patient%20${stamp}`)
      .set("Authorization", `Bearer ${receptionToken}`)
      .expect(200);
    expect(byName.body.items.length).toBeGreaterThan(0);
  });

  it("archives a patient and hides them from the default list", async () => {
    await request(app.getHttpServer())
      .post(`/api/v1/patients/${createdId}/archive`)
      .set("Authorization", `Bearer ${receptionToken}`)
      .expect(201);
    const row = await prisma.patient.findUnique({ where: { id: createdId } });
    expect(row?.status).toBe("ARCHIVED");
    const list = await request(app.getHttpServer())
      .get(`/api/v1/patients?q=${phone}`)
      .set("Authorization", `Bearer ${receptionToken}`)
      .expect(200);
    expect(list.body.items.some((p: any) => p.id === createdId)).toBe(false);
    const archived = await request(app.getHttpServer())
      .get(`/api/v1/patients?q=${phone}&status=ARCHIVED`)
      .set("Authorization", `Bearer ${receptionToken}`)
      .expect(200);
    expect(archived.body.items.some((p: any) => p.id === createdId)).toBe(true);
    const audit = await prisma.auditLog.findFirst({
      where: { entityId: createdId, action: "patient.archived" },
    });
    expect(audit).toBeTruthy();
  });

  it("lets a doctor add an allergy and records audit", async () => {
    await request(app.getHttpServer())
      .post(`/api/v1/patients/${createdId}/restore`)
      .set("Authorization", `Bearer ${receptionToken}`)
      .expect(201);
    const res = await request(app.getHttpServer())
      .post(`/api/v1/patients/${createdId}/allergies`)
      .set("Authorization", `Bearer ${doctorToken}`)
      .send({ substance: "Latex", severity: "SEVERE", reaction: "Anaphylaxis" })
      .expect(201);
    expect(res.body.patientId).toBe(createdId);
    const profile = await request(app.getHttpServer())
      .get(`/api/v1/patients/${createdId}`)
      .set("Authorization", `Bearer ${doctorToken}`)
      .expect(200);
    expect(profile.body.allergies.some((a: any) => a.substance === "Latex" && a.status === "ACTIVE")).toBe(true);
    const audit = await prisma.auditLog.findFirst({
      where: { entityId: res.body.id, action: "allergy.added" },
    });
    expect(audit).toBeTruthy();
    const json = JSON.stringify(audit?.newJson ?? {});
    expect(json).not.toContain("Latex");
    expect(json).not.toContain("Anaphylaxis");
    expect(audit?.newJson).toMatchObject({ allergyId: res.body.id, patientId: createdId, severity: "SEVERE" });
  });

  it("records PHI-free medication and previous-doctor audits", async () => {
    const med = await request(app.getHttpServer())
      .post(`/api/v1/patients/${createdId}/medications`)
      .set("Authorization", `Bearer ${doctorToken}`)
      .send({ name: "SecretMedXYZ", dosage: "10mg", frequency: "QD" })
      .expect(201);
    const medAudit = await prisma.auditLog.findFirst({
      where: { entityId: med.body.id, action: "medication.added" },
    });
    expect(JSON.stringify(medAudit?.newJson ?? {})).not.toContain("SecretMedXYZ");
    expect(JSON.stringify(medAudit?.newJson ?? {})).not.toContain("10mg");
    expect(medAudit?.newJson).toMatchObject({ medicationId: med.body.id, patientId: createdId });

    const prev = await request(app.getHttpServer())
      .post(`/api/v1/patients/${createdId}/previous-doctors`)
      .set("Authorization", `Bearer ${receptionToken}`)
      .send({ kind: "EXTERNAL", name: "Dr Hidden Name", specialty: "Cardio", clinicName: "Hidden Clinic" })
      .expect(201);
    const prevAudit = await prisma.auditLog.findFirst({
      where: { entityId: prev.body.id, action: "previous_doctor.added" },
    });
    expect(JSON.stringify(prevAudit?.newJson ?? {})).not.toContain("Hidden Name");
    expect(JSON.stringify(prevAudit?.newJson ?? {})).not.toContain("Hidden Clinic");
    expect(prevAudit?.newJson).toMatchObject({ previousDoctorId: prev.body.id, patientId: createdId, kind: "EXTERNAL" });
  });

  it("blocks receptionists from adding allergies", async () => {
    await request(app.getHttpServer())
      .post(`/api/v1/patients/${createdId}/allergies`)
      .set("Authorization", `Bearer ${receptionToken}`)
      .send({ substance: "Aspirin", severity: "MILD" })
      .expect(403);
  });

  it("rejects invalid payloads", async () => {
    await request(app.getHttpServer())
      .post("/api/v1/patients")
      .set("Authorization", `Bearer ${receptionToken}`)
      .send({ fullNameAr: "أ", phone: "1" })
      .expect(400);
  });

  it("lets receptionists add patient-reported conditions but not clinical allergies", async () => {
    const res = await request(app.getHttpServer())
      .post(`/api/v1/patients/${createdId}/conditions`)
      .set("Authorization", `Bearer ${receptionToken}`)
      .send({ nameAr: "ضغط دم مرتفع" })
      .expect(201);
    expect(res.body.source).toBe("PATIENT_REPORTED");
    await request(app.getHttpServer())
      .post(`/api/v1/patients/${createdId}/allergies`)
      .set("Authorization", `Bearer ${receptionToken}`)
      .send({ substance: "Aspirin", severity: "MILD" })
      .expect(403);
  });

  it("stores companion, previous doctor, and optional English name", async () => {
    const uniquePhone = `0588${stamp}`.slice(0, 10);
    const res = await request(app.getHttpServer())
      .post("/api/v1/patients")
      .set("Authorization", `Bearer ${receptionToken}`)
      .send({
        fullNameAr: "مريض بلا إنجليزي",
        dateOfBirth: "1988-03-12",
        gender: "FEMALE",
        phone: uniquePhone,
        emergencyContacts: [
          { name: "أحمد", relationship: "أخ", phone: "0501112233", contactType: "COMPANION" },
        ],
        reportedConditions: [{ nameAr: "ربو" }],
        previousDoctors: [
          {
            kind: "EXTERNAL",
            name: "د. خالد",
            specialty: "باطنة",
            clinicName: "عيادة السلام",
            lastVisitOn: "2025-01-10",
            notes: "تحويل",
          },
        ],
      })
      .expect(201);
    expect(res.body.fullNameEn).toBe("مريض بلا إنجليزي");
    const profile = await request(app.getHttpServer())
      .get(`/api/v1/patients/${res.body.id}`)
      .set("Authorization", `Bearer ${receptionToken}`)
      .expect(200);
    expect(profile.body.emergencyContacts[0].contactType).toBe("COMPANION");
    expect(profile.body.chronicConditions.some((c: any) => c.source === "PATIENT_REPORTED")).toBe(true);
    expect(profile.body.previousDoctors[0].name).toBe("د. خالد");
  });
});
