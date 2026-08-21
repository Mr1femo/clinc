import { INestApplication, ValidationPipe } from "@nestjs/common";
import { NestFactory } from "@nestjs/core";
import cookieParser = require("cookie-parser");
import request from "supertest";
import { AppModule } from "../src/app.module";
import { PrismaClient } from "@prisma/client";

const PASSWORD = "Password123!";

describe("Nursing Module", () => {
  let app: INestApplication;
  let prisma: PrismaClient;
  let receptionToken: string;
  let doctorAli: string;
  let doctorAhmed: string;
  let managerToken: string;
  let nurseToken: string;
  let pharmacyToken: string;
  let labToken: string;
  let patientId: string;
  let departmentId: string;
  let encounterId: string;
  let nurOrderId: string;
  let procA: any;
  let procB: any;
  let labOrderId: string;
  let rxOrderId: string;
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
        fullNameAr: "مريض التمريض",
        fullNameEn: `Nursing Patient ${stamp}`,
        dateOfBirth: "1992-04-04",
        gender: "FEMALE",
        phone: `0578${stamp}`.slice(0, 10),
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
      .get("/api/v1/nursing/catalog")
      .set("Authorization", `Bearer ${doctorAli}`)
      .expect(200);
    procA = catalog.body.find((p: any) => p.code === "IVNS") ?? catalog.body[0];
    procB = catalog.body.find((p: any) => p.code === "INJ") ?? catalog.body[1];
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
  }, 60000);

  afterAll(async () => {
    try {
      const patients = await prisma.patient.findMany({ where: { phone: { startsWith: "0578" } } });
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

  async function createNursing(items?: any[]) {
    const created = await request(app.getHttpServer())
      .post("/api/v1/clinical-orders")
      .set("Authorization", `Bearer ${doctorAli}`)
      .send({
        encounterId,
        patientId,
        orderType: "NURSING",
        items:
          items ??
          [
            { nameAr: procA.nameAr, nameEn: procA.nameEn, procedureId: procA.id, catalogCode: procA.code, quantity: 1 },
            { nameAr: procB.nameAr, nameEn: procB.nameEn, procedureId: procB.id, catalogCode: procB.code, quantity: 1 },
          ],
      })
      .expect(201);
    return created.body;
  }

  it("creates a NURSING ClinicalOrder with linked NursingOrder and organization", async () => {
    const created = await createNursing();
    nurOrderId = created.id;
    expect(created.orderNumber).toMatch(/^NUR-\d{4}-\d{4}$/);
    expect(created.patientId).toBe(patientId);
    expect(created.encounterId).toBe(encounterId);
    expect(created.organizationId).toBeTruthy();
    const satellite = await prisma.nursingOrder.findUnique({
      where: { clinicalOrderId: nurOrderId },
      include: { clinicalOrder: { include: { items: true } } },
    });
    expect(satellite?.organizationId).toBe(created.organizationId);
    expect(satellite?.substate).toBe("PENDING");
    expect(satellite?.clinicalOrder.items).toHaveLength(2);
    expect(satellite?.clinicalOrder.items.every((i) => i.procedureId)).toBe(true);
  });

  it("rejects LAB and PHARMACY orders through Nursing endpoints", async () => {
    await request(app.getHttpServer())
      .post(`/api/v1/nursing/orders/${labOrderId}/accept`)
      .set("Authorization", `Bearer ${nurseToken}`)
      .expect(400);
    await request(app.getHttpServer())
      .post(`/api/v1/nursing/orders/${rxOrderId}/accept`)
      .set("Authorization", `Bearer ${nurseToken}`)
      .expect(400);
  });

  it("paginates and searches the queue with a privacy-safe projection", async () => {
    const page = await request(app.getHttpServer())
      .get("/api/v1/nursing/queue?page=1&pageSize=1")
      .set("Authorization", `Bearer ${nurseToken}`)
      .expect(200);
    expect(page.body.pageSize).toBe(1);
    expect(page.body.items).toHaveLength(1);
    expect(page.body.total).toBeGreaterThanOrEqual(1);
    const patient = page.body.items[0].patient;
    expect(patient.nationalId).toBeUndefined();
    expect(patient.addressAr).toBeUndefined();
    expect(patient.email).toBeUndefined();
    expect(patient.chronicConditions).toBeUndefined();
    expect(patient.notes).toBeUndefined();
    const byQ = await request(app.getHttpServer())
      .get(`/api/v1/nursing/queue?q=${encodeURIComponent("NUR-")}`)
      .set("Authorization", `Bearer ${nurseToken}`)
      .expect(200);
    expect(byQ.body.items.every((o: any) => o.orderType === "NURSING")).toBe(true);
    await request(app.getHttpServer()).get("/api/v1/nursing/queue").set("Authorization", `Bearer ${receptionToken}`).expect(403);
    await request(app.getHttpServer()).get("/api/v1/nursing/queue").set("Authorization", `Bearer ${managerToken}`).expect(403);
    await request(app.getHttpServer()).get("/api/v1/nursing/queue").set("Authorization", `Bearer ${doctorAhmed}`).expect(403);
  });

  it("accepts through Core transition and rejects duplicate accept", async () => {
    await request(app.getHttpServer())
      .post(`/api/v1/nursing/orders/${nurOrderId}/accept`)
      .set("Authorization", `Bearer ${nurseToken}`)
      .expect(201);
    const order = await prisma.clinicalOrder.findUnique({ where: { id: nurOrderId } });
    expect(order?.status).toBe("ACCEPTED");
    const nur = await prisma.nursingOrder.findUnique({ where: { clinicalOrderId: nurOrderId } });
    expect(nur?.substate).toBe("ACCEPTED");
    const coreAudit = await prisma.auditLog.findFirst({
      where: { entityId: nur!.id, action: "nursing.accepted" },
    });
    const json = JSON.stringify(coreAudit?.newJson ?? {});
    expect(json).not.toContain("procedureDone");
    expect(coreAudit?.newJson).toMatchObject({ clinicalOrderId: nurOrderId, encounterId });
    const accepted = await prisma.patientTimelineEvent.findFirst({
      where: { encounterId, eventType: "nursing.accepted" },
    });
    expect(accepted?.patientId).toBe(patientId);
    expect((accepted?.payload as any)?.orderId).toBe(nurOrderId);
    await request(app.getHttpServer())
      .post(`/api/v1/nursing/orders/${nurOrderId}/accept`)
      .set("Authorization", `Bearer ${nurseToken}`)
      .expect(400);
  });

  it("starts only from ACCEPTED and rejects start before accept on a fresh order", async () => {
    const fresh = await createNursing([
      { nameAr: procA.nameAr, nameEn: procA.nameEn, procedureId: procA.id, catalogCode: procA.code, quantity: 1 },
    ]);
    await request(app.getHttpServer())
      .post(`/api/v1/nursing/orders/${fresh.id}/start`)
      .set("Authorization", `Bearer ${nurseToken}`)
      .expect(400);
    await request(app.getHttpServer())
      .post(`/api/v1/nursing/orders/${nurOrderId}/start`)
      .set("Authorization", `Bearer ${nurseToken}`)
      .expect(201);
    const order = await prisma.clinicalOrder.findUnique({ where: { id: nurOrderId } });
    expect(order?.status).toBe("IN_PROGRESS");
    const nur = await prisma.nursingOrder.findUnique({ where: { clinicalOrderId: nurOrderId } });
    expect(nur?.substate).toBe("IN_PROGRESS");
    const started = await prisma.patientTimelineEvent.findFirst({
      where: { encounterId, eventType: "nursing.started" },
    });
    expect(started?.patientId).toBe(patientId);
    expect((started?.payload as any)?.orderId).toBe(nurOrderId);
    await request(app.getHttpServer())
      .post(`/api/v1/nursing/orders/${nurOrderId}/start`)
      .set("Authorization", `Bearer ${nurseToken}`)
      .expect(400);
  });

  it("completes procedures per ClinicalOrderItem and finishes the order only when all are done", async () => {
    const detail = await request(app.getHttpServer())
      .get(`/api/v1/nursing/orders/${nurOrderId}`)
      .set("Authorization", `Bearer ${nurseToken}`)
      .expect(200);
    const items = detail.body.items;
    expect(items).toHaveLength(2);
    const itemA = items.find((i: any) => i.procedureId === procA.id) ?? items[0];
    const itemB = items.find((i: any) => i.procedureId === procB.id) ?? items[1];
    await request(app.getHttpServer())
      .post(`/api/v1/nursing/orders/${nurOrderId}/complete`)
      .set("Authorization", `Bearer ${nurseToken}`)
      .send({ orderItemId: itemA.id, notes: "first procedure notes", medicationGiven: "saline" })
      .expect(201);
    const mid = await prisma.clinicalOrder.findUnique({ where: { id: nurOrderId } });
    expect(mid?.status).toBe("IN_PROGRESS");
    const midNur = await prisma.nursingOrder.findUnique({ where: { clinicalOrderId: nurOrderId } });
    expect(midNur?.substate).toBe("IN_PROGRESS");
    const recordA = await prisma.nursingProcedureRecord.findFirst({
      where: { nursingOrderId: midNur!.id, orderItemId: itemA.id },
    });
    expect(recordA?.procedureId).toBe(procA.id);
    expect(recordA?.procedureDone).toBe(itemA.nameEn);
    const partialAudit = await prisma.auditLog.findFirst({
      where: { entityId: recordA!.id, action: "nursing.procedure_completed" },
    });
    const partialJson = JSON.stringify(partialAudit?.newJson ?? {});
    expect(partialJson).not.toContain("saline");
    expect(partialJson).not.toContain("first procedure");
    await request(app.getHttpServer())
      .post(`/api/v1/nursing/orders/${nurOrderId}/complete`)
      .set("Authorization", `Bearer ${nurseToken}`)
      .send({ orderItemId: itemA.id })
      .expect(400);
    await request(app.getHttpServer())
      .post(`/api/v1/nursing/orders/${nurOrderId}/complete`)
      .set("Authorization", `Bearer ${nurseToken}`)
      .send({ orderItemId: itemB.id })
      .expect(201);
    const done = await prisma.clinicalOrder.findUnique({ where: { id: nurOrderId } });
    expect(done?.status).toBe("COMPLETED");
    const doneNur = await prisma.nursingOrder.findUnique({ where: { clinicalOrderId: nurOrderId } });
    expect(doneNur?.substate).toBe("COMPLETED");
    const hops = await prisma.orderStatusHistory.findMany({ where: { orderId: nurOrderId }, orderBy: { createdAt: "asc" } });
    expect(hops.some((h) => h.fromStatus === "PENDING" && h.toStatus === "IN_PROGRESS")).toBe(false);
    expect(hops.some((h) => h.fromStatus === "ACCEPTED" && h.toStatus === "COMPLETED")).toBe(false);
    expect(hops.some((h) => h.fromStatus === "ACCEPTED" && h.toStatus === "IN_PROGRESS")).toBe(true);
    expect(hops.some((h) => h.fromStatus === "IN_PROGRESS" && h.toStatus === "COMPLETED")).toBe(true);
    const completed = await prisma.patientTimelineEvent.findFirst({
      where: { encounterId, eventType: "nursing.completed" },
    });
    expect(completed?.patientId).toBe(patientId);
    expect((completed?.payload as any)?.orderId).toBe(nurOrderId);
    const completeAudit = await prisma.auditLog.findFirst({
      where: { entityId: doneNur!.id, action: "nursing.completed" },
    });
    const completeJson = JSON.stringify(completeAudit?.newJson ?? {});
    expect(completeJson).not.toContain("saline");
    expect(completeJson).not.toContain("procedure");
    expect(completeAudit?.newJson).toMatchObject({ clinicalOrderId: nurOrderId, encounterId });
    await request(app.getHttpServer())
      .post(`/api/v1/nursing/orders/${nurOrderId}/complete`)
      .set("Authorization", `Bearer ${nurseToken}`)
      .send({ orderItemId: itemB.id })
      .expect(400);
    await request(app.getHttpServer())
      .post(`/api/v1/nursing/orders/${nurOrderId}/accept`)
      .set("Authorization", `Bearer ${nurseToken}`)
      .expect(400);
    await request(app.getHttpServer())
      .post(`/api/v1/nursing/orders/${nurOrderId}/start`)
      .set("Authorization", `Bearer ${nurseToken}`)
      .expect(400);
  });

  it("rejects complete before start", async () => {
    const created = await createNursing([
      { nameAr: procA.nameAr, nameEn: procA.nameEn, procedureId: procA.id, catalogCode: procA.code, quantity: 1 },
    ]);
    const items = await prisma.clinicalOrderItem.findMany({ where: { orderId: created.id } });
    await request(app.getHttpServer())
      .post(`/api/v1/nursing/orders/${created.id}/complete`)
      .set("Authorization", `Bearer ${nurseToken}`)
      .send({ orderItemId: items[0].id })
      .expect(400);
  });

  it("records vitals on an active encounter without trusting client patientId", async () => {
    const row = await request(app.getHttpServer())
      .post("/api/v1/nursing/vitals")
      .set("Authorization", `Bearer ${nurseToken}`)
      .send({ encounterId, systolic: 118, diastolic: 76, heartRate: 72, clinicalOrderId: nurOrderId })
      .expect(201);
    expect(row.body.patientId).toBe(patientId);
    expect(row.body.encounterId).toBe(encounterId);
    const event = await prisma.patientTimelineEvent.findFirst({
      where: { encounterId, eventType: "vitals.recorded" },
      orderBy: { occurredAt: "desc" },
    });
    expect(event?.patientId).toBe(patientId);
    expect((event?.payload as any)?.orderId).toBe(nurOrderId);
    const audit = await prisma.auditLog.findFirst({ where: { entityId: row.body.id, action: "vitals.recorded" } });
    const json = JSON.stringify(audit?.newJson ?? {});
    expect(json).not.toContain("118");
    expect(audit?.newJson).toMatchObject({ encounterId, vitalSignId: row.body.id });
  });

  it("rejects vitals for archived patients and wrong-org encounters", async () => {
    await request(app.getHttpServer())
      .post(`/api/v1/patients/${patientId}/archive`)
      .set("Authorization", `Bearer ${receptionToken}`)
      .expect(201);
    await request(app.getHttpServer())
      .post("/api/v1/nursing/vitals")
      .set("Authorization", `Bearer ${nurseToken}`)
      .send({ encounterId, heartRate: 80 })
      .expect(400);
    await request(app.getHttpServer())
      .post(`/api/v1/patients/${patientId}/restore`)
      .set("Authorization", `Bearer ${receptionToken}`)
      .expect(201);
    await request(app.getHttpServer())
      .post("/api/v1/nursing/vitals")
      .set("Authorization", `Bearer ${nurseToken}`)
      .send({ encounterId: "00000000-0000-0000-0000-000000000099", heartRate: 80 })
      .expect(404);
  });

  it("allows in-flight nursing after archive and rejects new NURSING orders", async () => {
    const inflight = await createNursing([
      { nameAr: procA.nameAr, nameEn: procA.nameEn, procedureId: procA.id, catalogCode: procA.code, quantity: 1 },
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
        orderType: "NURSING",
        items: [{ nameAr: procA.nameAr, nameEn: procA.nameEn, procedureId: procA.id, quantity: 1 }],
      })
      .expect(400);
    await request(app.getHttpServer())
      .post(`/api/v1/nursing/orders/${inflight.id}/accept`)
      .set("Authorization", `Bearer ${nurseToken}`)
      .expect(201);
    await request(app.getHttpServer())
      .post(`/api/v1/patients/${patientId}/restore`)
      .set("Authorization", `Bearer ${receptionToken}`)
      .expect(201);
  });

  it("treats Core-cancelled orders as non-actionable even if Nursing substate lags", async () => {
    const created = await createNursing([
      { nameAr: procA.nameAr, nameEn: procA.nameEn, procedureId: procA.id, catalogCode: procA.code, quantity: 1 },
    ]);
    await request(app.getHttpServer())
      .post(`/api/v1/clinical-orders/${created.id}/cancel`)
      .set("Authorization", `Bearer ${doctorAli}`)
      .send({ reason: "no longer needed" })
      .expect(201);
    const queued = await request(app.getHttpServer())
      .get("/api/v1/nursing/queue?q=" + encodeURIComponent(created.orderNumber))
      .set("Authorization", `Bearer ${nurseToken}`)
      .expect(200);
    const row = queued.body.items.find((o: any) => o.clinicalOrderId === created.id);
    expect(row?.actionable).toBe(false);
    expect(row?.status).toBe("CANCELLED");
    await request(app.getHttpServer())
      .post(`/api/v1/nursing/orders/${created.id}/accept`)
      .set("Authorization", `Bearer ${nurseToken}`)
      .expect(400);
  });

  it("rejects cross-org GET of nursing queue and order detail", async () => {
    const { createForeignClinicalOrder } = await import("./helpers/foreign-order");
    const foreign = await createForeignClinicalOrder(prisma, "NURSING", stamp);
    try {
      const detail = await request(app.getHttpServer())
        .get(`/api/v1/nursing/orders/${foreign.clinicalOrderId}`)
        .set("Authorization", `Bearer ${nurseToken}`);
      expect([403, 404]).toContain(detail.status);
      const queue = await request(app.getHttpServer())
        .get("/api/v1/nursing/queue")
        .set("Authorization", `Bearer ${nurseToken}`)
        .expect(200);
      expect(queue.body.items.every((o: any) => o.clinicalOrderId !== foreign.clinicalOrderId)).toBe(true);
      expect(queue.body.items.every((o: any) => o.patient?.id !== foreign.patientId)).toBe(true);
    } finally {
      await foreign.cleanup();
    }
  });

  it("allows in-flight nursing after encounter close and rejects new orders", async () => {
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
        orderType: "NURSING",
        items: [{ nameAr: procA.nameAr, nameEn: procA.nameEn, procedureId: procA.id, catalogCode: procA.code, quantity: 1 }],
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
        orderType: "NURSING",
        items: [{ nameAr: procA.nameAr, nameEn: procA.nameEn, procedureId: procA.id, quantity: 1 }],
      })
      .expect(400);
    await request(app.getHttpServer())
      .post(`/api/v1/nursing/orders/${created.body.id}/accept`)
      .set("Authorization", `Bearer ${nurseToken}`)
      .expect(201);
    await request(app.getHttpServer())
      .post(`/api/v1/nursing/orders/${created.body.id}/start`)
      .set("Authorization", `Bearer ${nurseToken}`)
      .expect(201);
    const items = await prisma.clinicalOrderItem.findMany({ where: { orderId: created.body.id } });
    await request(app.getHttpServer())
      .post(`/api/v1/nursing/orders/${created.body.id}/complete`)
      .set("Authorization", `Bearer ${nurseToken}`)
      .send({ orderItemId: items[0].id })
      .expect(201);
    const done = await prisma.clinicalOrder.findUnique({ where: { id: created.body.id } });
    expect(done?.status).toBe("COMPLETED");
  });
});
