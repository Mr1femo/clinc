import { INestApplication, ValidationPipe } from "@nestjs/common";
import { NestFactory } from "@nestjs/core";
import cookieParser = require("cookie-parser");
import request from "supertest";
import { AppModule } from "../src/app.module";
import { PrismaClient } from "@prisma/client";
import { NotificationsService } from "../src/notifications/notifications.service";
import { OutboxService } from "../src/common/outbox/outbox.service";
import { waitForNotification } from "./helpers/wait-notification";

const PASSWORD = "Password123!";

describe("Phase E — appointment & pharmacy notifications (outbox)", () => {
  let app: INestApplication;
  let prisma: PrismaClient;
  let notifications: NotificationsService;
  let outbox: OutboxService;
  let receptionToken: string;
  let doctorToken: string;
  let pharmacyToken: string;
  let labToken: string;
  let radiologyToken: string;
  let referralToken: string;
  let adminToken: string;
  let doctorId: string;
  let patientId: string;
  let departmentId: string;
  let orgId: string;
  const stamp = Date.now().toString().slice(-8);
  const createdApptIds: string[] = [];

  async function login(email: string) {
    const res = await request(app.getHttpServer()).post("/api/v1/auth/login").send({ email, password: PASSWORD });
    if (res.status !== 201) throw new Error(`login ${email} ${res.status}`);
    return res.body.accessToken as string;
  }

  beforeAll(async () => {
    prisma = new PrismaClient();
    app = await NestFactory.create(AppModule, { logger: false });
    app.setGlobalPrefix("api/v1");
    app.use(cookieParser());
    app.useGlobalPipes(new ValidationPipe({ whitelist: true, transform: true, forbidNonWhitelisted: true }));
    await app.init();
    notifications = app.get(NotificationsService);
    outbox = app.get(OutboxService);

    receptionToken = await login("reception@alnoor.local");
    doctorToken = await login("dr.ali@alnoor.local");
    pharmacyToken = await login("pharmacy@alnoor.local");
    labToken = await login("lab@alnoor.local");
    radiologyToken = await login("radiology@alnoor.local");
    referralToken = await login("referral@alnoor.local");
    adminToken = await login("admin@alnoor.local");

    const doctor = await prisma.user.findUnique({ where: { email: "dr.ali@alnoor.local" } });
    doctorId = doctor!.id;
    orgId = doctor!.organizationId!;
    const dept = await prisma.department.findFirst({ where: { organizationId: orgId, isActive: true } });
    departmentId = dept!.id;
    const patient = await prisma.patient.findFirst({ where: { organizationId: orgId, status: "ACTIVE" } });
    patientId = patient!.id;
  }, 90000);

  afterAll(async () => {
    try {
      if (createdApptIds.length) {
        await prisma.notification.deleteMany({ where: { entityId: { in: createdApptIds } } });
        for (const id of createdApptIds) {
          await prisma.outboxEvent.deleteMany({
            where: { payload: { path: ["appointmentId"], equals: id } },
          });
        }
        await prisma.appointment.deleteMany({ where: { id: { in: createdApptIds } } });
      }
    } finally {
      await app.close();
      await prisma.$disconnect();
    }
  });

  async function bookAppointment(startsAt: Date) {
    const res = await request(app.getHttpServer())
      .post("/api/v1/appointments")
      .set("Authorization", `Bearer ${receptionToken}`)
      .send({
        patientId,
        doctorId,
        departmentId,
        startsAt: startsAt.toISOString(),
        endsAt: new Date(startsAt.getTime() + 30 * 60_000).toISOString(),
        reason: `PhaseE ${stamp}`,
      })
      .expect(201);
    createdApptIds.push(res.body.id);
    return res.body;
  }

  it("AppointmentCreated notifies doctor, not reception", async () => {
    const appt = await bookAppointment(new Date(Date.now() + 3 * 24 * 60 * 60_000));
    const notices = await waitForNotification(app, prisma, {
      userId: doctorId,
      eventType: "AppointmentCreated",
      entityId: appt.id,
    });
    expect(notices.length).toBeGreaterThanOrEqual(1);
    expect(JSON.stringify(notices[0])).not.toMatch(/nationalId/i);
    expect(notices[0].bodyEn).not.toContain(patientId);

    const reception = await prisma.user.findUnique({ where: { email: "reception@alnoor.local" } });
    const receptionNotice = await prisma.notification.findFirst({
      where: { userId: reception!.id, eventType: "AppointmentCreated", entityId: appt.id },
    });
    expect(receptionNotice).toBeFalsy();
  });

  it("AppointmentArrived notifies doctor", async () => {
    const appt = await bookAppointment(new Date(Date.now() + 4 * 24 * 60 * 60_000));
    await waitForNotification(app, prisma, { userId: doctorId, eventType: "AppointmentCreated", entityId: appt.id });
    await request(app.getHttpServer())
      .post(`/api/v1/appointments/${appt.id}/arrive`)
      .set("Authorization", `Bearer ${receptionToken}`)
      .expect(201);
    const notices = await waitForNotification(app, prisma, {
      userId: doctorId,
      eventType: "AppointmentArrived",
      entityId: appt.id,
    });
    expect(notices.length).toBeGreaterThanOrEqual(1);
  });

  it("AppointmentCancelled notifies doctor", async () => {
    const appt = await bookAppointment(new Date(Date.now() + 4.5 * 24 * 60 * 60_000));
    await waitForNotification(app, prisma, { userId: doctorId, eventType: "AppointmentCreated", entityId: appt.id });
    await request(app.getHttpServer())
      .post(`/api/v1/appointments/${appt.id}/cancel`)
      .set("Authorization", `Bearer ${receptionToken}`)
      .expect(201);
    const notices = await waitForNotification(app, prisma, {
      userId: doctorId,
      eventType: "AppointmentCancelled",
      entityId: appt.id,
    });
    expect(notices.length).toBeGreaterThanOrEqual(1);
  });

  it("AppointmentNoShow notifies doctor", async () => {
    const appt = await bookAppointment(new Date(Date.now() + 5 * 24 * 60 * 60_000));
    await waitForNotification(app, prisma, { userId: doctorId, eventType: "AppointmentCreated", entityId: appt.id });
    await request(app.getHttpServer())
      .post(`/api/v1/appointments/${appt.id}/no-show`)
      .set("Authorization", `Bearer ${receptionToken}`)
      .expect(201);
    const notices = await waitForNotification(app, prisma, {
      userId: doctorId,
      eventType: "AppointmentNoShow",
      entityId: appt.id,
    });
    expect(notices.length).toBeGreaterThanOrEqual(1);
  });

  it("duplicate enqueue does not create duplicate outbox or notification", async () => {
    const apptId = `dedupe-${stamp}`;
    await outbox.enqueue(orgId, "AppointmentCreated", { appointmentId: apptId, doctorId });
    await outbox.enqueue(orgId, "AppointmentCreated", { appointmentId: apptId, doctorId });
    const events = await prisma.outboxEvent.findMany({
      where: {
        organizationId: orgId,
        eventType: "AppointmentCreated",
        payload: { path: ["appointmentId"], equals: apptId },
      },
    });
    expect(events.length).toBe(1);
    await notifications.processOutbox();
    await notifications.processOutbox();
    const notices = await prisma.notification.findMany({
      where: { userId: doctorId, eventType: "AppointmentCreated", entityId: apptId },
    });
    expect(notices.length).toBe(1);
    await prisma.notification.deleteMany({ where: { entityId: apptId } });
    await prisma.outboxEvent.deleteMany({ where: { id: { in: events.map((e) => e.id) } } });
  });

  it("failed outbox event remains FAILED after attempt ceiling (not deleted)", async () => {
    const badId = `fail-${stamp}`;
    const created = await prisma.outboxEvent.create({
      data: {
        organizationId: orgId,
        eventType: "AppointmentCreated",
        payload: { appointmentId: badId, doctorId },
        status: "FAILED",
        attempts: 5,
      },
    });
    await notifications.processOutbox();
    const exhausted = await prisma.outboxEvent.findUnique({ where: { id: created.id } });
    expect(exhausted).toBeTruthy();
    expect(exhausted!.status).toBe("FAILED");
    expect(exhausted!.attempts).toBeGreaterThanOrEqual(5);
    await prisma.outboxEvent.delete({ where: { id: created.id } });
  });

  it("cross-org isolation: doctor outside org is not notified", async () => {
    const foreignOrg = await prisma.organization.findFirst({ where: { id: { not: orgId } } });
    if (!foreignOrg) return;
    const foreignDoctor = await prisma.user.findFirst({
      where: {
        organizationId: foreignOrg.id,
        userRoles: { some: { role: { key: "DOCTOR" } } },
      },
    });
    if (!foreignDoctor) return;
    const apptId = `iso-${stamp}`;
    await outbox.enqueue(orgId, "AppointmentCreated", {
      appointmentId: apptId,
      doctorId: foreignDoctor.id,
    });
    await notifications.processOutbox();
    const leak = await prisma.notification.findFirst({
      where: { userId: foreignDoctor.id, eventType: "AppointmentCreated", entityId: apptId },
    });
    expect(leak).toBeFalsy();
    await prisma.outboxEvent.deleteMany({
      where: { payload: { path: ["appointmentId"], equals: apptId } },
    });
  });

  it("notifications list is accessible for specialty and admin roles", async () => {
    for (const token of [
      doctorToken,
      receptionToken,
      pharmacyToken,
      labToken,
      radiologyToken,
      referralToken,
      adminToken,
    ]) {
      await request(app.getHttpServer())
        .get("/api/v1/notifications")
        .set("Authorization", `Bearer ${token}`)
        .expect(200);
    }
  });

  it("PrescriptionPartiallyDispensed notifies ordering doctor once; not reception", async () => {
    const orderId = `rx-partial-${stamp}`;
    await outbox.enqueue(orgId, "PrescriptionPartiallyDispensed", { orderId, doctorId });
    await outbox.enqueue(orgId, "PrescriptionPartiallyDispensed", { orderId, doctorId });
    const events = await prisma.outboxEvent.findMany({
      where: {
        eventType: "PrescriptionPartiallyDispensed",
        payload: { path: ["orderId"], equals: orderId },
      },
    });
    expect(events.length).toBe(1);
    await notifications.processOutbox();
    const notices = await prisma.notification.findMany({
      where: { userId: doctorId, eventType: "PrescriptionPartiallyDispensed", entityId: orderId },
    });
    expect(notices.length).toBe(1);
    expect(notices[0].titleEn.toLowerCase()).toContain("partial");
    const reception = await prisma.user.findUnique({ where: { email: "reception@alnoor.local" } });
    const receptionLeak = await prisma.notification.findFirst({
      where: { userId: reception!.id, eventType: "PrescriptionPartiallyDispensed", entityId: orderId },
    });
    expect(receptionLeak).toBeFalsy();
    await prisma.notification.deleteMany({ where: { entityId: orderId } });
    await prisma.outboxEvent.deleteMany({ where: { id: { in: events.map((e) => e.id) } } });
  });
});
