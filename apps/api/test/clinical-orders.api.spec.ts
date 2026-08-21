import { INestApplication, ValidationPipe } from "@nestjs/common";
import { NestFactory } from "@nestjs/core";
import cookieParser = require("cookie-parser");
import request from "supertest";
import { AppModule } from "../src/app.module";
import { PrismaClient } from "@prisma/client";

const PASSWORD = "Password123!";

describe("Clinical Orders Core", () => {
  let app: INestApplication;
  let prisma: PrismaClient;
  let receptionToken: string;
  let doctorAli: string;
  let doctorAhmed: string;
  let adminToken: string;
  let managerToken: string;
  let labToken: string;
  let radiologyToken: string;
  let nurseToken: string;
  let pharmacyToken: string;
  let orgBToken: string;
  let patientId: string;
  let otherPatientId: string;
  let departmentId: string;
  let encounterId: string;
  let orderId: string;
  let labOrderId: string;
  let labTestId: string;
  let departmentLabId: string;
  const stamp = Date.now().toString().slice(-8);
  const phone = `0574${stamp}`.slice(0, 10);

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
    adminToken = await login("admin@alnoor.local");
    managerToken = await login("manager@alnoor.local");
    labToken = await login("lab@alnoor.local");
    radiologyToken = await login("radiology@alnoor.local");
    nurseToken = await login("nurse@alnoor.local");
    pharmacyToken = await login("pharmacy@alnoor.local");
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
        fullNameAr: "مريض الطلبات",
        fullNameEn: `Order Patient ${stamp}`,
        dateOfBirth: "1985-03-03",
        gender: "MALE",
        phone,
        forceCreate: true,
      })
      .expect(201);
    patientId = patient.body.id;
    const other = await request(app.getHttpServer())
      .post("/api/v1/patients")
      .set("Authorization", `Bearer ${receptionToken}`)
      .send({
        fullNameAr: "مريض آخر",
        fullNameEn: `Other Order Patient ${stamp}`,
        dateOfBirth: "1986-04-04",
        gender: "FEMALE",
        phone: `0575${stamp}`.slice(0, 10),
        forceCreate: true,
      })
      .expect(201);
    otherPatientId = other.body.id;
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
    const labDept = await prisma.department.findFirst({
      where: { type: "LABORATORY", organizationId: enc.body.organizationId, isActive: true },
    });
    departmentLabId = labDept?.id ?? "";
  }, 60000);

  afterAll(async () => {
    try {
      const patients = await prisma.patient.findMany({
        where: { OR: [{ phone: { startsWith: "0574" } }, { phone: { startsWith: "0575" } }] },
      });
      const ids = patients.map((p) => p.id);
      if (ids.length) {
        await prisma.patientTimelineEvent.deleteMany({ where: { patientId: { in: ids } } });
        await prisma.clinicalOrder.deleteMany({ where: { patientId: { in: ids } } });
        await prisma.clinicalNote.deleteMany({ where: { encounter: { patientId: { in: ids } } } });
        await prisma.diagnosis.deleteMany({ where: { encounter: { patientId: { in: ids } } } });
        await prisma.symptom.deleteMany({ where: { encounter: { patientId: { in: ids } } } });
        await prisma.treatmentPlan.deleteMany({ where: { encounter: { patientId: { in: ids } } } });
        await prisma.vitalSign.deleteMany({ where: { patientId: { in: ids } } });
        await prisma.encounter.deleteMany({ where: { patientId: { in: ids } } });
        await prisma.appointment.deleteMany({ where: { patientId: { in: ids } } });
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

  function otherItem(name = "Follow-up instruction") {
    return [{ nameAr: "متابعة", nameEn: name, quantity: 1 }];
  }

  it("creates OTHER on own IN_PROGRESS encounter and writes PHI-free audit plus additive timeline", async () => {
    const created = await request(app.getHttpServer())
      .post("/api/v1/clinical-orders")
      .set("Authorization", `Bearer ${doctorAli}`)
      .send({
        encounterId,
        patientId,
        orderType: "OTHER",
        priority: "ROUTINE",
        items: otherItem("Rest"),
      })
      .expect(201);
    orderId = created.body.id;
    expect(created.body.patientId).toBe(patientId);
    expect(created.body.encounterId).toBe(encounterId);
    expect(created.body.orderingDoctorId).toBe(created.body.encounter.doctorId);
    expect(created.body.orderNumber).toMatch(/^ORD-\d{4}-\d{4}$/);
    const audit = await prisma.auditLog.findFirst({
      where: { entityId: orderId, action: "clinical-order.created" },
    });
    const json = JSON.stringify(audit?.newJson ?? {});
    expect(json).not.toContain("Rest");
    expect(json).not.toContain("متابعة");
    expect(audit?.newJson).toMatchObject({
      orderId,
      encounterId,
      patientId,
      orderType: "OTHER",
      priority: "ROUTINE",
    });
    expect(Object.keys(audit?.newJson as object).sort()).toEqual(
      ["encounterId", "orderId", "orderType", "patientId", "priority"].sort(),
    );
    const createdEv = await prisma.patientTimelineEvent.findFirst({
      where: { encounterId, eventType: "clinical_order.created" },
    });
    const legacy = await prisma.patientTimelineEvent.findFirst({
      where: { encounterId, eventType: "order.created.OTHER" },
    });
    expect(createdEv?.encounterId).toBe(encounterId);
    expect(createdEv?.patientId).toBe(patientId);
    expect(legacy?.encounterId).toBe(encounterId);
  });

  it("rejects OPEN, CLOSED, CANCELLED, archived, wrong patient, and other doctor", async () => {
    await prisma.encounter.update({ where: { id: encounterId }, data: { status: "OPEN" } });
    await request(app.getHttpServer())
      .post("/api/v1/clinical-orders")
      .set("Authorization", `Bearer ${doctorAli}`)
      .send({ encounterId, orderType: "OTHER", items: otherItem() })
      .expect(400);
    await prisma.encounter.update({ where: { id: encounterId }, data: { status: "IN_PROGRESS" } });

    await request(app.getHttpServer())
      .post("/api/v1/clinical-orders")
      .set("Authorization", `Bearer ${doctorAhmed}`)
      .send({ encounterId, orderType: "OTHER", items: otherItem() })
      .expect(403);

    await request(app.getHttpServer())
      .post("/api/v1/clinical-orders")
      .set("Authorization", `Bearer ${doctorAli}`)
      .send({ encounterId, patientId: otherPatientId, orderType: "OTHER", items: otherItem() })
      .expect(400);

    await request(app.getHttpServer())
      .post("/api/v1/clinical-orders")
      .set("Authorization", `Bearer ${receptionToken}`)
      .send({ encounterId, orderType: "OTHER", items: otherItem() })
      .expect(403);
    await request(app.getHttpServer())
      .post("/api/v1/clinical-orders")
      .set("Authorization", `Bearer ${managerToken}`)
      .send({ encounterId, orderType: "OTHER", items: otherItem() })
      .expect(403);
    await request(app.getHttpServer())
      .post("/api/v1/clinical-orders")
      .set("Authorization", `Bearer ${adminToken}`)
      .send({ encounterId, orderType: "OTHER", items: otherItem() })
      .expect(403);
  });

  it("rejects invalid and cross-org catalog FKs", async () => {
    await request(app.getHttpServer())
      .post("/api/v1/clinical-orders")
      .set("Authorization", `Bearer ${doctorAli}`)
      .send({
        encounterId,
        orderType: "OTHER",
        items: [{ nameAr: "أ", nameEn: "A", labTestId: labTestId }],
      })
      .expect(400);
    await request(app.getHttpServer())
      .post("/api/v1/clinical-orders")
      .set("Authorization", `Bearer ${doctorAli}`)
      .send({
        encounterId,
        orderType: "LAB",
        items: [{ nameAr: "أ", nameEn: "A", labTestId: "00000000-0000-0000-0000-000000000001" }],
      })
      .expect(400);
    const foreignOrg = await prisma.organization.create({
      data: { nameAr: "منظمة أجنبية", nameEn: `Foreign Org ${stamp}`, timezone: "Asia/Riyadh", locale: "ar" },
    });
    const foreignTest = await prisma.labTest.create({
      data: {
        organizationId: foreignOrg.id,
        code: `FX${stamp}`.slice(0, 12),
        nameAr: "تحليل أجنبي",
        nameEn: "Foreign test",
      },
    });
    await request(app.getHttpServer())
      .post("/api/v1/clinical-orders")
      .set("Authorization", `Bearer ${doctorAli}`)
      .send({
        encounterId,
        orderType: "LAB",
        items: [{ nameAr: "أ", nameEn: "A", labTestId: foreignTest.id }],
      })
      .expect(400);
    await prisma.labTest.delete({ where: { id: foreignTest.id } });
    await prisma.organization.delete({ where: { id: foreignOrg.id } });
  });

  it("redacts manager/admin GET and forbids reception", async () => {
    await request(app.getHttpServer())
      .get(`/api/v1/clinical-orders/${orderId}`)
      .set("Authorization", `Bearer ${receptionToken}`)
      .expect(403);
    for (const token of [managerToken, adminToken]) {
      const res = await request(app.getHttpServer())
        .get(`/api/v1/clinical-orders/${orderId}`)
        .set("Authorization", `Bearer ${token}`)
        .expect(200);
      expect(res.body.items).toBeUndefined();
      expect(res.body.labOrder).toBeUndefined();
      expect(res.body.pharmacyOrder).toBeUndefined();
      expect(res.body.nursingOrder).toBeUndefined();
      expect(res.body.radiologyOrder).toBeUndefined();
      expect(res.body.referralOrder).toBeUndefined();
      expect(res.body.patient?.allergies).toBeUndefined();
      expect(res.body.notes).toBeUndefined();
      expect(res.body.statusHistory).toBeUndefined();
      expect(res.body.orderNumber).toBeTruthy();
    }
    const doctorView = await request(app.getHttpServer())
      .get(`/api/v1/clinical-orders/${orderId}`)
      .set("Authorization", `Bearer ${doctorAli}`)
      .expect(200);
    expect(doctorView.body.items?.length).toBeGreaterThan(0);
  });

  it("lists and searches with pagination and filters", async () => {
    const second = await request(app.getHttpServer())
      .post("/api/v1/clinical-orders")
      .set("Authorization", `Bearer ${doctorAli}`)
      .send({ encounterId, orderType: "OTHER", priority: "STAT", items: otherItem("Second") })
      .expect(201);
    const page = await request(app.getHttpServer())
      .get("/api/v1/clinical-orders?page=1&pageSize=1")
      .set("Authorization", `Bearer ${doctorAli}`)
      .expect(200);
    expect(page.body.pageSize).toBe(1);
    expect(page.body.items).toHaveLength(1);
    expect(page.body.total).toBeGreaterThanOrEqual(2);
    const byEncounter = await request(app.getHttpServer())
      .get(`/api/v1/clinical-orders?encounterId=${encounterId}`)
      .set("Authorization", `Bearer ${doctorAli}`)
      .expect(200);
    expect(byEncounter.body.items.every((o: any) => o.encounterId === encounterId)).toBe(true);
    const byQ = await request(app.getHttpServer())
      .get(`/api/v1/clinical-orders?q=${encodeURIComponent(second.body.orderNumber)}`)
      .set("Authorization", `Bearer ${doctorAli}`)
      .expect(200);
    expect(byQ.body.items.some((o: any) => o.id === second.body.id)).toBe(true);
    const byPriority = await request(app.getHttpServer())
      .get("/api/v1/clinical-orders?priority=STAT")
      .set("Authorization", `Bearer ${doctorAli}`)
      .expect(200);
    expect(byPriority.body.items.every((o: any) => o.priority === "STAT")).toBe(true);
    const byType = await request(app.getHttpServer())
      .get("/api/v1/clinical-orders?orderType=OTHER&status=PENDING")
      .set("Authorization", `Bearer ${doctorAli}`)
      .expect(200);
    expect(byType.body.items.every((o: any) => o.orderType === "OTHER" && o.status === "PENDING")).toBe(true);
    const byPatient = await request(app.getHttpServer())
      .get(`/api/v1/clinical-orders?patientId=${patientId}`)
      .set("Authorization", `Bearer ${doctorAli}`)
      .expect(200);
    expect(byPatient.body.items.every((o: any) => o.patientId === patientId)).toBe(true);
    const byDoctor = await request(app.getHttpServer())
      .get(`/api/v1/clinical-orders?doctorId=${second.body.orderingDoctorId}`)
      .set("Authorization", `Bearer ${doctorAli}`)
      .expect(200);
    expect(byDoctor.body.items.every((o: any) => o.orderingDoctorId === second.body.orderingDoctorId)).toBe(true);
    const byDept = await request(app.getHttpServer())
      .get(`/api/v1/clinical-orders?departmentId=${second.body.departmentId}`)
      .set("Authorization", `Bearer ${doctorAli}`)
      .expect(200);
    expect(byDept.body.items.every((o: any) => o.departmentId === second.body.departmentId)).toBe(true);
    const from = encodeURIComponent("2026-01-01T00:00:00.000Z");
    const to = encodeURIComponent("2026-12-31T23:59:59.000Z");
    const byDate = await request(app.getHttpServer())
      .get(`/api/v1/clinical-orders?dateFrom=${from}&dateTo=${to}`)
      .set("Authorization", `Bearer ${doctorAli}`)
      .expect(200);
    expect(byDate.body.items.some((o: any) => o.id === second.body.id)).toBe(true);
    await request(app.getHttpServer())
      .get("/api/v1/clinical-orders")
      .set("Authorization", `Bearer ${receptionToken}`)
      .expect(403);
    const ahmedList = await request(app.getHttpServer())
      .get("/api/v1/clinical-orders")
      .set("Authorization", `Bearer ${doctorAhmed}`)
      .expect(200);
    expect(ahmedList.body.items.some((o: any) => o.id === orderId)).toBe(false);
    const pending = await request(app.getHttpServer())
      .get("/api/v1/clinical-orders/mine/pending")
      .set("Authorization", `Bearer ${doctorAli}`)
      .expect(200);
    expect(Array.isArray(pending.body)).toBe(true);
    expect(pending.body.some((o: any) => o.id === orderId)).toBe(true);
  });

  it("creates a LAB order, lets laboratory accept via existing path, and rejects illegal engine transitions", async () => {
    const lab = await request(app.getHttpServer())
      .post("/api/v1/clinical-orders")
      .set("Authorization", `Bearer ${doctorAli}`)
      .send({
        encounterId,
        orderType: "LAB",
        items: [{ nameAr: "صورة دم", nameEn: "CBC", labTestId, catalogCode: "CBC" }],
      })
      .expect(201);
    labOrderId = lab.body.id;
    expect(lab.body.orderNumber).toMatch(/^LAB-\d{4}-\d{4}$/);
    if (departmentLabId) expect(lab.body.departmentId).toBe(departmentLabId);
    await request(app.getHttpServer())
      .post(`/api/v1/laboratory/orders/${labOrderId}/accept`)
      .set("Authorization", `Bearer ${labToken}`)
      .expect(201);
    const accepted = await request(app.getHttpServer())
      .get(`/api/v1/clinical-orders/${labOrderId}`)
      .set("Authorization", `Bearer ${doctorAli}`)
      .expect(200);
    expect(accepted.body.status).toBe("ACCEPTED");
    await request(app.getHttpServer())
      .post(`/api/v1/clinical-orders/${labOrderId}/transition`)
      .set("Authorization", `Bearer ${doctorAli}`)
      .send({ toStatus: "COMPLETED" })
      .expect(400);
  });

  it("keeps existing pharmacy, nursing, and radiology department call paths", async () => {
    const meds = await request(app.getHttpServer())
      .get("/api/v1/pharmacy/catalog")
      .set("Authorization", `Bearer ${doctorAli}`)
      .expect(200);
    const medicationId = meds.body[0]?.id;
    const rx = await request(app.getHttpServer())
      .post("/api/v1/clinical-orders")
      .set("Authorization", `Bearer ${doctorAli}`)
      .send({
        encounterId,
        orderType: "PHARMACY",
        items: [
          {
            nameAr: "دواء",
            nameEn: "Med",
            medicationId,
            quantity: 1,
            metadata: { dosage: "500mg", frequency: "BID", duration: "5d" },
          },
        ],
      })
      .expect(201);
    expect(rx.body.orderNumber).toMatch(/^RX-\d{4}-\d{4}$/);
    const rxAudit = await prisma.auditLog.findFirst({
      where: { entityId: rx.body.id, action: "clinical-order.created" },
    });
    const rxJson = JSON.stringify(rxAudit?.newJson ?? {});
    expect(rxJson).not.toContain("Med");
    expect(rxJson).not.toContain("500mg");
    expect(rxJson).not.toContain("dosage");
    await request(app.getHttpServer())
      .post(`/api/v1/pharmacy/orders/${rx.body.id}/process`)
      .set("Authorization", `Bearer ${pharmacyToken}`)
      .expect(201);
    const rxAfter = await request(app.getHttpServer())
      .get(`/api/v1/clinical-orders/${rx.body.id}`)
      .set("Authorization", `Bearer ${doctorAli}`)
      .expect(200);
    expect(rxAfter.body.status).toBe("ACCEPTED");

    const procedures = await request(app.getHttpServer())
      .get("/api/v1/nursing/catalog")
      .set("Authorization", `Bearer ${doctorAli}`)
      .expect(200);
    const procedureId = procedures.body[0]?.id;
    const nursing = await request(app.getHttpServer())
      .post("/api/v1/clinical-orders")
      .set("Authorization", `Bearer ${doctorAli}`)
      .send({
        encounterId,
        orderType: "NURSING",
        items: [{ nameAr: "إجراء", nameEn: "Proc", procedureId }],
      })
      .expect(201);
    expect(nursing.body.orderNumber).toMatch(/^NUR-\d{4}-\d{4}$/);
    await request(app.getHttpServer())
      .post(`/api/v1/nursing/orders/${nursing.body.id}/accept`)
      .set("Authorization", `Bearer ${nurseToken}`)
      .expect(201);

    const studies = await request(app.getHttpServer())
      .get("/api/v1/radiology/catalog")
      .set("Authorization", `Bearer ${doctorAli}`)
      .expect(200);
    const radiologyStudyId = studies.body[0]?.id;
    const rad = await request(app.getHttpServer())
      .post("/api/v1/clinical-orders")
      .set("Authorization", `Bearer ${doctorAli}`)
      .send({
        encounterId,
        orderType: "RADIOLOGY",
        items: [{ nameAr: "أشعة", nameEn: "Xray", radiologyStudyId }],
      })
      .expect(201);
    expect(rad.body.orderNumber).toMatch(/^RAD-\d{4}-\d{4}$/);
    await request(app.getHttpServer())
      .post(`/api/v1/radiology/orders/${rad.body.id}/accept`)
      .set("Authorization", `Bearer ${radiologyToken}`)
      .expect(201);
  });

  it("allows RADIOLOGY_TECH legal Core transitions and rejects unauthorized radiology processors", async () => {
    const { ENGINE_TRANSITIONS } = await import("@mcos/shared");
    expect(ENGINE_TRANSITIONS).toEqual({
      PENDING: ["ACCEPTED", "CANCELLED", "REJECTED"],
      ACCEPTED: ["IN_PROGRESS", "CANCELLED", "REJECTED"],
      IN_PROGRESS: ["COMPLETED", "CANCELLED"],
      COMPLETED: [],
      CANCELLED: [],
      REJECTED: [],
    });

    const loginBody = await request(app.getHttpServer())
      .post("/api/v1/auth/login")
      .send({ email: "radiology@alnoor.local", password: PASSWORD })
      .expect(201);
    expect(loginBody.body.user.roles).toContain("RADIOLOGY_TECH");
    expect(loginBody.body.user.permissions).toEqual(
      expect.arrayContaining(["radiology:queue", "radiology:process", "order:read", "patient:read-limited"]),
    );
    expect(loginBody.body.user.permissions).not.toContain("user:manage");
    expect(loginBody.body.user.permissions).not.toContain("order:create");
    expect(loginBody.body.user.permissions).not.toContain("clinical-note:write");

    const studies = await request(app.getHttpServer())
      .get("/api/v1/radiology/catalog")
      .set("Authorization", `Bearer ${doctorAli}`)
      .expect(200);
    const created = await request(app.getHttpServer())
      .post("/api/v1/clinical-orders")
      .set("Authorization", `Bearer ${doctorAli}`)
      .send({
        encounterId,
        orderType: "RADIOLOGY",
        items: [{ nameAr: "صدر", nameEn: "Chest", radiologyStudyId: studies.body[0]?.id }],
      })
      .expect(201);

    await request(app.getHttpServer())
      .post(`/api/v1/clinical-orders/${created.body.id}/transition`)
      .set("Authorization", `Bearer ${doctorAli}`)
      .send({ toStatus: "ACCEPTED" })
      .expect(403);
    await request(app.getHttpServer())
      .post(`/api/v1/clinical-orders/${created.body.id}/transition`)
      .set("Authorization", `Bearer ${managerToken}`)
      .send({ toStatus: "ACCEPTED" })
      .expect(403);
    await request(app.getHttpServer())
      .post(`/api/v1/clinical-orders/${created.body.id}/transition`)
      .set("Authorization", `Bearer ${receptionToken}`)
      .send({ toStatus: "ACCEPTED" })
      .expect(403);

    await request(app.getHttpServer())
      .post(`/api/v1/clinical-orders/${created.body.id}/transition`)
      .set("Authorization", `Bearer ${radiologyToken}`)
      .send({ toStatus: "COMPLETED" })
      .expect(400);
    await request(app.getHttpServer())
      .post(`/api/v1/clinical-orders/${created.body.id}/transition`)
      .set("Authorization", `Bearer ${radiologyToken}`)
      .send({ toStatus: "ACCEPTED" })
      .expect(201);
    await request(app.getHttpServer())
      .post(`/api/v1/clinical-orders/${created.body.id}/transition`)
      .set("Authorization", `Bearer ${radiologyToken}`)
      .send({ toStatus: "IN_PROGRESS" })
      .expect(201);
    await request(app.getHttpServer())
      .post(`/api/v1/clinical-orders/${created.body.id}/transition`)
      .set("Authorization", `Bearer ${radiologyToken}`)
      .send({ toStatus: "COMPLETED" })
      .expect(201);

    const hops = await prisma.orderStatusHistory.findMany({
      where: { orderId: created.body.id },
      orderBy: { createdAt: "asc" },
    });
    expect(hops.some((h) => h.fromStatus === "PENDING" && h.toStatus === "ACCEPTED")).toBe(true);
    expect(hops.some((h) => h.fromStatus === "ACCEPTED" && h.toStatus === "IN_PROGRESS")).toBe(true);
    expect(hops.some((h) => h.fromStatus === "IN_PROGRESS" && h.toStatus === "COMPLETED")).toBe(true);
    expect(hops.some((h) => h.fromStatus === "ACCEPTED" && h.toStatus === "COMPLETED")).toBe(false);

    const adminOrder = await request(app.getHttpServer())
      .post("/api/v1/clinical-orders")
      .set("Authorization", `Bearer ${doctorAli}`)
      .send({
        encounterId,
        orderType: "RADIOLOGY",
        items: [{ nameAr: "ركبة", nameEn: "Knee", radiologyStudyId: studies.body[0]?.id }],
      })
      .expect(201);
    await request(app.getHttpServer())
      .post(`/api/v1/clinical-orders/${adminOrder.body.id}/transition`)
      .set("Authorization", `Bearer ${adminToken}`)
      .send({ toStatus: "ACCEPTED" })
      .expect(201);

    const labStillWorks = await request(app.getHttpServer())
      .post("/api/v1/clinical-orders")
      .set("Authorization", `Bearer ${doctorAli}`)
      .send({
        encounterId,
        orderType: "LAB",
        items: [{ nameAr: "صورة دم", nameEn: "CBC", labTestId, catalogCode: "CBC" }],
      })
      .expect(201);
    await request(app.getHttpServer())
      .post(`/api/v1/clinical-orders/${labStillWorks.body.id}/transition`)
      .set("Authorization", `Bearer ${labToken}`)
      .send({ toStatus: "ACCEPTED" })
      .expect(201);
  });

  it("cancels legally, writes timeline, and blocks restart", async () => {
    const toCancel = await request(app.getHttpServer())
      .post("/api/v1/clinical-orders")
      .set("Authorization", `Bearer ${doctorAli}`)
      .send({ encounterId, orderType: "OTHER", items: otherItem("Cancel me") })
      .expect(201);
    await request(app.getHttpServer())
      .post(`/api/v1/clinical-orders/${toCancel.body.id}/cancel`)
      .set("Authorization", `Bearer ${doctorAhmed}`)
      .expect(403);
    await request(app.getHttpServer())
      .post(`/api/v1/clinical-orders/${toCancel.body.id}/cancel`)
      .set("Authorization", `Bearer ${doctorAli}`)
      .send({ reason: "not needed" })
      .expect(201);
    const events = await prisma.patientTimelineEvent.findMany({
      where: { encounterId, eventType: "clinical_order.cancelled" },
    });
    expect(events.some((e) => (e.payload as any)?.orderId === toCancel.body.id)).toBe(true);
    expect(events.every((e) => e.encounterId === encounterId)).toBe(true);
    await request(app.getHttpServer())
      .post(`/api/v1/clinical-orders/${toCancel.body.id}/transition`)
      .set("Authorization", `Bearer ${doctorAli}`)
      .send({ toStatus: "ACCEPTED" })
      .expect(400);
    await request(app.getHttpServer())
      .post(`/api/v1/clinical-orders/${toCancel.body.id}/cancel`)
      .set("Authorization", `Bearer ${doctorAli}`)
      .expect(400);
    const cancelAudit = await prisma.auditLog.findFirst({
      where: { entityId: toCancel.body.id, action: "clinical-order.cancelled" },
    });
    expect(cancelAudit?.newJson).toMatchObject({
      orderId: toCancel.body.id,
      previousStatus: "PENDING",
      newStatus: "CANCELLED",
    });
    expect((cancelAudit?.newJson as any)?.actorId).toBe(toCancel.body.orderingDoctorId);
    expect(JSON.stringify(cancelAudit?.newJson ?? {})).not.toContain("Cancel me");
  });

  it("enforces version concurrency and terminal COMPLETED/REJECTED statuses", async () => {
    const stale = await request(app.getHttpServer())
      .post("/api/v1/clinical-orders")
      .set("Authorization", `Bearer ${doctorAli}`)
      .send({ encounterId, orderType: "OTHER", items: otherItem("Stale") })
      .expect(201);
    await request(app.getHttpServer())
      .post(`/api/v1/clinical-orders/${stale.body.id}/cancel`)
      .set("Authorization", `Bearer ${doctorAli}`)
      .send({ expectedVersion: stale.body.version + 99 })
      .expect(400);
    await request(app.getHttpServer())
      .post(`/api/v1/clinical-orders/${stale.body.id}/cancel`)
      .set("Authorization", `Bearer ${doctorAli}`)
      .send({ expectedVersion: stale.body.version })
      .expect(201);

    const rejected = await request(app.getHttpServer())
      .post("/api/v1/clinical-orders")
      .set("Authorization", `Bearer ${doctorAli}`)
      .send({ encounterId, orderType: "OTHER", items: otherItem("Reject") })
      .expect(201);
    await request(app.getHttpServer())
      .post(`/api/v1/clinical-orders/${rejected.body.id}/transition`)
      .set("Authorization", `Bearer ${doctorAli}`)
      .send({ toStatus: "REJECTED" })
      .expect(201);
    await request(app.getHttpServer())
      .post(`/api/v1/clinical-orders/${rejected.body.id}/transition`)
      .set("Authorization", `Bearer ${doctorAli}`)
      .send({ toStatus: "PENDING" })
      .expect(400);

    const completed = await request(app.getHttpServer())
      .post("/api/v1/clinical-orders")
      .set("Authorization", `Bearer ${doctorAli}`)
      .send({ encounterId, orderType: "OTHER", items: otherItem("Complete") })
      .expect(201);
    await prisma.clinicalOrder.update({ where: { id: completed.body.id }, data: { status: "COMPLETED" } });
    await request(app.getHttpServer())
      .post(`/api/v1/clinical-orders/${completed.body.id}/cancel`)
      .set("Authorization", `Bearer ${doctorAli}`)
      .expect(400);
    await request(app.getHttpServer())
      .post(`/api/v1/clinical-orders/${completed.body.id}/transition`)
      .set("Authorization", `Bearer ${doctorAli}`)
      .send({ toStatus: "PENDING" })
      .expect(400);
  });

  it("allows Super Admin and Center Admin break-glass cancel", async () => {
    const superToken = await login("superadmin@alnoor.local");
    const forSuper = await request(app.getHttpServer())
      .post("/api/v1/clinical-orders")
      .set("Authorization", `Bearer ${doctorAli}`)
      .send({ encounterId, orderType: "OTHER", items: otherItem("Admin cancel") })
      .expect(201);
    await request(app.getHttpServer())
      .post(`/api/v1/clinical-orders/${forSuper.body.id}/cancel`)
      .set("Authorization", `Bearer ${superToken}`)
      .expect(201);
    const forCenter = await request(app.getHttpServer())
      .post("/api/v1/clinical-orders")
      .set("Authorization", `Bearer ${doctorAli}`)
      .send({ encounterId, orderType: "OTHER", items: otherItem("Center cancel") })
      .expect(201);
    await request(app.getHttpServer())
      .post(`/api/v1/clinical-orders/${forCenter.body.id}/cancel`)
      .set("Authorization", `Bearer ${adminToken}`)
      .expect(201);
  });

  it("protects archived, closed, and cancelled encounters and isolates organizations", async () => {
    await request(app.getHttpServer())
      .post(`/api/v1/patients/${patientId}/archive`)
      .set("Authorization", `Bearer ${receptionToken}`)
      .expect(201);
    await request(app.getHttpServer())
      .post("/api/v1/clinical-orders")
      .set("Authorization", `Bearer ${doctorAli}`)
      .send({ encounterId, orderType: "OTHER", items: otherItem() })
      .expect(400);
    await request(app.getHttpServer())
      .post(`/api/v1/patients/${patientId}/restore`)
      .set("Authorization", `Bearer ${receptionToken}`)
      .expect(201);

    const closedEnc = await request(app.getHttpServer())
      .post("/api/v1/encounters")
      .set("Authorization", `Bearer ${doctorAli}`)
      .send({ patientId, departmentId, walkIn: true })
      .expect(201);
    await request(app.getHttpServer())
      .post(`/api/v1/encounters/${closedEnc.body.id}/close`)
      .set("Authorization", `Bearer ${doctorAli}`)
      .expect(201);
    await request(app.getHttpServer())
      .post("/api/v1/clinical-orders")
      .set("Authorization", `Bearer ${doctorAli}`)
      .send({ encounterId: closedEnc.body.id, orderType: "OTHER", items: otherItem() })
      .expect(400);

    const cancelledEnc = await request(app.getHttpServer())
      .post("/api/v1/encounters")
      .set("Authorization", `Bearer ${doctorAli}`)
      .send({ patientId, departmentId, walkIn: true })
      .expect(201);
    await request(app.getHttpServer())
      .post(`/api/v1/encounters/${cancelledEnc.body.id}/cancel`)
      .set("Authorization", `Bearer ${doctorAli}`)
      .expect(201);
    await request(app.getHttpServer())
      .post("/api/v1/clinical-orders")
      .set("Authorization", `Bearer ${doctorAli}`)
      .send({ encounterId: cancelledEnc.body.id, orderType: "OTHER", items: otherItem() })
      .expect(400);

    if (orgBToken) {
      const cross = await request(app.getHttpServer())
        .get(`/api/v1/clinical-orders/${orderId}`)
        .set("Authorization", `Bearer ${orgBToken}`);
      expect([403, 404]).toContain(cross.status);
      const crossCreate = await request(app.getHttpServer())
        .post("/api/v1/clinical-orders")
        .set("Authorization", `Bearer ${orgBToken}`)
        .send({ encounterId, orderType: "OTHER", items: otherItem() });
      expect([403, 404]).toContain(crossCreate.status);
      const crossCancel = await request(app.getHttpServer())
        .post(`/api/v1/clinical-orders/${orderId}/cancel`)
        .set("Authorization", `Bearer ${orgBToken}`);
      expect([403, 404]).toContain(crossCancel.status);
    }
  });

  it("does not use order:read as a write permission on transition", async () => {
    const res = await request(app.getHttpServer())
      .post(`/api/v1/clinical-orders/${orderId}/transition`)
      .set("Authorization", `Bearer ${managerToken}`)
      .send({ toStatus: "CANCELLED" });
    expect(res.status).toBe(403);
  });
});
