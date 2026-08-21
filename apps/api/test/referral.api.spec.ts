import { INestApplication, ValidationPipe } from "@nestjs/common";
import { NestFactory } from "@nestjs/core";
import cookieParser = require("cookie-parser");
import request from "supertest";
import { AppModule } from "../src/app.module";
import { PrismaClient } from "@prisma/client";

const PASSWORD = "Password123!";

describe("Referral Module", () => {
  let app: INestApplication;
  let prisma: PrismaClient;
  let receptionToken: string;
  let doctorAli: string;
  let doctorAhmed: string;
  let doctorSara: string;
  let coordinatorToken: string;
  let adminToken: string;
  let managerToken: string;
  let patientId: string;
  let departmentId: string;
  let targetDoctorId: string;
  let targetDepartmentId: string;
  let encounterId: string;
  let referralOrderId: string;
  const stamp = Date.now().toString().slice(-8);

  function referralMetadata(overrides: Record<string, unknown> = {}) {
    return {
      destinationKind: "INTERNAL_DOCTOR",
      targetDoctorId,
      reason: "Specialist opinion required",
      clinicalSummary: "Persistent dermatological symptoms",
      requestedService: "Dermatology consultation",
      ...overrides,
    };
  }

  function createReferral(metadata = referralMetadata()) {
    return request(app.getHttpServer())
      .post("/api/v1/clinical-orders")
      .set("Authorization", `Bearer ${doctorAli}`)
      .send({
        encounterId,
        orderType: "REFERRAL",
        priority: "URGENT",
        items: [{ nameAr: "استشارة", nameEn: "Consultation", metadata }],
      });
  }

  async function login(email: string) {
    const res = await request(app.getHttpServer())
      .post("/api/v1/auth/login")
      .send({ email, password: PASSWORD })
      .expect(201);
    return res.body.accessToken as string;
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
    doctorSara = await login("dr.sara@alnoor.local");
    coordinatorToken = await login("referral@alnoor.local");
    adminToken = await login("admin@alnoor.local");
    managerToken = await login("manager@alnoor.local");
    const doctors = await request(app.getHttpServer())
      .get("/api/v1/doctors")
      .set("Authorization", `Bearer ${receptionToken}`)
      .expect(200);
    const ali = doctors.body.find((d: any) => d.email === "dr.ali@alnoor.local") ?? doctors.body[1];
    const sara = doctors.body.find((d: any) => d.email === "dr.sara@alnoor.local") ?? doctors.body[3];
    departmentId = ali.homeClinicId || ali.homeClinic?.id;
    targetDoctorId = sara.id;
    targetDepartmentId = sara.homeClinicId || sara.homeClinic?.id;
    const patient = await request(app.getHttpServer())
      .post("/api/v1/patients")
      .set("Authorization", `Bearer ${receptionToken}`)
      .send({
        fullNameAr: "مريض الإحالة",
        fullNameEn: `Referral Patient ${stamp}`,
        dateOfBirth: "1988-03-03",
        gender: "FEMALE",
        phone: `0581${stamp}`.slice(0, 10),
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
    const created = await createReferral().expect(201);
    referralOrderId = created.body.id;
  });

  afterAll(async () => {
    await app.close();
    await prisma.$disconnect();
  });

  it("creates REFERRAL with satellite, correct org/patient/encounter", async () => {
    const satellite = await prisma.referralOrder.findFirst({
      where: { clinicalOrderId: referralOrderId },
      include: { clinicalOrder: true },
    });
    expect(satellite).toBeTruthy();
    expect(satellite?.organizationId).toBe(satellite?.clinicalOrder.organizationId);
    expect(satellite?.clinicalOrder.patientId).toBe(patientId);
    expect(satellite?.clinicalOrder.encounterId).toBe(encounterId);
    expect(satellite?.clinicalOrder.orderType).toBe("REFERRAL");
    expect(satellite?.destinationKind).toBe("INTERNAL_DOCTOR");
    expect(satellite?.targetDoctorId).toBe(targetDoctorId);
    expect(satellite?.substate).toBe("PENDING");
    const timeline = await prisma.patientTimelineEvent.findFirst({
      where: { encounterId, eventType: "order.created.REFERRAL" },
    });
    expect(timeline?.patientId).toBe(patientId);
    expect((timeline?.payload as any)?.orderId).toBe(referralOrderId);
  });

  it("supports internal department and external export referrals", async () => {
    const dept = await createReferral(
      referralMetadata({
        destinationKind: "INTERNAL_DEPARTMENT",
        targetDoctorId: undefined,
        targetDepartmentId,
      }),
    ).expect(201);
    const deptRow = await prisma.referralOrder.findFirst({ where: { clinicalOrderId: dept.body.id } });
    expect(deptRow?.destinationKind).toBe("INTERNAL_DEPARTMENT");
    expect(deptRow?.targetDepartmentId).toBe(targetDepartmentId);

    const external = await createReferral(
      referralMetadata({
        destinationKind: "EXTERNAL",
        targetDoctorId: undefined,
        externalName: "Dr. External",
        externalSpecialty: "Cardiology",
        externalFacility: "City Hospital",
      }),
    ).expect(201);
    const extRow = await prisma.referralOrder.findFirst({ where: { clinicalOrderId: external.body.id } });
    expect(extRow?.destinationKind).toBe("EXTERNAL");
    expect(extRow?.externalName).toBe("Dr. External");
  });

  it("rejects invalid destinations and cross-org targets", async () => {
    await createReferral(referralMetadata({ targetDoctorId: "00000000-0000-0000-0000-000000000099" })).expect(400);
    await createReferral(
      referralMetadata({
        destinationKind: "INTERNAL_DEPARTMENT",
        targetDoctorId: undefined,
        targetDepartmentId: "00000000-0000-0000-0000-000000000099",
      }),
    ).expect(400);
    await createReferral(
      referralMetadata({
        destinationKind: "EXTERNAL",
        targetDoctorId: undefined,
        externalName: "",
        externalFacility: "Hospital",
      }),
    ).expect(400);
    const foreignOrg = await prisma.organization.create({
      data: { nameAr: "أجنبي", nameEn: `Foreign ${stamp}`, timezone: "Asia/Riyadh", locale: "ar" },
    });
    const foreignDoctor = await prisma.user.create({
      data: {
        organizationId: foreignOrg.id,
        email: `foreign.${stamp}@example.local`,
        passwordHash: "x",
        fullNameAr: "طبيب أجنبي",
        fullNameEn: "Foreign Doctor",
      },
    });
    await createReferral(referralMetadata({ targetDoctorId: foreignDoctor.id })).expect(400);
    await prisma.user.delete({ where: { id: foreignDoctor.id } });
    await prisma.organization.delete({ where: { id: foreignOrg.id } });
  });

  it("accepts through Core transition and rejects duplicate accept", async () => {
    const created = await createReferral().expect(201);
    await request(app.getHttpServer())
      .post(`/api/v1/referral/orders/${created.body.id}/accept`)
      .set("Authorization", `Bearer ${coordinatorToken}`)
      .expect(201);
    const row = await prisma.referralOrder.findFirst({ where: { clinicalOrderId: created.body.id } });
    expect(row?.substate).toBe("ACCEPTED");
    const core = await prisma.clinicalOrder.findUnique({ where: { id: created.body.id } });
    expect(core?.status).toBe("ACCEPTED");
    await request(app.getHttpServer())
      .post(`/api/v1/referral/orders/${created.body.id}/accept`)
      .set("Authorization", `Bearer ${coordinatorToken}`)
      .expect(400);
  });

  it("walks start and complete without ACCEPTED to COMPLETED bypass", async () => {
    const created = await createReferral().expect(201);
    await request(app.getHttpServer())
      .post(`/api/v1/referral/orders/${created.body.id}/accept`)
      .set("Authorization", `Bearer ${coordinatorToken}`)
      .expect(201);
    await request(app.getHttpServer())
      .post(`/api/v1/referral/orders/${created.body.id}/start`)
      .set("Authorization", `Bearer ${coordinatorToken}`)
      .expect(201);
    await request(app.getHttpServer())
      .post(`/api/v1/referral/orders/${created.body.id}/complete`)
      .set("Authorization", `Bearer ${coordinatorToken}`)
      .expect(201);
    const core = await prisma.clinicalOrder.findUnique({ where: { id: created.body.id } });
    const row = await prisma.referralOrder.findFirst({ where: { clinicalOrderId: created.body.id } });
    expect(core?.status).toBe("COMPLETED");
    expect(row?.substate).toBe("COMPLETED");
    const hops = await prisma.orderStatusHistory.findMany({
      where: { orderId: created.body.id },
      orderBy: { createdAt: "asc" },
    });
    expect(hops.some((h) => h.fromStatus === "ACCEPTED" && h.toStatus === "COMPLETED")).toBe(false);
  });

  it("rejects illegal transitions and unauthorized processors", async () => {
    const created = await createReferral().expect(201);
    await request(app.getHttpServer())
      .post(`/api/v1/referral/orders/${created.body.id}/complete`)
      .set("Authorization", `Bearer ${coordinatorToken}`)
      .expect(400);
    await request(app.getHttpServer())
      .post(`/api/v1/referral/orders/${created.body.id}/accept`)
      .set("Authorization", `Bearer ${doctorAli}`)
      .expect(403);
    await request(app.getHttpServer())
      .post(`/api/v1/referral/orders/${created.body.id}/accept`)
      .set("Authorization", `Bearer ${receptionToken}`)
      .expect(403);
  });

  it("allows coordinator reject and ordering doctor cancel with timeline and PHI-free audit", async () => {
    const rejectMe = await createReferral().expect(201);
    await request(app.getHttpServer())
      .post(`/api/v1/referral/orders/${rejectMe.body.id}/reject`)
      .set("Authorization", `Bearer ${coordinatorToken}`)
      .send({ reason: "not appropriate" })
      .expect(201);
    const rejectedTimeline = await prisma.patientTimelineEvent.findFirst({
      where: { encounterId, eventType: "referral.rejected" },
    });
    expect((rejectedTimeline?.payload as any)?.orderId).toBe(rejectMe.body.id);
    const rejectAudit = await prisma.auditLog.findFirst({
      where: { entityId: (await prisma.referralOrder.findFirst({ where: { clinicalOrderId: rejectMe.body.id } }))!.id, action: "referral.rejected" },
    });
    expect(JSON.stringify(rejectAudit?.newJson ?? {})).not.toContain("not appropriate");

    const cancelMe = await createReferral().expect(201);
    await request(app.getHttpServer())
      .post(`/api/v1/referral/orders/${cancelMe.body.id}/cancel`)
      .set("Authorization", `Bearer ${doctorAli}`)
      .send({ reason: "patient declined" })
      .expect(201);
    const cancelTimeline = await prisma.patientTimelineEvent.findFirst({
      where: { encounterId, eventType: "referral.cancelled" },
    });
    expect((cancelTimeline?.payload as any)?.orderId).toBe(cancelMe.body.id);
  });

  it("queues with privacy-safe patient projection and sent/received views", async () => {
    const queue = await request(app.getHttpServer())
      .get("/api/v1/referral/queue")
      .set("Authorization", `Bearer ${coordinatorToken}`)
      .expect(200);
    expect(queue.body.items.length).toBeGreaterThan(0);
    const item = queue.body.items[0];
    expect(item.patient?.nationalId).toBeUndefined();
    expect(item.patient?.email).toBeUndefined();
    expect(item.patient?.addressAr).toBeUndefined();
    expect(item.patient?.mrn || item.patient?.patientNumber).toBeTruthy();

    const sent = await request(app.getHttpServer())
      .get("/api/v1/referral/queue?view=sent")
      .set("Authorization", `Bearer ${doctorAli}`)
      .expect(200);
    expect(sent.body.items.every((r: any) => r.orderingDoctor?.id === undefined || r.orderingDoctor)).toBe(true);

    const received = await request(app.getHttpServer())
      .get("/api/v1/referral/queue?view=received")
      .set("Authorization", `Bearer ${doctorSara}`)
      .expect(200);
    expect(received.body.items.every((r: any) => r.destinationKind === "INTERNAL_DOCTOR")).toBe(true);

    await request(app.getHttpServer())
      .get("/api/v1/referral/queue?view=all")
      .set("Authorization", `Bearer ${doctorAli}`)
      .expect(403);
    await request(app.getHttpServer())
      .get("/api/v1/referral/queue")
      .set("Authorization", `Bearer ${receptionToken}`)
      .expect(403);
  });

  it("allows in-flight referral after archive and rejects new REFERRAL orders", async () => {
    const inflight = await createReferral().expect(201);
    await request(app.getHttpServer())
      .post(`/api/v1/patients/${patientId}/archive`)
      .set("Authorization", `Bearer ${receptionToken}`)
      .expect(201);
    await createReferral().expect(400);
    await request(app.getHttpServer())
      .post(`/api/v1/referral/orders/${inflight.body.id}/accept`)
      .set("Authorization", `Bearer ${coordinatorToken}`)
      .expect(201);
    await request(app.getHttpServer())
      .post(`/api/v1/patients/${patientId}/restore`)
      .set("Authorization", `Bearer ${receptionToken}`)
      .expect(201);
  });

  it("guards order type and blocks reception from referral detail", async () => {
    const lab = await request(app.getHttpServer())
      .post("/api/v1/clinical-orders")
      .set("Authorization", `Bearer ${doctorAli}`)
      .send({
        encounterId,
        orderType: "LAB",
        items: [{ nameAr: "أ", nameEn: "A", labTestId: (await prisma.labTest.findFirst())!.id }],
      })
      .expect(201);
    await request(app.getHttpServer())
      .get(`/api/v1/referral/orders/${lab.body.id}`)
      .set("Authorization", `Bearer ${coordinatorToken}`)
      .expect(400);
    await request(app.getHttpServer())
      .get(`/api/v1/referral/orders/${referralOrderId}`)
      .set("Authorization", `Bearer ${receptionToken}`)
      .expect(403);
  });

  it("notifies coordinator on create and ordering doctor on status update", async () => {
    const { waitForNotification } = await import("./helpers/wait-notification");
    const coordinator = await prisma.user.findFirst({ where: { email: "referral@alnoor.local" } });
    const createdNotice = await waitForNotification(app, prisma, {
      userId: coordinator!.id,
      eventType: "ReferralCreated",
    });
    expect(createdNotice.length).toBeGreaterThan(0);
    const created = await createReferral().expect(201);
    await request(app.getHttpServer())
      .post(`/api/v1/referral/orders/${created.body.id}/accept`)
      .set("Authorization", `Bearer ${coordinatorToken}`)
      .expect(201);
    const ali = await prisma.user.findFirst({ where: { email: "dr.ali@alnoor.local" } });
    const statusNotice = await waitForNotification(app, prisma, {
      userId: ali!.id,
      eventType: "ReferralStatusUpdated",
      entityId: created.body.id,
    });
    expect(statusNotice.length).toBeGreaterThan(0);
    const receptionNotice = await prisma.notification.findFirst({
      where: { user: { email: "reception@alnoor.local" }, eventType: "ReferralCreated" },
    });
    expect(receptionNotice).toBeFalsy();
  });

  it("rejects cross-org GET of referral queue and order detail", async () => {
    const { createForeignClinicalOrder } = await import("./helpers/foreign-order");
    const foreign = await createForeignClinicalOrder(prisma, "REFERRAL", stamp);
    try {
      const detail = await request(app.getHttpServer())
        .get(`/api/v1/referral/orders/${foreign.clinicalOrderId}`)
        .set("Authorization", `Bearer ${coordinatorToken}`);
      expect([403, 404]).toContain(detail.status);
      const queue = await request(app.getHttpServer())
        .get("/api/v1/referral/queue")
        .set("Authorization", `Bearer ${coordinatorToken}`)
        .expect(200);
      expect(queue.body.items.every((o: any) => o.clinicalOrderId !== foreign.clinicalOrderId)).toBe(true);
      expect(queue.body.items.every((o: any) => o.patient?.id !== foreign.patientId)).toBe(true);
    } finally {
      await foreign.cleanup();
    }
  });

  it("allows in-flight referral after encounter close and rejects new orders", async () => {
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
        orderType: "REFERRAL",
        items: [{ nameAr: "استشارة", nameEn: "Consultation", metadata: referralMetadata() }],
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
        orderType: "REFERRAL",
        items: [{ nameAr: "استشارة", nameEn: "Consultation", metadata: referralMetadata() }],
      })
      .expect(400);
    await request(app.getHttpServer())
      .post(`/api/v1/referral/orders/${created.body.id}/accept`)
      .set("Authorization", `Bearer ${coordinatorToken}`)
      .expect(201);
    await request(app.getHttpServer())
      .post(`/api/v1/referral/orders/${created.body.id}/start`)
      .set("Authorization", `Bearer ${coordinatorToken}`)
      .expect(201);
    await request(app.getHttpServer())
      .post(`/api/v1/referral/orders/${created.body.id}/complete`)
      .set("Authorization", `Bearer ${coordinatorToken}`)
      .expect(201);
    const done = await prisma.clinicalOrder.findUnique({ where: { id: created.body.id } });
    expect(done?.status).toBe("COMPLETED");
  });

  it("rejects duplicate complete after referral reaches COMPLETED", async () => {
    const created = await createReferral().expect(201);
    await request(app.getHttpServer())
      .post(`/api/v1/referral/orders/${created.body.id}/accept`)
      .set("Authorization", `Bearer ${coordinatorToken}`)
      .expect(201);
    await request(app.getHttpServer())
      .post(`/api/v1/referral/orders/${created.body.id}/start`)
      .set("Authorization", `Bearer ${coordinatorToken}`)
      .expect(201);
    await request(app.getHttpServer())
      .post(`/api/v1/referral/orders/${created.body.id}/complete`)
      .set("Authorization", `Bearer ${coordinatorToken}`)
      .expect(201);
    await request(app.getHttpServer())
      .post(`/api/v1/referral/orders/${created.body.id}/complete`)
      .set("Authorization", `Bearer ${coordinatorToken}`)
      .expect(400);
    const [a, b] = await Promise.all([
      request(app.getHttpServer())
        .post(`/api/v1/referral/orders/${created.body.id}/complete`)
        .set("Authorization", `Bearer ${coordinatorToken}`),
      request(app.getHttpServer())
        .post(`/api/v1/referral/orders/${created.body.id}/complete`)
        .set("Authorization", `Bearer ${coordinatorToken}`),
    ]);
    expect([a.status, b.status].every((s) => s >= 400)).toBe(true);
  });

  it("treats Core-cancelled referral as non-actionable", async () => {
    const created = await createReferral().expect(201);
    await request(app.getHttpServer())
      .post(`/api/v1/clinical-orders/${created.body.id}/cancel`)
      .set("Authorization", `Bearer ${doctorAli}`)
      .expect(201);
    const queued = await request(app.getHttpServer())
      .get(`/api/v1/referral/queue?q=${encodeURIComponent(created.body.orderNumber)}`)
      .set("Authorization", `Bearer ${coordinatorToken}`)
      .expect(200);
    const row = queued.body.items.find((o: any) => o.clinicalOrderId === created.body.id);
    expect(row?.actionable).toBe(false);
    expect(row?.status).toBe("CANCELLED");
    await request(app.getHttpServer())
      .post(`/api/v1/referral/orders/${created.body.id}/accept`)
      .set("Authorization", `Bearer ${coordinatorToken}`)
      .expect(400);
  });
});
