import { INestApplication, ValidationPipe } from "@nestjs/common";
import { NestFactory } from "@nestjs/core";
import cookieParser = require("cookie-parser");
import request from "supertest";
import { AppModule } from "../src/app.module";
import { PrismaClient } from "@prisma/client";

const PASSWORD = "Password123!";

describe("Radiology Module", () => {
  let app: INestApplication;
  let prisma: PrismaClient;
  let receptionToken: string;
  let doctorAli: string;
  let doctorAhmed: string;
  let managerToken: string;
  let radiologyToken: string;
  let nurseToken: string;
  let pharmacyToken: string;
  let labToken: string;
  let patientId: string;
  let departmentId: string;
  let encounterId: string;
  let radOrderId: string;
  let studyA: any;
  let studyB: any;
  let labOrderId: string;
  let rxOrderId: string;
  let nursingOrderId: string;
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
    radiologyToken = await login("radiology@alnoor.local");
    nurseToken = await login("nurse@alnoor.local");
    pharmacyToken = await login("pharmacy@alnoor.local");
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
        fullNameAr: "مريض الأشعة",
        fullNameEn: `Radiology Patient ${stamp}`,
        dateOfBirth: "1991-05-05",
        gender: "MALE",
        phone: `0579${stamp}`.slice(0, 10),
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
    const catalog = await request(app.getHttpServer())
      .get("/api/v1/radiology/catalog")
      .set("Authorization", `Bearer ${doctorAli}`)
      .expect(200);
    studyA = catalog.body.find((s: any) => s.code === "CTCHEST") ?? catalog.body[0];
    studyB = catalog.body.find((s: any) => s.code === "XRAYKNEE") ?? catalog.body[1];
    const tests = await request(app.getHttpServer())
      .get("/api/v1/laboratory/catalog")
      .set("Authorization", `Bearer ${doctorAli}`)
      .expect(200);
    const lab = await request(app.getHttpServer())
      .post("/api/v1/clinical-orders")
      .set("Authorization", `Bearer ${doctorAli}`)
      .send({
        encounterId,
        orderType: "LAB",
        items: [{ nameAr: "صورة دم", nameEn: "CBC", labTestId: tests.body[0]?.id, catalogCode: "CBC" }],
      })
      .expect(201);
    labOrderId = lab.body.id;
    const meds = await request(app.getHttpServer())
      .get("/api/v1/pharmacy/catalog")
      .set("Authorization", `Bearer ${doctorAli}`)
      .expect(200);
    const med = meds.body[0];
    const rx = await request(app.getHttpServer())
      .post("/api/v1/clinical-orders")
      .set("Authorization", `Bearer ${doctorAli}`)
      .send({
        encounterId,
        orderType: "PHARMACY",
        items: [{ nameAr: med.nameAr, nameEn: med.nameEn, medicationId: med.id, quantity: 1 }],
      })
      .expect(201);
    rxOrderId = rx.body.id;
    const procedures = await request(app.getHttpServer())
      .get("/api/v1/nursing/catalog")
      .set("Authorization", `Bearer ${doctorAli}`)
      .expect(200);
    const nursing = await request(app.getHttpServer())
      .post("/api/v1/clinical-orders")
      .set("Authorization", `Bearer ${doctorAli}`)
      .send({
        encounterId,
        orderType: "NURSING",
        items: [{ nameAr: procedures.body[0].nameAr, nameEn: procedures.body[0].nameEn, procedureId: procedures.body[0].id }],
      })
      .expect(201);
    nursingOrderId = nursing.body.id;
  }, 60000);

  afterAll(async () => {
    try {
      const patients = await prisma.patient.findMany({ where: { phone: { startsWith: "0579" } } });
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

  async function createRadiology(items?: any[]) {
    const created = await request(app.getHttpServer())
      .post("/api/v1/clinical-orders")
      .set("Authorization", `Bearer ${doctorAli}`)
      .send({
        encounterId,
        patientId,
        orderType: "RADIOLOGY",
        items:
          items ??
          [
            { nameAr: studyA.nameAr, nameEn: studyA.nameEn, radiologyStudyId: studyA.id, catalogCode: studyA.code, quantity: 1 },
            { nameAr: studyB.nameAr, nameEn: studyB.nameEn, radiologyStudyId: studyB.id, catalogCode: studyB.code, quantity: 1 },
          ],
      })
      .expect(201);
    return created.body;
  }

  it("creates a RADIOLOGY ClinicalOrder with linked RadiologyOrder and organization", async () => {
    const created = await createRadiology();
    radOrderId = created.id;
    expect(created.orderNumber).toMatch(/^RAD-\d{4}-\d{4}$/);
    expect(created.patientId).toBe(patientId);
    expect(created.encounterId).toBe(encounterId);
    expect(created.organizationId).toBeTruthy();
    const satellite = await prisma.radiologyOrder.findUnique({
      where: { clinicalOrderId: radOrderId },
      include: { clinicalOrder: { include: { items: true } } },
    });
    expect(satellite?.organizationId).toBe(created.organizationId);
    expect(satellite?.substate).toBe("PENDING");
    expect(satellite?.clinicalOrder.items).toHaveLength(2);
    expect(satellite?.clinicalOrder.items.every((i) => i.radiologyStudyId)).toBe(true);
  });

  it("rejects LAB, PHARMACY, and NURSING orders through Radiology endpoints", async () => {
    await request(app.getHttpServer())
      .post(`/api/v1/radiology/orders/${labOrderId}/accept`)
      .set("Authorization", `Bearer ${radiologyToken}`)
      .expect(400);
    await request(app.getHttpServer())
      .post(`/api/v1/radiology/orders/${rxOrderId}/accept`)
      .set("Authorization", `Bearer ${radiologyToken}`)
      .expect(400);
    await request(app.getHttpServer())
      .post(`/api/v1/radiology/orders/${nursingOrderId}/accept`)
      .set("Authorization", `Bearer ${radiologyToken}`)
      .expect(400);
  });

  it("paginates and searches the queue with a privacy-safe projection", async () => {
    const page = await request(app.getHttpServer())
      .get("/api/v1/radiology/queue?page=1&pageSize=1")
      .set("Authorization", `Bearer ${radiologyToken}`)
      .expect(200);
    expect(page.body.pageSize).toBe(1);
    expect(page.body.items).toHaveLength(1);
    expect(page.body.total).toBeGreaterThanOrEqual(1);
    const patient = page.body.items[0].patient;
    expect(patient.nationalId).toBeUndefined();
    expect(patient.addressAr).toBeUndefined();
    expect(patient.email).toBeUndefined();
    expect(patient.chronicConditions).toBeUndefined();
    expect(patient.currentMeds).toBeUndefined();
    const byQ = await request(app.getHttpServer())
      .get(`/api/v1/radiology/queue?q=${encodeURIComponent("RAD-")}`)
      .set("Authorization", `Bearer ${radiologyToken}`)
      .expect(200);
    expect(byQ.body.items.every((o: any) => o.orderType === "RADIOLOGY")).toBe(true);
    await request(app.getHttpServer()).get("/api/v1/radiology/queue").set("Authorization", `Bearer ${receptionToken}`).expect(403);
    await request(app.getHttpServer()).get("/api/v1/radiology/queue").set("Authorization", `Bearer ${managerToken}`).expect(403);
    await request(app.getHttpServer()).get("/api/v1/radiology/queue").set("Authorization", `Bearer ${doctorAli}`).expect(403);
    await request(app.getHttpServer())
      .post(`/api/v1/radiology/orders/${radOrderId}/accept`)
      .set("Authorization", `Bearer ${doctorAhmed}`)
      .expect(403);
  });

  it("accepts through Core transition and rejects duplicate accept", async () => {
    await request(app.getHttpServer())
      .post(`/api/v1/radiology/orders/${radOrderId}/accept`)
      .set("Authorization", `Bearer ${radiologyToken}`)
      .expect(201);
    const order = await prisma.clinicalOrder.findUnique({ where: { id: radOrderId } });
    expect(order?.status).toBe("ACCEPTED");
    const rad = await prisma.radiologyOrder.findUnique({ where: { clinicalOrderId: radOrderId } });
    expect(rad?.substate).toBe("ACCEPTED");
    const audit = await prisma.auditLog.findFirst({
      where: { entityId: rad!.id, action: "radiology.accepted" },
    });
    const json = JSON.stringify(audit?.newJson ?? {});
    expect(json).not.toContain("Chest");
    expect(audit?.newJson).toMatchObject({ clinicalOrderId: radOrderId, encounterId });
    const accepted = await prisma.patientTimelineEvent.findFirst({
      where: { encounterId, eventType: "radiology.accepted" },
    });
    expect(accepted?.patientId).toBe(patientId);
    expect((accepted?.payload as any)?.orderId).toBe(radOrderId);
    await request(app.getHttpServer())
      .post(`/api/v1/radiology/orders/${radOrderId}/accept`)
      .set("Authorization", `Bearer ${radiologyToken}`)
      .expect(400);
  });

  it("starts only from ACCEPTED and rejects start before accept", async () => {
    const fresh = await createRadiology([
      { nameAr: studyA.nameAr, nameEn: studyA.nameEn, radiologyStudyId: studyA.id, catalogCode: studyA.code, quantity: 1 },
    ]);
    await request(app.getHttpServer())
      .post(`/api/v1/radiology/orders/${fresh.id}/start`)
      .set("Authorization", `Bearer ${radiologyToken}`)
      .expect(400);
    await request(app.getHttpServer())
      .post(`/api/v1/radiology/orders/${radOrderId}/start`)
      .set("Authorization", `Bearer ${radiologyToken}`)
      .expect(201);
    const order = await prisma.clinicalOrder.findUnique({ where: { id: radOrderId } });
    expect(order?.status).toBe("IN_PROGRESS");
    const rad = await prisma.radiologyOrder.findUnique({ where: { clinicalOrderId: radOrderId } });
    expect(rad?.substate).toBe("IN_PROGRESS");
    const started = await prisma.patientTimelineEvent.findFirst({
      where: { encounterId, eventType: "radiology.started" },
    });
    expect(started?.patientId).toBe(patientId);
    expect((started?.payload as any)?.orderId).toBe(radOrderId);
    await request(app.getHttpServer())
      .post(`/api/v1/radiology/orders/${radOrderId}/start`)
      .set("Authorization", `Bearer ${radiologyToken}`)
      .expect(400);
  });

  it("completes studies per ClinicalOrderItem and finishes only when all are done", async () => {
    const detail = await request(app.getHttpServer())
      .get(`/api/v1/radiology/orders/${radOrderId}`)
      .set("Authorization", `Bearer ${radiologyToken}`)
      .expect(200);
    const items = detail.body.items;
    expect(items).toHaveLength(2);
    const itemA = items.find((i: any) => i.radiologyStudyId === studyA.id) ?? items[0];
    const itemB = items.find((i: any) => i.radiologyStudyId === studyB.id) ?? items[1];
    await request(app.getHttpServer())
      .post(`/api/v1/radiology/orders/${radOrderId}/complete`)
      .set("Authorization", `Bearer ${radiologyToken}`)
      .send({ orderItemId: itemA.id, notes: "ct acquisition notes" })
      .expect(201);
    const mid = await prisma.clinicalOrder.findUnique({ where: { id: radOrderId } });
    expect(mid?.status).toBe("IN_PROGRESS");
    const midRad = await prisma.radiologyOrder.findUnique({ where: { clinicalOrderId: radOrderId } });
    expect(midRad?.substate).toBe("IN_PROGRESS");
    const recordA = await prisma.radiologyStudyRecord.findFirst({
      where: { radiologyOrderId: midRad!.id, orderItemId: itemA.id },
    });
    expect(recordA?.studyId).toBe(studyA.id);
    expect(recordA?.studyDone).toBe(itemA.nameEn);
    const partialAudit = await prisma.auditLog.findFirst({
      where: { entityId: recordA!.id, action: "radiology.study_completed" },
    });
    const partialJson = JSON.stringify(partialAudit?.newJson ?? {});
    expect(partialJson).not.toContain("ct acquisition");
    await request(app.getHttpServer())
      .post(`/api/v1/radiology/orders/${radOrderId}/complete`)
      .set("Authorization", `Bearer ${radiologyToken}`)
      .send({ orderItemId: itemA.id })
      .expect(400);
    await request(app.getHttpServer())
      .post(`/api/v1/radiology/orders/${radOrderId}/complete`)
      .set("Authorization", `Bearer ${radiologyToken}`)
      .send({ orderItemId: itemB.id })
      .expect(201);
    const done = await prisma.clinicalOrder.findUnique({ where: { id: radOrderId } });
    expect(done?.status).toBe("COMPLETED");
    const doneRad = await prisma.radiologyOrder.findUnique({ where: { clinicalOrderId: radOrderId } });
    expect(doneRad?.substate).toBe("COMPLETED");
    const hops = await prisma.orderStatusHistory.findMany({ where: { orderId: radOrderId }, orderBy: { createdAt: "asc" } });
    expect(hops.some((h) => h.fromStatus === "PENDING" && h.toStatus === "IN_PROGRESS")).toBe(false);
    expect(hops.some((h) => h.fromStatus === "ACCEPTED" && h.toStatus === "COMPLETED")).toBe(false);
    expect(hops.some((h) => h.fromStatus === "ACCEPTED" && h.toStatus === "IN_PROGRESS")).toBe(true);
    expect(hops.some((h) => h.fromStatus === "IN_PROGRESS" && h.toStatus === "COMPLETED")).toBe(true);
    const completed = await prisma.patientTimelineEvent.findFirst({
      where: { encounterId, eventType: "radiology.completed" },
    });
    expect(completed?.patientId).toBe(patientId);
    expect((completed?.payload as any)?.orderId).toBe(radOrderId);
    const completeAudit = await prisma.auditLog.findFirst({
      where: { entityId: doneRad!.id, action: "radiology.completed" },
    });
    const completeJson = JSON.stringify(completeAudit?.newJson ?? {});
    expect(completeJson).not.toContain("ct acquisition");
    expect(completeAudit?.newJson).toMatchObject({ clinicalOrderId: radOrderId, encounterId, studyCount: 2 });
    await request(app.getHttpServer())
      .post(`/api/v1/radiology/orders/${radOrderId}/complete`)
      .set("Authorization", `Bearer ${radiologyToken}`)
      .send({ orderItemId: itemB.id })
      .expect(400);
    await request(app.getHttpServer())
      .post(`/api/v1/radiology/orders/${radOrderId}/accept`)
      .set("Authorization", `Bearer ${radiologyToken}`)
      .expect(400);
    await request(app.getHttpServer())
      .post(`/api/v1/radiology/orders/${radOrderId}/start`)
      .set("Authorization", `Bearer ${radiologyToken}`)
      .expect(400);
  });

  it("rejects complete before start and illegal Core ACCEPTED → COMPLETED", async () => {
    const created = await createRadiology([
      { nameAr: studyA.nameAr, nameEn: studyA.nameEn, radiologyStudyId: studyA.id, catalogCode: studyA.code, quantity: 1 },
    ]);
    const items = await prisma.clinicalOrderItem.findMany({ where: { orderId: created.id } });
    await request(app.getHttpServer())
      .post(`/api/v1/radiology/orders/${created.id}/complete`)
      .set("Authorization", `Bearer ${radiologyToken}`)
      .send({ orderItemId: items[0].id })
      .expect(400);
    await request(app.getHttpServer())
      .post(`/api/v1/radiology/orders/${created.id}/accept`)
      .set("Authorization", `Bearer ${radiologyToken}`)
      .expect(201);
    await request(app.getHttpServer())
      .post(`/api/v1/clinical-orders/${created.id}/transition`)
      .set("Authorization", `Bearer ${radiologyToken}`)
      .send({ toStatus: "COMPLETED" })
      .expect(400);
  });

  it("allows in-flight radiology after archive and rejects new RADIOLOGY orders", async () => {
    const inflight = await createRadiology([
      { nameAr: studyA.nameAr, nameEn: studyA.nameEn, radiologyStudyId: studyA.id, catalogCode: studyA.code, quantity: 1 },
    ]);
    await request(app.getHttpServer())
      .post(`/api/v1/patients/${patientId}/archive`)
      .set("Authorization", `Bearer ${receptionToken}`)
      .expect(201);
    await request(app.getHttpServer())
      .post("/api/v1/clinical-orders")
      .set("Authorization", `Bearer ${doctorAli}`)
      .send({
        encounterId,
        orderType: "RADIOLOGY",
        items: [{ nameAr: studyA.nameAr, nameEn: studyA.nameEn, radiologyStudyId: studyA.id, quantity: 1 }],
      })
      .expect(400);
    await request(app.getHttpServer())
      .post(`/api/v1/radiology/orders/${inflight.id}/accept`)
      .set("Authorization", `Bearer ${radiologyToken}`)
      .expect(201);
    await request(app.getHttpServer())
      .post(`/api/v1/patients/${patientId}/restore`)
      .set("Authorization", `Bearer ${receptionToken}`)
      .expect(201);
  });

  it("treats Core-cancelled orders as non-actionable even if Radiology substate lags", async () => {
    const created = await createRadiology([
      { nameAr: studyA.nameAr, nameEn: studyA.nameEn, radiologyStudyId: studyA.id, catalogCode: studyA.code, quantity: 1 },
    ]);
    await request(app.getHttpServer())
      .post(`/api/v1/clinical-orders/${created.id}/cancel`)
      .set("Authorization", `Bearer ${doctorAli}`)
      .send({ reason: "no longer needed" })
      .expect(201);
    const queued = await request(app.getHttpServer())
      .get("/api/v1/radiology/queue?q=" + encodeURIComponent(created.orderNumber))
      .set("Authorization", `Bearer ${radiologyToken}`)
      .expect(200);
    const row = queued.body.items.find((o: any) => o.clinicalOrderId === created.id);
    expect(row?.actionable).toBe(false);
    expect(row?.status).toBe("CANCELLED");
    await request(app.getHttpServer())
      .post(`/api/v1/radiology/orders/${created.id}/accept`)
      .set("Authorization", `Bearer ${radiologyToken}`)
      .expect(400);
  });

  it("rejects cross-org GET of radiology queue and order detail", async () => {
    const { createForeignClinicalOrder } = await import("./helpers/foreign-order");
    const foreign = await createForeignClinicalOrder(prisma, "RADIOLOGY", stamp);
    try {
      const detail = await request(app.getHttpServer())
        .get(`/api/v1/radiology/orders/${foreign.clinicalOrderId}`)
        .set("Authorization", `Bearer ${radiologyToken}`);
      expect([403, 404]).toContain(detail.status);
      const queue = await request(app.getHttpServer())
        .get("/api/v1/radiology/queue")
        .set("Authorization", `Bearer ${radiologyToken}`)
        .expect(200);
      expect(queue.body.items.every((o: any) => o.clinicalOrderId !== foreign.clinicalOrderId)).toBe(true);
      expect(queue.body.items.every((o: any) => o.patient?.id !== foreign.patientId)).toBe(true);
    } finally {
      await foreign.cleanup();
    }
  });

  it("allows in-flight radiology after encounter close and rejects new orders", async () => {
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
        orderType: "RADIOLOGY",
        items: [
          {
            nameAr: studyA.nameAr,
            nameEn: studyA.nameEn,
            radiologyStudyId: studyA.id,
            catalogCode: studyA.code,
            quantity: 1,
          },
        ],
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
        orderType: "RADIOLOGY",
        items: [{ nameAr: studyA.nameAr, nameEn: studyA.nameEn, radiologyStudyId: studyA.id, quantity: 1 }],
      })
      .expect(400);
    await request(app.getHttpServer())
      .post(`/api/v1/radiology/orders/${created.body.id}/accept`)
      .set("Authorization", `Bearer ${radiologyToken}`)
      .expect(201);
    await request(app.getHttpServer())
      .post(`/api/v1/radiology/orders/${created.body.id}/start`)
      .set("Authorization", `Bearer ${radiologyToken}`)
      .expect(201);
    const items = await prisma.clinicalOrderItem.findMany({ where: { orderId: created.body.id } });
    await request(app.getHttpServer())
      .post(`/api/v1/radiology/orders/${created.body.id}/complete`)
      .set("Authorization", `Bearer ${radiologyToken}`)
      .send({ orderItemId: items[0].id })
      .expect(201);
    const done = await prisma.clinicalOrder.findUnique({ where: { id: created.body.id } });
    expect(done?.status).toBe("COMPLETED");
  });

  it("notifies ordering doctor on radiology completion without Reception or PHI", async () => {
    const created = await createRadiology([
      { nameAr: studyA.nameAr, nameEn: studyA.nameEn, radiologyStudyId: studyA.id, catalogCode: studyA.code, quantity: 1 },
    ]);
    await request(app.getHttpServer())
      .post(`/api/v1/radiology/orders/${created.id}/accept`)
      .set("Authorization", `Bearer ${radiologyToken}`)
      .expect(201);
    await request(app.getHttpServer())
      .post(`/api/v1/radiology/orders/${created.id}/start`)
      .set("Authorization", `Bearer ${radiologyToken}`)
      .expect(201);
    const items = await prisma.clinicalOrderItem.findMany({ where: { orderId: created.id } });
    await request(app.getHttpServer())
      .post(`/api/v1/radiology/orders/${created.id}/complete`)
      .set("Authorization", `Bearer ${radiologyToken}`)
      .send({ orderItemId: items[0].id })
      .expect(201);
    const ali = await prisma.user.findFirst({ where: { email: "dr.ali@alnoor.local" } });
    const { waitForNotification } = await import("./helpers/wait-notification");
    const notices = await waitForNotification(app, prisma, {
      userId: ali!.id,
      eventType: "RadiologyOrderCompleted",
      entityId: created.id,
    });
    expect(notices.length).toBe(1);
    const payload = JSON.stringify(notices[0]);
    expect(payload).not.toContain("Chest");
    expect(payload).not.toContain(patientId);
    const receptionNotice = await prisma.notification.findFirst({
      where: { user: { email: "reception@alnoor.local" }, eventType: "RadiologyOrderCompleted", entityId: created.id },
    });
    expect(receptionNotice).toBeFalsy();
  });
});
