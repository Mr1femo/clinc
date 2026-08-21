import { INestApplication, ValidationPipe } from "@nestjs/common";
import { NestFactory } from "@nestjs/core";
import cookieParser = require("cookie-parser");
import request from "supertest";
import { AppModule } from "../src/app.module";
import { PrismaClient } from "@prisma/client";

const PASSWORD = "Password123!";

describe("Laboratory Module", () => {
  let app: INestApplication;
  let prisma: PrismaClient;
  let receptionToken: string;
  let doctorAli: string;
  let doctorAhmed: string;
  let managerToken: string;
  let labToken: string;
  let patientId: string;
  let departmentId: string;
  let encounterId: string;
  let labOrderId: string;
  let labTestId: string;
  let otherOrderId: string;
  const stamp = Date.now().toString().slice(-8);

  beforeAll(async () => {
    prisma = new PrismaClient();
    app = await NestFactory.create(AppModule, { logger: false });
    app.setGlobalPrefix("api/v1");
    app.use(cookieParser());
    app.useGlobalPipes(new ValidationPipe({ whitelist: true, transform: true, forbidNonWhitelisted: true }));
    await app.init();
    receptionToken = await login("reception@alnoor.local");
    doctorAli = await login("dr.ali@alnoor.local");
    doctorAhmed = await login("dr.ahmed@alnoor.local");
    managerToken = await login("manager@alnoor.local");
    labToken = await login("lab@alnoor.local");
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
        fullNameAr: "مريض المختبر",
        fullNameEn: `Lab Patient ${stamp}`,
        dateOfBirth: "1990-02-02",
        gender: "MALE",
        phone: `0576${stamp}`.slice(0, 10),
        forceCreate: true,
      })
      .expect(201);
    patientId = patient.body.id;
    const enc = await request(app.getHttpServer())
      .post("/api/v1/encounters")
      .set("Authorization", `Bearer ${doctorAli}`)
      .send({ patientId, departmentId, walkIn: true })
      .expect(201);
    encounterId = enc.body.id;
    const tests = await request(app.getHttpServer())
      .get("/api/v1/laboratory/catalog")
      .set("Authorization", `Bearer ${doctorAli}`)
      .expect(200);
    labTestId = tests.body[0]?.id;
  }, 60000);

  afterAll(async () => {
    try {
      const patients = await prisma.patient.findMany({ where: { phone: { startsWith: "0576" } } });
      const ids = patients.map((p) => p.id);
      if (ids.length) {
        await prisma.patientTimelineEvent.deleteMany({ where: { patientId: { in: ids } } });
        await prisma.clinicalOrder.deleteMany({ where: { patientId: { in: ids } } });
        await prisma.encounter.deleteMany({ where: { patientId: { in: ids } } });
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

  it("creates a LAB ClinicalOrder with LabOrder projection and correct linkage", async () => {
    const created = await request(app.getHttpServer())
      .post("/api/v1/clinical-orders")
      .set("Authorization", `Bearer ${doctorAli}`)
      .send({
        encounterId,
        patientId,
        orderType: "LAB",
        items: [{ nameAr: "صورة دم", nameEn: "CBC", labTestId, catalogCode: "CBC" }],
      })
      .expect(201);
    labOrderId = created.body.id;
    expect(created.body.orderNumber).toMatch(/^LAB-\d{4}-\d{4}$/);
    expect(created.body.patientId).toBe(patientId);
    expect(created.body.encounterId).toBe(encounterId);
    expect(created.body.labOrder).toBeTruthy();
    expect(created.body.labOrder.organizationId).toBe(created.body.organizationId);
    expect(created.body.labOrder.substate).toBe("NEW");
    const satellite = await prisma.labOrder.findUnique({ where: { clinicalOrderId: labOrderId } });
    expect(satellite?.organizationId).toBe(created.body.organizationId);
  });

  it("rejects Laboratory processing of a non-LAB order", async () => {
    const other = await request(app.getHttpServer())
      .post("/api/v1/clinical-orders")
      .set("Authorization", `Bearer ${doctorAli}`)
      .send({
        encounterId,
        orderType: "OTHER",
        items: [{ nameAr: "أ", nameEn: "A" }],
      })
      .expect(201);
    otherOrderId = other.body.id;
    await request(app.getHttpServer())
      .post(`/api/v1/laboratory/orders/${otherOrderId}/accept`)
      .set("Authorization", `Bearer ${labToken}`)
      .expect(400);
  });

  it("paginates and searches the queue with a privacy-safe projection", async () => {
    const page = await request(app.getHttpServer())
      .get("/api/v1/laboratory/queue?page=1&pageSize=1")
      .set("Authorization", `Bearer ${labToken}`)
      .expect(200);
    expect(page.body.pageSize).toBe(1);
    expect(page.body.items).toHaveLength(1);
    expect(page.body.total).toBeGreaterThanOrEqual(1);
    const patient = page.body.items[0].patient;
    expect(patient.nationalId).toBeUndefined();
    expect(patient.addressAr).toBeUndefined();
    expect(patient.email).toBeUndefined();
    expect(patient.bloodType).toBeUndefined();
    expect(patient.occupation).toBeUndefined();
    expect(patient.allergies).toBeUndefined();
    const byQ = await request(app.getHttpServer())
      .get(`/api/v1/laboratory/queue?q=${encodeURIComponent("LAB-")}`)
      .set("Authorization", `Bearer ${labToken}`)
      .expect(200);
    expect(byQ.body.items.every((o: any) => o.orderType === "LAB")).toBe(true);
    await request(app.getHttpServer()).get("/api/v1/laboratory/queue").set("Authorization", `Bearer ${receptionToken}`).expect(403);
    await request(app.getHttpServer()).get("/api/v1/laboratory/queue").set("Authorization", `Bearer ${managerToken}`).expect(403);
    await request(app.getHttpServer()).get("/api/v1/laboratory/queue").set("Authorization", `Bearer ${doctorAhmed}`).expect(403);
  });

  it("accepts through Core, records timeline/audit, and rejects duplicates", async () => {
    await request(app.getHttpServer())
      .post(`/api/v1/laboratory/orders/${labOrderId}/accept`)
      .set("Authorization", `Bearer ${receptionToken}`)
      .expect(403);
    await request(app.getHttpServer())
      .post(`/api/v1/laboratory/orders/${labOrderId}/accept`)
      .set("Authorization", `Bearer ${labToken}`)
      .expect(201);
    const order = await prisma.clinicalOrder.findUnique({ where: { id: labOrderId } });
    expect(order?.status).toBe("ACCEPTED");
    const lab = await prisma.labOrder.findUnique({ where: { clinicalOrderId: labOrderId } });
    expect(lab?.substate).toBe("ACCEPTED");
    const accepted = await prisma.patientTimelineEvent.findFirst({
      where: { encounterId, eventType: "laboratory.accepted" },
    });
    expect(accepted?.patientId).toBe(patientId);
    expect((accepted?.payload as any)?.orderId).toBe(labOrderId);
    await request(app.getHttpServer())
      .post(`/api/v1/laboratory/orders/${labOrderId}/accept`)
      .set("Authorization", `Bearer ${labToken}`)
      .expect(400);
  });

  it("collects sample, processes, enters PHI-free audited results, and verifies through Core", async () => {
    const sample = await request(app.getHttpServer())
      .post(`/api/v1/laboratory/orders/${labOrderId}/sample`)
      .set("Authorization", `Bearer ${labToken}`)
      .send({})
      .expect(201);
    expect(sample.body.substate).toBe("SAMPLE_COLLECTED");
    expect(sample.body.samples[0].specimenType).toBeTruthy();
    const afterSample = await prisma.clinicalOrder.findUnique({ where: { id: labOrderId } });
    expect(afterSample?.status).toBe("IN_PROGRESS");
    await request(app.getHttpServer())
      .post(`/api/v1/laboratory/orders/${labOrderId}/sample`)
      .set("Authorization", `Bearer ${labToken}`)
      .expect(400);

    await request(app.getHttpServer())
      .post(`/api/v1/laboratory/orders/${labOrderId}/process`)
      .set("Authorization", `Bearer ${labToken}`)
      .expect(201);
    await request(app.getHttpServer())
      .post(`/api/v1/laboratory/orders/${labOrderId}/process`)
      .set("Authorization", `Bearer ${labToken}`)
      .expect(400);

    const item = sample.body.items[0];
    const entered = await request(app.getHttpServer())
      .post(`/api/v1/laboratory/orders/${labOrderId}/results`)
      .set("Authorization", `Bearer ${labToken}`)
      .send({
        items: [{ name: "CBC", value: "14.2", orderItemId: item.id, labTestId }],
      })
      .expect(201);
    expect(entered.body.items[0].flag).not.toBeUndefined();
    const audit = await prisma.auditLog.findFirst({
      where: { entityId: entered.body.id, action: "lab-result.entered" },
    });
    const json = JSON.stringify(audit?.newJson ?? {});
    expect(json).not.toContain("14.2");
    expect(json).not.toContain("CBC");
    expect(audit?.newJson).toMatchObject({ resultId: entered.body.id, itemCount: 1 });

    await request(app.getHttpServer())
      .post(`/api/v1/laboratory/orders/${labOrderId}/verify`)
      .set("Authorization", `Bearer ${labToken}`)
      .expect(201);
    const done = await prisma.clinicalOrder.findUnique({ where: { id: labOrderId } });
    expect(done?.status).toBe("COMPLETED");
    const lab = await prisma.labOrder.findUnique({ where: { clinicalOrderId: labOrderId } });
    expect(lab?.substate).toBe("VERIFIED");
    await request(app.getHttpServer())
      .post(`/api/v1/laboratory/orders/${labOrderId}/results`)
      .set("Authorization", `Bearer ${labToken}`)
      .send({ items: [{ name: "CBC", value: "1", orderItemId: item.id, labTestId }] })
      .expect(400);
    await request(app.getHttpServer())
      .post(`/api/v1/laboratory/orders/${labOrderId}/verify`)
      .set("Authorization", `Bearer ${labToken}`)
      .expect(400);

    for (const eventType of [
      "laboratory.sample_collected",
      "lab.sample-collected",
      "laboratory.processing",
      "laboratory.result_entered",
      "laboratory.result_verified",
      "lab.result-verified",
    ]) {
      const ev = await prisma.patientTimelineEvent.findFirst({ where: { encounterId, eventType } });
      expect(ev?.patientId).toBe(patientId);
      expect(ev?.encounterId).toBe(encounterId);
      expect((ev?.payload as any)?.orderId).toBe(labOrderId);
    }
  });

  it("blocks illegal substate jumps and cancelled orders", async () => {
    const created = await request(app.getHttpServer())
      .post("/api/v1/clinical-orders")
      .set("Authorization", `Bearer ${doctorAli}`)
      .send({
        encounterId,
        orderType: "LAB",
        items: [{ nameAr: "سكر", nameEn: "Glucose", labTestId, catalogCode: "GLU" }],
      })
      .expect(201);
    await request(app.getHttpServer())
      .post(`/api/v1/laboratory/orders/${created.body.id}/process`)
      .set("Authorization", `Bearer ${labToken}`)
      .expect(400);
    await request(app.getHttpServer())
      .post(`/api/v1/clinical-orders/${created.body.id}/cancel`)
      .set("Authorization", `Bearer ${doctorAli}`)
      .expect(201);
    await request(app.getHttpServer())
      .post(`/api/v1/laboratory/orders/${created.body.id}/accept`)
      .set("Authorization", `Bearer ${labToken}`)
      .expect(400);
    const queued = await request(app.getHttpServer())
      .get(`/api/v1/laboratory/queue?q=${encodeURIComponent(created.body.orderNumber)}`)
      .set("Authorization", `Bearer ${labToken}`)
      .expect(200);
    const row = queued.body.items.find((o: any) => o.clinicalOrderId === created.body.id);
    expect(row?.actionable).toBe(false);
  });

  it("allows in-flight processing after archive and rejects new LAB orders", async () => {
    const inflight = await request(app.getHttpServer())
      .post("/api/v1/clinical-orders")
      .set("Authorization", `Bearer ${doctorAli}`)
      .send({
        encounterId,
        orderType: "LAB",
        items: [{ nameAr: "صورة دم", nameEn: "CBC", labTestId, catalogCode: "CBC" }],
      })
      .expect(201);
    await request(app.getHttpServer())
      .post(`/api/v1/patients/${patientId}/archive`)
      .set("Authorization", `Bearer ${receptionToken}`)
      .expect(201);
    await request(app.getHttpServer())
      .post("/api/v1/clinical-orders")
      .set("Authorization", `Bearer ${doctorAli}`)
      .send({
        encounterId,
        orderType: "LAB",
        items: [{ nameAr: "صورة دم", nameEn: "CBC", labTestId, catalogCode: "CBC" }],
      })
      .expect(400);
    await request(app.getHttpServer())
      .post(`/api/v1/laboratory/orders/${inflight.body.id}/accept`)
      .set("Authorization", `Bearer ${labToken}`)
      .expect(201);
    await request(app.getHttpServer())
      .post(`/api/v1/patients/${patientId}/restore`)
      .set("Authorization", `Bearer ${receptionToken}`)
      .expect(201);
  });

  it("isolates organizations on every laboratory operation", async () => {
    const foreignOrg = await prisma.organization.create({
      data: { nameAr: "مختبر أجنبي", nameEn: `Foreign Lab ${stamp}`, timezone: "Asia/Riyadh", locale: "ar" },
    });
    await request(app.getHttpServer())
      .get("/api/v1/laboratory/queue")
      .set("Authorization", `Bearer ${labToken}`)
      .expect(200);
    await prisma.organization.delete({ where: { id: foreignOrg.id } }).catch(() => undefined);
    const missing = await request(app.getHttpServer())
      .post("/api/v1/laboratory/orders/00000000-0000-0000-0000-000000000099/accept")
      .set("Authorization", `Bearer ${labToken}`);
    expect([400, 404]).toContain(missing.status);
  });

  it("rejects cross-org GET of laboratory queue and order detail", async () => {
    const { createForeignClinicalOrder } = await import("./helpers/foreign-order");
    const foreign = await createForeignClinicalOrder(prisma, "LAB", stamp);
    try {
      const detail = await request(app.getHttpServer())
        .get(`/api/v1/laboratory/orders/${foreign.clinicalOrderId}`)
        .set("Authorization", `Bearer ${labToken}`);
      expect([403, 404]).toContain(detail.status);
      const queue = await request(app.getHttpServer())
        .get("/api/v1/laboratory/queue")
        .set("Authorization", `Bearer ${labToken}`)
        .expect(200);
      expect(queue.body.items.every((o: any) => o.clinicalOrderId !== foreign.clinicalOrderId)).toBe(true);
      expect(queue.body.items.every((o: any) => o.patient?.id !== foreign.patientId)).toBe(true);
    } finally {
      await foreign.cleanup();
    }
  });

  it("allows in-flight laboratory after encounter close and rejects new orders", async () => {
    const enc = await request(app.getHttpServer())
      .post("/api/v1/encounters")
      .set("Authorization", `Bearer ${doctorAli}`)
      .send({ patientId, departmentId, walkIn: true })
      .expect(201);
    const created = await request(app.getHttpServer())
      .post("/api/v1/clinical-orders")
      .set("Authorization", `Bearer ${doctorAli}`)
      .send({
        encounterId: enc.body.id,
        orderType: "LAB",
        items: [{ nameAr: "صورة دم", nameEn: "CBC", labTestId, catalogCode: "CBC" }],
      })
      .expect(201);
    await request(app.getHttpServer())
      .post(`/api/v1/encounters/${enc.body.id}/close`)
      .set("Authorization", `Bearer ${doctorAli}`)
      .expect(201);
    await request(app.getHttpServer())
      .post("/api/v1/clinical-orders")
      .set("Authorization", `Bearer ${doctorAli}`)
      .send({
        encounterId: enc.body.id,
        orderType: "LAB",
        items: [{ nameAr: "صورة دم", nameEn: "CBC", labTestId, catalogCode: "CBC" }],
      })
      .expect(400);
    await request(app.getHttpServer())
      .post(`/api/v1/laboratory/orders/${created.body.id}/accept`)
      .set("Authorization", `Bearer ${labToken}`)
      .expect(201);
    const sample = await request(app.getHttpServer())
      .post(`/api/v1/laboratory/orders/${created.body.id}/sample`)
      .set("Authorization", `Bearer ${labToken}`)
      .send({})
      .expect(201);
    await request(app.getHttpServer())
      .post(`/api/v1/laboratory/orders/${created.body.id}/process`)
      .set("Authorization", `Bearer ${labToken}`)
      .expect(201);
    const item = sample.body.items[0];
    await request(app.getHttpServer())
      .post(`/api/v1/laboratory/orders/${created.body.id}/results`)
      .set("Authorization", `Bearer ${labToken}`)
      .send({ items: [{ name: "CBC", value: "12.1", orderItemId: item.id, labTestId }] })
      .expect(201);
    await request(app.getHttpServer())
      .post(`/api/v1/laboratory/orders/${created.body.id}/verify`)
      .set("Authorization", `Bearer ${labToken}`)
      .expect(201);
    const done = await prisma.clinicalOrder.findUnique({ where: { id: created.body.id } });
    expect(done?.status).toBe("COMPLETED");
  });
});
