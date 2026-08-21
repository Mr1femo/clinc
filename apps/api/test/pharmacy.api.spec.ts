import { INestApplication, ValidationPipe } from "@nestjs/common";
import { NestFactory } from "@nestjs/core";
import cookieParser = require("cookie-parser");
import request from "supertest";
import { AppModule } from "../src/app.module";
import { PrismaClient } from "@prisma/client";

const PASSWORD = "Password123!";

describe("Pharmacy Module", () => {
  let app: INestApplication;
  let prisma: PrismaClient;
  let receptionToken: string;
  let doctorAli: string;
  let doctorAhmed: string;
  let managerToken: string;
  let pharmacyToken: string;
  let labToken: string;
  let patientId: string;
  let departmentId: string;
  let encounterId: string;
  let rxOrderId: string;
  let medA: any;
  let medB: any;
  let labOrderId: string;
  const stamp = Date.now().toString().slice(-8);

  async function freshLot(medicationId: string, quantity: number, tag: string) {
    return prisma.inventoryLot.create({
      data: {
        medicationId,
        batchNumber: `PH-${tag}-${stamp}-${Date.now()}-${Math.floor(Math.random() * 1e6)}`,
        expiryDate: new Date("2030-06-01"),
        quantity,
      },
    });
  }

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
        fullNameAr: "مريض الصيدلية",
        fullNameEn: `Pharmacy Patient ${stamp}`,
        dateOfBirth: "1988-03-03",
        gender: "FEMALE",
        phone: `0577${stamp}`.slice(0, 10),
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
      .get("/api/v1/pharmacy/catalog")
      .set("Authorization", `Bearer ${doctorAli}`)
      .expect(200);
    medA = catalog.body.find((m: any) => m.code === "MET500") ?? catalog.body[0];
    medB = catalog.body.find((m: any) => m.code === "NS500") ?? catalog.body[1];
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
  }, 60000);

  afterAll(async () => {
    try {
      const patients = await prisma.patient.findMany({ where: { phone: { startsWith: "0577" } } });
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

  async function createRx(items: any[]) {
    const created = await request(app.getHttpServer())
      .post("/api/v1/clinical-orders")
      .set("Authorization", `Bearer ${doctorAli}`)
      .send({ encounterId, patientId, orderType: "PHARMACY", items })
      .expect(201);
    return created.body;
  }

  it("creates a PHARMACY ClinicalOrder with linked PharmacyOrder items", async () => {
    const created = await createRx([
      {
        nameAr: medA.nameAr,
        nameEn: medA.nameEn,
        medicationId: medA.id,
        catalogCode: medA.code,
        quantity: 10,
        metadata: { dosage: "500mg", frequency: "BID", duration: "5 days" },
      },
      {
        nameAr: medB.nameAr,
        nameEn: medB.nameEn,
        medicationId: medB.id,
        catalogCode: medB.code,
        quantity: 10,
        metadata: { dosage: "500ml", frequency: "once", duration: "1 day" },
      },
    ]);
    rxOrderId = created.id;
    expect(created.orderNumber).toMatch(/^RX-\d{4}-\d{4}$/);
    expect(created.patientId).toBe(patientId);
    expect(created.encounterId).toBe(encounterId);
    expect(created.organizationId).toBeTruthy();
    const satellite = await prisma.pharmacyOrder.findUnique({
      where: { clinicalOrderId: rxOrderId },
      include: { items: true },
    });
    expect(satellite?.organizationId).toBe(created.organizationId);
    expect(satellite?.items).toHaveLength(2);
    const clinicalItems = await prisma.clinicalOrderItem.findMany({ where: { orderId: rxOrderId } });
    expect(satellite?.items.every((i) => clinicalItems.some((c) => c.id === i.orderItemId))).toBe(true);
    expect(satellite?.items.map((i) => i.medicationId).sort()).toEqual([medA.id, medB.id].sort());
  });

  it("rejects Pharmacy processing of a LAB order", async () => {
    await request(app.getHttpServer())
      .post(`/api/v1/pharmacy/orders/${labOrderId}/process`)
      .set("Authorization", `Bearer ${pharmacyToken}`)
      .expect(400);
  });

  it("paginates and searches the queue with a privacy-safe projection", async () => {
    const page = await request(app.getHttpServer())
      .get("/api/v1/pharmacy/queue?page=1&pageSize=1")
      .set("Authorization", `Bearer ${pharmacyToken}`)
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
    const byQ = await request(app.getHttpServer())
      .get(`/api/v1/pharmacy/queue?q=${encodeURIComponent("RX-")}`)
      .set("Authorization", `Bearer ${pharmacyToken}`)
      .expect(200);
    expect(byQ.body.items.every((o: any) => o.orderType === "PHARMACY")).toBe(true);
    await request(app.getHttpServer()).get("/api/v1/pharmacy/queue").set("Authorization", `Bearer ${receptionToken}`).expect(403);
    await request(app.getHttpServer()).get("/api/v1/pharmacy/queue").set("Authorization", `Bearer ${managerToken}`).expect(403);
    await request(app.getHttpServer()).get("/api/v1/pharmacy/queue").set("Authorization", `Bearer ${doctorAhmed}`).expect(403);
  });

  it("does not leak inventory lots through the doctor catalog", async () => {
    const catalog = await request(app.getHttpServer())
      .get("/api/v1/pharmacy/catalog")
      .set("Authorization", `Bearer ${doctorAli}`)
      .expect(200);
    expect(catalog.body[0].lots).toBeUndefined();
    expect(catalog.body[0].id).toBeTruthy();
    await request(app.getHttpServer()).get("/api/v1/pharmacy/inventory").set("Authorization", `Bearer ${doctorAli}`).expect(403);
  });

  it("processes PENDING_PHARMACY through Core to ACCEPTED and rejects duplicates and wrong roles", async () => {
    await request(app.getHttpServer())
      .post(`/api/v1/pharmacy/orders/${rxOrderId}/process`)
      .set("Authorization", `Bearer ${receptionToken}`)
      .expect(403);
    await request(app.getHttpServer())
      .post(`/api/v1/pharmacy/orders/${rxOrderId}/process`)
      .set("Authorization", `Bearer ${pharmacyToken}`)
      .expect(201);
    const order = await prisma.clinicalOrder.findUnique({ where: { id: rxOrderId } });
    expect(order?.status).toBe("ACCEPTED");
    const rx = await prisma.pharmacyOrder.findUnique({ where: { clinicalOrderId: rxOrderId } });
    expect(rx?.substate).toBe("PROCESSING");
    const coreAudit = await prisma.auditLog.findFirst({
      where: { entityId: rxOrderId, action: "clinical-order.transition" },
    });
    expect(coreAudit?.newJson).toMatchObject({ newStatus: "ACCEPTED" });
    const processed = await prisma.patientTimelineEvent.findFirst({
      where: { encounterId, eventType: "pharmacy.processed" },
    });
    expect(processed?.patientId).toBe(patientId);
    expect((processed?.payload as any)?.orderId).toBe(rxOrderId);
    await request(app.getHttpServer())
      .post(`/api/v1/pharmacy/orders/${rxOrderId}/process`)
      .set("Authorization", `Bearer ${pharmacyToken}`)
      .expect(400);
  });

  it("dispenses per item, supports partial then full, and never jumps ACCEPTED → COMPLETED", async () => {
    const detail = await request(app.getHttpServer())
      .get(`/api/v1/pharmacy/orders/${rxOrderId}`)
      .set("Authorization", `Bearer ${pharmacyToken}`)
      .expect(200);
    const itemA = detail.body.items.find((i: any) => i.medicationId === medA.id);
    const itemB = detail.body.items.find((i: any) => i.medicationId === medB.id);
    const lotA = await freshLot(medA.id, 20, "DISP-A");
    const lotB = await freshLot(medB.id, 20, "DISP-B");
    await request(app.getHttpServer())
      .post(`/api/v1/pharmacy/orders/${rxOrderId}/dispense`)
      .set("Authorization", `Bearer ${pharmacyToken}`)
      .send({ items: [{ pharmacyOrderItemId: itemA.id, lotId: lotA.id, quantity: 10 }] })
      .expect(201);
    const afterPartial = await prisma.pharmacyOrder.findUnique({
      where: { clinicalOrderId: rxOrderId },
      include: { items: true },
    });
    expect(afterPartial?.substate).toBe("PARTIALLY_DISPENSED");
    expect(afterPartial?.items.find((i) => i.id === itemA.id)?.quantityDispensed).toBe(10);
    expect(afterPartial?.items.find((i) => i.id === itemB.id)?.quantityDispensed).toBe(0);
    const partialOrder = await prisma.clinicalOrder.findUnique({ where: { id: rxOrderId } });
    expect(partialOrder?.status).toBe("IN_PROGRESS");
    const partialEvent = await prisma.patientTimelineEvent.findFirst({
      where: { encounterId, eventType: "pharmacy.partial-dispense" },
    });
    expect(partialEvent?.patientId).toBe(patientId);
    expect((partialEvent?.payload as any)?.orderId).toBe(rxOrderId);
    const audit = await prisma.auditLog.findFirst({
      where: { entityId: afterPartial!.id, action: "pharmacy.partial-dispense" },
    });
    const json = JSON.stringify(audit?.newJson ?? {});
    expect(json).not.toContain("lotId");
    expect(json).not.toContain(lotA.id);
    expect(audit?.newJson).toMatchObject({ fullyDispensed: false, lineCount: 1 });

    await request(app.getHttpServer())
      .post(`/api/v1/pharmacy/orders/${rxOrderId}/dispense`)
      .set("Authorization", `Bearer ${pharmacyToken}`)
      .send({ items: [{ pharmacyOrderItemId: itemB.id, lotId: lotB.id, quantity: 10 }] })
      .expect(201);
    const done = await prisma.clinicalOrder.findUnique({ where: { id: rxOrderId } });
    expect(done?.status).toBe("COMPLETED");
    const rx = await prisma.pharmacyOrder.findUnique({ where: { clinicalOrderId: rxOrderId } });
    expect(rx?.substate).toBe("FULLY_DISPENSED");
    const hops = await prisma.orderStatusHistory.findMany({ where: { orderId: rxOrderId }, orderBy: { createdAt: "asc" } });
    expect(hops.some((h) => h.fromStatus === "ACCEPTED" && h.toStatus === "COMPLETED")).toBe(false);
    expect(hops.some((h) => h.fromStatus === "ACCEPTED" && h.toStatus === "IN_PROGRESS")).toBe(true);
    expect(hops.some((h) => h.fromStatus === "IN_PROGRESS" && h.toStatus === "COMPLETED")).toBe(true);
    const dispensed = await prisma.patientTimelineEvent.findFirst({
      where: { encounterId, eventType: "pharmacy.dispensed" },
    });
    expect((dispensed?.payload as any)?.orderId).toBe(rxOrderId);
    await request(app.getHttpServer())
      .post(`/api/v1/pharmacy/orders/${rxOrderId}/dispense`)
      .set("Authorization", `Bearer ${pharmacyToken}`)
      .send({ items: [{ pharmacyOrderItemId: itemB.id, lotId: lotB.id, quantity: 1 }] })
      .expect(400);
  });

  it("rejects over-dispense, zero, negative, and wrong items", async () => {
    const created = await createRx([
      {
        nameAr: medA.nameAr,
        nameEn: medA.nameEn,
        medicationId: medA.id,
        catalogCode: medA.code,
        quantity: 4,
        metadata: { dosage: "500mg", frequency: "BID", duration: "2d" },
      },
    ]);
    await request(app.getHttpServer())
      .post(`/api/v1/pharmacy/orders/${created.id}/process`)
      .set("Authorization", `Bearer ${pharmacyToken}`)
      .expect(201);
    const detail = await request(app.getHttpServer())
      .get(`/api/v1/pharmacy/orders/${created.id}`)
      .set("Authorization", `Bearer ${pharmacyToken}`)
      .expect(200);
    const item = detail.body.items[0];
    const lot = await freshLot(medA.id, 4, "OVER");
    await request(app.getHttpServer())
      .post(`/api/v1/pharmacy/orders/${created.id}/dispense`)
      .set("Authorization", `Bearer ${pharmacyToken}`)
      .send({ items: [{ pharmacyOrderItemId: item.id, lotId: lot.id, quantity: 9 }] })
      .expect(400);
    await request(app.getHttpServer())
      .post(`/api/v1/pharmacy/orders/${created.id}/dispense`)
      .set("Authorization", `Bearer ${pharmacyToken}`)
      .send({ items: [{ pharmacyOrderItemId: item.id, lotId: lot.id, quantity: 0 }] })
      .expect(400);
    await request(app.getHttpServer())
      .post(`/api/v1/pharmacy/orders/${created.id}/dispense`)
      .set("Authorization", `Bearer ${pharmacyToken}`)
      .send({ items: [{ pharmacyOrderItemId: item.id, lotId: lot.id, quantity: -1 }] })
      .expect(400);
    await request(app.getHttpServer())
      .post(`/api/v1/pharmacy/orders/${created.id}/dispense`)
      .set("Authorization", `Bearer ${pharmacyToken}`)
      .send({ items: [{ pharmacyOrderItemId: "00000000-0000-0000-0000-000000000099", lotId: lot.id, quantity: 1 }] })
      .expect(400);
  });

  it("rejects expired lots, insufficient stock, and cross-org lots", async () => {
    const created = await createRx([
      {
        nameAr: medA.nameAr,
        nameEn: medA.nameEn,
        medicationId: medA.id,
        catalogCode: medA.code,
        quantity: 2,
        metadata: { dosage: "500mg", frequency: "BID", duration: "1d" },
      },
    ]);
    await request(app.getHttpServer())
      .post(`/api/v1/pharmacy/orders/${created.id}/process`)
      .set("Authorization", `Bearer ${pharmacyToken}`)
      .expect(201);
    const detail = await request(app.getHttpServer())
      .get(`/api/v1/pharmacy/orders/${created.id}`)
      .set("Authorization", `Bearer ${pharmacyToken}`)
      .expect(200);
    const item = detail.body.items[0];
    const expired = await prisma.inventoryLot.create({
      data: {
        medicationId: medA.id,
        batchNumber: `EXP-${stamp}`,
        expiryDate: new Date("2020-01-01"),
        quantity: 20,
      },
    });
    await request(app.getHttpServer())
      .post(`/api/v1/pharmacy/orders/${created.id}/dispense`)
      .set("Authorization", `Bearer ${pharmacyToken}`)
      .send({ items: [{ pharmacyOrderItemId: item.id, lotId: expired.id, quantity: 1 }] })
      .expect(400);

    const tiny = await prisma.inventoryLot.create({
      data: {
        medicationId: medA.id,
        batchNumber: `TINY-${stamp}`,
        expiryDate: new Date("2028-01-01"),
        quantity: 1,
      },
    });
    await request(app.getHttpServer())
      .post(`/api/v1/pharmacy/orders/${created.id}/dispense`)
      .set("Authorization", `Bearer ${pharmacyToken}`)
      .send({ items: [{ pharmacyOrderItemId: item.id, lotId: tiny.id, quantity: 2 }] })
      .expect(400);

    const foreignOrg = await prisma.organization.create({
      data: { nameAr: "صيدلية أجنبية", nameEn: `Foreign Rx ${stamp}`, timezone: "Asia/Riyadh", locale: "ar" },
    });
    const foreignMed = await prisma.medication.create({
      data: {
        organizationId: foreignOrg.id,
        code: `FX-${stamp}`,
        nameAr: "أجنبي",
        nameEn: "Foreign Med",
      },
    });
    const foreignLot = await prisma.inventoryLot.create({
      data: {
        medicationId: foreignMed.id,
        batchNumber: `FLOT-${stamp}`,
        expiryDate: new Date("2028-01-01"),
        quantity: 50,
      },
    });
    const cross = await request(app.getHttpServer())
      .post(`/api/v1/pharmacy/orders/${created.id}/dispense`)
      .set("Authorization", `Bearer ${pharmacyToken}`)
      .send({ items: [{ pharmacyOrderItemId: item.id, lotId: foreignLot.id, quantity: 1 }] });
    expect([400, 404]).toContain(cross.status);
    await prisma.inventoryLot.delete({ where: { id: foreignLot.id } }).catch(() => undefined);
    await prisma.medication.delete({ where: { id: foreignMed.id } }).catch(() => undefined);
    await prisma.organization.delete({ where: { id: foreignOrg.id } }).catch(() => undefined);
  });

  it("prevents concurrent dispenses from making stock negative", async () => {
    const created = await createRx([
      {
        nameAr: medA.nameAr,
        nameEn: medA.nameEn,
        medicationId: medA.id,
        catalogCode: medA.code,
        quantity: 5,
        metadata: { dosage: "500mg", frequency: "BID", duration: "1d" },
      },
    ]);
    await request(app.getHttpServer())
      .post(`/api/v1/pharmacy/orders/${created.id}/process`)
      .set("Authorization", `Bearer ${pharmacyToken}`)
      .expect(201);
    const lot = await prisma.inventoryLot.create({
      data: {
        medicationId: medA.id,
        batchNumber: `RACE-${stamp}-${Date.now()}`,
        expiryDate: new Date("2028-06-01"),
        quantity: 1,
      },
    });
    const detail = await request(app.getHttpServer())
      .get(`/api/v1/pharmacy/orders/${created.id}`)
      .set("Authorization", `Bearer ${pharmacyToken}`)
      .expect(200);
    const item = detail.body.items[0];
    const [first, second] = await Promise.all([
      request(app.getHttpServer())
        .post(`/api/v1/pharmacy/orders/${created.id}/dispense`)
        .set("Authorization", `Bearer ${pharmacyToken}`)
        .send({ items: [{ pharmacyOrderItemId: item.id, lotId: lot.id, quantity: 1 }] }),
      request(app.getHttpServer())
        .post(`/api/v1/pharmacy/orders/${created.id}/dispense`)
        .set("Authorization", `Bearer ${pharmacyToken}`)
        .send({ items: [{ pharmacyOrderItemId: item.id, lotId: lot.id, quantity: 1 }] }),
    ]);
    const statuses = [first.status, second.status].sort();
    expect(statuses).toContain(201);
    expect(statuses.some((s) => s >= 400)).toBe(true);
    const after = await prisma.inventoryLot.findUnique({ where: { id: lot.id } });
    expect(after!.quantity).toBeGreaterThanOrEqual(0);
    expect(after!.quantity).toBe(0);
  });

  it("blocks cancelled and completed orders and keeps cancelled rows non-actionable", async () => {
    const created = await createRx([
      {
        nameAr: medA.nameAr,
        nameEn: medA.nameEn,
        medicationId: medA.id,
        catalogCode: medA.code,
        quantity: 1,
        metadata: { dosage: "500mg", frequency: "BID", duration: "1d" },
      },
    ]);
    await request(app.getHttpServer())
      .post(`/api/v1/clinical-orders/${created.id}/cancel`)
      .set("Authorization", `Bearer ${doctorAli}`)
      .expect(201);
    await request(app.getHttpServer())
      .post(`/api/v1/pharmacy/orders/${created.id}/process`)
      .set("Authorization", `Bearer ${pharmacyToken}`)
      .expect(400);
    const queued = await request(app.getHttpServer())
      .get(`/api/v1/pharmacy/queue?q=${encodeURIComponent(created.orderNumber)}`)
      .set("Authorization", `Bearer ${pharmacyToken}`)
      .expect(200);
    const row = queued.body.items.find((o: any) => o.clinicalOrderId === created.id);
    expect(row?.actionable).toBe(false);
    expect(row?.status).toBe("CANCELLED");
  });

  it("allows in-flight processing after archive and rejects new PHARMACY orders", async () => {
    const inflight = await createRx([
      {
        nameAr: medA.nameAr,
        nameEn: medA.nameEn,
        medicationId: medA.id,
        catalogCode: medA.code,
        quantity: 1,
        metadata: { dosage: "500mg", frequency: "BID", duration: "1d" },
      },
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
        orderType: "PHARMACY",
        items: [{ nameAr: medA.nameAr, nameEn: medA.nameEn, medicationId: medA.id, quantity: 1 }],
      })
      .expect(400);
    await request(app.getHttpServer())
      .post(`/api/v1/pharmacy/orders/${inflight.id}/process`)
      .set("Authorization", `Bearer ${pharmacyToken}`)
      .expect(201);
    await request(app.getHttpServer())
      .post(`/api/v1/patients/${patientId}/restore`)
      .set("Authorization", `Bearer ${receptionToken}`)
      .expect(201);
  });

  it("rejects restock of expired lots", async () => {
    await request(app.getHttpServer())
      .post("/api/v1/pharmacy/inventory/lots")
      .set("Authorization", `Bearer ${pharmacyToken}`)
      .send({
        medicationId: medA.id,
        batchNumber: `OLD-${stamp}`,
        expiryDate: "2020-01-01",
        quantity: 10,
      })
      .expect(400);
  });

  it("rejects cross-org GET of pharmacy queue and order detail", async () => {
    const { createForeignClinicalOrder } = await import("./helpers/foreign-order");
    const foreign = await createForeignClinicalOrder(prisma, "PHARMACY", stamp);
    try {
      const detail = await request(app.getHttpServer())
        .get(`/api/v1/pharmacy/orders/${foreign.clinicalOrderId}`)
        .set("Authorization", `Bearer ${pharmacyToken}`);
      expect([403, 404]).toContain(detail.status);
      const queue = await request(app.getHttpServer())
        .get("/api/v1/pharmacy/queue")
        .set("Authorization", `Bearer ${pharmacyToken}`)
        .expect(200);
      expect(queue.body.items.every((o: any) => o.clinicalOrderId !== foreign.clinicalOrderId)).toBe(true);
      expect(queue.body.items.every((o: any) => o.patient?.id !== foreign.patientId)).toBe(true);
    } finally {
      await foreign.cleanup();
    }
  });

  it("allows in-flight pharmacy after encounter close and rejects new orders", async () => {
    const enc = await request(app.getHttpServer())
      .post("/api/v1/encounters")
      .set("Authorization", `Bearer ${doctorAli}`)
      .send({ patientId, departmentId, walkIn: true })
      .expect(201);
    const order = await request(app.getHttpServer())
      .post("/api/v1/clinical-orders")
      .set("Authorization", `Bearer ${doctorAli}`)
      .send({
        encounterId: enc.body.id,
        orderType: "PHARMACY",
        items: [
          {
            nameAr: medA.nameAr,
            nameEn: medA.nameEn,
            medicationId: medA.id,
            catalogCode: medA.code,
            quantity: 1,
            metadata: { dosage: "500mg", frequency: "BID", duration: "1d" },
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
        orderType: "PHARMACY",
        items: [{ nameAr: medA.nameAr, nameEn: medA.nameEn, medicationId: medA.id, quantity: 1 }],
      })
      .expect(400);
    await request(app.getHttpServer())
      .post(`/api/v1/pharmacy/orders/${order.body.id}/process`)
      .set("Authorization", `Bearer ${pharmacyToken}`)
      .expect(201);
    const lot = await freshLot(medA.id, 5, "CLOSE");
    const detail = await request(app.getHttpServer())
      .get(`/api/v1/pharmacy/orders/${order.body.id}`)
      .set("Authorization", `Bearer ${pharmacyToken}`)
      .expect(200);
    await request(app.getHttpServer())
      .post(`/api/v1/pharmacy/orders/${order.body.id}/dispense`)
      .set("Authorization", `Bearer ${pharmacyToken}`)
      .send({ items: [{ pharmacyOrderItemId: detail.body.items[0].id, lotId: lot.id, quantity: 1 }] })
      .expect(201);
    const done = await prisma.clinicalOrder.findUnique({ where: { id: order.body.id } });
    expect(done?.status).toBe("COMPLETED");
  });
});
