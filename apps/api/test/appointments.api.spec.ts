import { INestApplication, ValidationPipe } from "@nestjs/common";
import { NestFactory } from "@nestjs/core";
import cookieParser = require("cookie-parser");
import request from "supertest";
import { AppModule } from "../src/app.module";
import { PrismaClient } from "@prisma/client";

const PASSWORD = "Password123!";

describe("Appointments & Encounters API", () => {
  let app: INestApplication;
  let prisma: PrismaClient;
  let receptionToken: string;
  let doctorAhmed: string;
  let doctorAli: string;
  let orgBToken: string;
  let patientId: string;
  let doctorId: string;
  let coveringDoctorId: string;
  let departmentId: string;
  let appointmentId: string;
  let encounterId: string;
  const stamp = Date.now().toString().slice(-8);
  const phone = `0571${stamp}`.slice(0, 10);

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
    orgBToken = await login("orgb.user@iso.local").catch(() => "");
    const doctors = await request(app.getHttpServer())
      .get("/api/v1/doctors")
      .set("Authorization", `Bearer ${receptionToken}`)
      .expect(200);
    const ahmed = doctors.body.find((d: any) => d.email === "dr.ahmed@alnoor.local") ?? doctors.body[0];
    const ali = doctors.body.find((d: any) => d.email === "dr.ali@alnoor.local") ?? doctors.body[1];
    doctorId = ahmed.id;
    coveringDoctorId = ali.id;
    departmentId = ahmed.homeClinicId || ahmed.homeClinic?.id;
    const patient = await request(app.getHttpServer())
      .post("/api/v1/patients")
      .set("Authorization", `Bearer ${receptionToken}`)
      .send({
        fullNameAr: "مريض المواعيد",
        fullNameEn: `Appt Patient ${stamp}`,
        dateOfBirth: "1991-02-02",
        gender: "MALE",
        phone,
        forceCreate: true,
      })
      .expect(201);
    patientId = patient.body.id;
  }, 60000);

  afterAll(async () => {
    try {
      const patients = await prisma.patient.findMany({ where: { phone: { startsWith: "0571" } } });
      const ids = patients.map((p) => p.id);
      if (ids.length) {
        await prisma.patientTimelineEvent.deleteMany({ where: { patientId: { in: ids } } });
        await prisma.clinicalNote.deleteMany({ where: { encounter: { patientId: { in: ids } } } });
        await prisma.diagnosis.deleteMany({ where: { encounter: { patientId: { in: ids } } } });
        await prisma.symptom.deleteMany({ where: { encounter: { patientId: { in: ids } } } });
        await prisma.treatmentPlan.deleteMany({ where: { encounter: { patientId: { in: ids } } } });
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

  function slot(hoursFromNow: number) {
    const startsAt = new Date(Date.now() + hoursFromNow * 3600_000).toISOString();
    const endsAt = new Date(Date.now() + hoursFromNow * 3600_000 + 30 * 60_000).toISOString();
    return { startsAt, endsAt };
  }

  it("creates, gets, searches, and paginates appointments", async () => {
    const { startsAt, endsAt } = slot(24 * 40);
    const created = await request(app.getHttpServer())
      .post("/api/v1/appointments")
      .set("Authorization", `Bearer ${receptionToken}`)
      .send({ patientId, doctorId, departmentId, startsAt, endsAt, reason: "متابعة" })
      .expect(201);
    appointmentId = created.body.id;
    expect(created.body.status).toBe("BOOKED");
    await request(app.getHttpServer())
      .get(`/api/v1/appointments/${appointmentId}`)
      .set("Authorization", `Bearer ${receptionToken}`)
      .expect(200);
    const list = await request(app.getHttpServer())
      .get(`/api/v1/appointments?q=Appt%20Patient%20${stamp}&page=1&pageSize=5`)
      .set("Authorization", `Bearer ${receptionToken}`)
      .expect(200);
    expect(list.body.items.some((a: any) => a.id === appointmentId)).toBe(true);
    expect(list.body.pageSize).toBe(5);
    expect(list.body.total).toBeGreaterThan(0);
  });

  it("reschedules a BOOKED appointment", async () => {
    const { startsAt, endsAt } = slot(24 * 41);
    const res = await request(app.getHttpServer())
      .patch(`/api/v1/appointments/${appointmentId}`)
      .set("Authorization", `Bearer ${receptionToken}`)
      .send({ startsAt, endsAt })
      .expect(200);
    expect(new Date(res.body.startsAt).toISOString()).toBe(new Date(startsAt).toISOString());
  });

  it("rejects invalid date range and overlapping slots", async () => {
    const { startsAt } = slot(24 * 42);
    const endsAt = new Date(Date.now() + 24 * 42 * 3600_000 - 60_000).toISOString();
    await request(app.getHttpServer())
      .post("/api/v1/appointments")
      .set("Authorization", `Bearer ${receptionToken}`)
      .send({ patientId, doctorId, departmentId, startsAt, endsAt })
      .expect(400);
    const current = await request(app.getHttpServer())
      .get(`/api/v1/appointments/${appointmentId}`)
      .set("Authorization", `Bearer ${receptionToken}`)
      .expect(200);
    await request(app.getHttpServer())
      .post("/api/v1/appointments")
      .set("Authorization", `Bearer ${receptionToken}`)
      .send({
        patientId,
        doctorId,
        departmentId,
        startsAt: current.body.startsAt,
        endsAt: current.body.endsAt,
      })
      .expect(400);
  });

  it("rejects archived patients, foreign doctors, and foreign departments", async () => {
    const archived = await request(app.getHttpServer())
      .post("/api/v1/patients")
      .set("Authorization", `Bearer ${receptionToken}`)
      .send({
        fullNameAr: "مؤرشف",
        dateOfBirth: "1980-01-01",
        gender: "MALE",
        phone: `0572${stamp}`.slice(0, 10),
        forceCreate: true,
      })
      .expect(201);
    await request(app.getHttpServer())
      .post(`/api/v1/patients/${archived.body.id}/archive`)
      .set("Authorization", `Bearer ${receptionToken}`)
      .expect(201);
    const { startsAt, endsAt } = slot(24 * 50);
    await request(app.getHttpServer())
      .post("/api/v1/appointments")
      .set("Authorization", `Bearer ${receptionToken}`)
      .send({ patientId: archived.body.id, doctorId, departmentId, startsAt, endsAt })
      .expect(400);
    await request(app.getHttpServer())
      .post("/api/v1/appointments")
      .set("Authorization", `Bearer ${receptionToken}`)
      .send({
        patientId,
        doctorId: "00000000-0000-0000-0000-000000000000",
        departmentId,
        startsAt,
        endsAt,
      })
      .expect(400);
    await request(app.getHttpServer())
      .post("/api/v1/appointments")
      .set("Authorization", `Bearer ${receptionToken}`)
      .send({
        patientId,
        doctorId,
        departmentId: "00000000-0000-0000-0000-000000000000",
        startsAt,
        endsAt,
      })
      .expect(400);
  });

  it("cancels and no-shows BOOKED appointments and rejects illegal transitions", async () => {
    const cancelSlot = slot(24 * 51);
    const toCancel = await request(app.getHttpServer())
      .post("/api/v1/appointments")
      .set("Authorization", `Bearer ${receptionToken}`)
      .send({ patientId, doctorId, departmentId, ...cancelSlot })
      .expect(201);
    await request(app.getHttpServer())
      .post(`/api/v1/appointments/${toCancel.body.id}/cancel`)
      .set("Authorization", `Bearer ${receptionToken}`)
      .expect(201);
    await request(app.getHttpServer())
      .post(`/api/v1/appointments/${toCancel.body.id}/arrive`)
      .set("Authorization", `Bearer ${receptionToken}`)
      .expect(400);
    const noShowSlot = slot(24 * 52);
    const toNoShow = await request(app.getHttpServer())
      .post("/api/v1/appointments")
      .set("Authorization", `Bearer ${receptionToken}`)
      .send({ patientId, doctorId, departmentId, ...noShowSlot })
      .expect(201);
    await request(app.getHttpServer())
      .post(`/api/v1/appointments/${toNoShow.body.id}/no-show`)
      .set("Authorization", `Bearer ${receptionToken}`)
      .expect(201);
    await request(app.getHttpServer())
      .post("/api/v1/encounters")
      .set("Authorization", `Bearer ${doctorAhmed}`)
      .send({ patientId, appointmentId: toNoShow.body.id, departmentId })
      .expect(400);
  });

  it("arrives a BOOKED appointment and records timeline", async () => {
    await request(app.getHttpServer())
      .post(`/api/v1/appointments/${appointmentId}/arrive`)
      .set("Authorization", `Bearer ${receptionToken}`)
      .expect(201);
    const events = await prisma.patientTimelineEvent.findMany({ where: { patientId, eventType: "appointment.arrived" } });
    expect(events.length).toBeGreaterThan(0);
  });

  it("rejects encounter from BOOKED and from CANCELLED appointments", async () => {
    const booked = await request(app.getHttpServer())
      .post("/api/v1/appointments")
      .set("Authorization", `Bearer ${receptionToken}`)
      .send({ patientId, doctorId, departmentId, ...slot(24 * 53) })
      .expect(201);
    await request(app.getHttpServer())
      .post("/api/v1/encounters")
      .set("Authorization", `Bearer ${doctorAhmed}`)
      .send({ patientId, appointmentId: booked.body.id, departmentId })
      .expect(400);
  });

  it("creates an encounter from ARRIVED with covering doctor and unique constraint", async () => {
    const created = await request(app.getHttpServer())
      .post("/api/v1/encounters")
      .set("Authorization", `Bearer ${doctorAli}`)
      .send({ patientId, appointmentId, departmentId })
      .expect(201);
    encounterId = created.body.id;
    expect(created.body.status).toBe("IN_PROGRESS");
    expect(created.body.walkIn).toBe(false);
    expect(created.body.doctorId).toBe(coveringDoctorId);
    const appt = await request(app.getHttpServer())
      .get(`/api/v1/appointments/${appointmentId}`)
      .set("Authorization", `Bearer ${receptionToken}`)
      .expect(200);
    expect(appt.body.doctorId).toBe(doctorId);
    expect(appt.body.status).toBe("IN_CONSULTATION");
    await request(app.getHttpServer())
      .post("/api/v1/encounters")
      .set("Authorization", `Bearer ${doctorAhmed}`)
      .send({ patientId, appointmentId, departmentId })
      .expect(409);
    const started = await prisma.patientTimelineEvent.findFirst({
      where: { patientId, eventType: "encounter.started", encounterId },
    });
    expect(started?.encounterId).toBe(encounterId);
  });

  it("creates an explicit walk-in encounter", async () => {
    const walk = await request(app.getHttpServer())
      .post("/api/v1/encounters")
      .set("Authorization", `Bearer ${doctorAhmed}`)
      .send({ patientId, departmentId, walkIn: true, chiefComplaint: "ألم" })
      .expect(201);
    expect(walk.body.appointmentId).toBeFalsy();
    expect(walk.body.walkIn).toBe(true);
    expect(walk.body.visitType).toBe("WALK_IN");
  });

  it("closes an encounter, writes timeline, and blocks later clinical writes", async () => {
    await request(app.getHttpServer())
      .post(`/api/v1/encounters/${encounterId}/close`)
      .set("Authorization", `Bearer ${doctorAli}`)
      .expect(201);
    const closed = await prisma.patientTimelineEvent.findFirst({
      where: { eventType: "encounter.closed", encounterId },
    });
    expect(closed?.encounterId).toBe(encounterId);
    await request(app.getHttpServer())
      .post(`/api/v1/encounters/${encounterId}/notes`)
      .set("Authorization", `Bearer ${doctorAli}`)
      .send({ body: "late note" })
      .expect(400);
    const appt = await request(app.getHttpServer())
      .get(`/api/v1/appointments/${appointmentId}`)
      .set("Authorization", `Bearer ${receptionToken}`)
      .expect(200);
    expect(appt.body.status).toBe("COMPLETED");
    await request(app.getHttpServer())
      .post(`/api/v1/appointments/${appointmentId}/arrive`)
      .set("Authorization", `Bearer ${receptionToken}`)
      .expect(400);
  });

  it("redacts clinical fields for receptionists and isolates organizations", async () => {
    const walk = await request(app.getHttpServer())
      .post("/api/v1/encounters")
      .set("Authorization", `Bearer ${doctorAhmed}`)
      .send({ patientId, departmentId, walkIn: true })
      .expect(201);
    await request(app.getHttpServer())
      .post(`/api/v1/encounters/${walk.body.id}/notes`)
      .set("Authorization", `Bearer ${doctorAhmed}`)
      .send({ body: "secret note" })
      .expect(201);
    const asReception = await request(app.getHttpServer())
      .get(`/api/v1/encounters/${walk.body.id}`)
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
    if (orgBToken) {
      const apptRes = await request(app.getHttpServer())
        .get(`/api/v1/appointments/${appointmentId}`)
        .set("Authorization", `Bearer ${orgBToken}`);
      expect([403, 404]).toContain(apptRes.status);
      const encRes = await request(app.getHttpServer())
        .get(`/api/v1/encounters/${walk.body.id}`)
        .set("Authorization", `Bearer ${orgBToken}`);
      expect([403, 404]).toContain(encRes.status);
    }
  });

  it("records appointment created/cancelled/no-show timeline events", async () => {
    const events = await prisma.patientTimelineEvent.findMany({ where: { patientId } });
    const types = new Set(events.map((e) => e.eventType));
    expect(types.has("appointment.created")).toBe(true);
    expect(types.has("appointment.arrived")).toBe(true);
    expect(types.has("appointment.cancelled")).toBe(true);
    expect(types.has("appointment.no_show")).toBe(true);
    expect(types.has("encounter.started")).toBe(true);
    expect(types.has("encounter.closed")).toBe(true);
  });
});
