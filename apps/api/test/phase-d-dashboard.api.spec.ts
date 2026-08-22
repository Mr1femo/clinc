import { INestApplication, ValidationPipe } from "@nestjs/common";
import { NestFactory } from "@nestjs/core";
import cookieParser = require("cookie-parser");
import request from "supertest";
import { AppModule } from "../src/app.module";
import { PrismaClient } from "@prisma/client";
import { addDaysYmd, dayRangeInTimeZone, ymdInTimeZone } from "../src/common/org-day";

const PASSWORD = "Password123!";

describe("Phase D — dashboard KPI accuracy & specialty homes", () => {
  let app: INestApplication;
  let prisma: PrismaClient;
  let receptionToken: string;
  let doctorToken: string;
  let managerToken: string;
  let adminToken: string;
  let radiologyToken: string;
  let referralToken: string;
  let orgAId: string;
  let orgBId: string;
  let doctorId: string;
  let patientId: string;
  let deptId: string;
  let encounterId: string;
  const stamp = Date.now().toString().slice(-8);
  const createdApptIds: string[] = [];
  const createdRadIds: string[] = [];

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

    receptionToken = await login("reception@alnoor.local");
    doctorToken = await login("dr.ali@alnoor.local");
    managerToken = await login("manager@alnoor.local");
    adminToken = await login("admin@alnoor.local");
    radiologyToken = await login("radiology@alnoor.local");
    referralToken = await login("referral@alnoor.local");

    const org = await prisma.organization.findFirst({ where: { nameEn: "Al-Noor Medical Center" } });
    orgAId = org!.id;
    const doctor = await prisma.user.findUnique({ where: { email: "dr.ali@alnoor.local" } });
    doctorId = doctor!.id;
    const patient = await prisma.patient.findFirst({ where: { organizationId: orgAId, status: "ACTIVE" } });
    patientId = patient!.id;
    const dept = await prisma.department.findFirst({ where: { organizationId: orgAId, isActive: true } });
    deptId = dept!.id;
    let encounter = await prisma.encounter.findFirst({ where: { organizationId: orgAId, patientId } });
    if (!encounter) {
      encounter = await prisma.encounter.create({
        data: {
          organizationId: orgAId,
          patientId,
          doctorId,
          departmentId: deptId,
          status: "OPEN",
          startedAt: new Date(),
        },
      });
    }
    encounterId = encounter.id;

    let orgB = await prisma.organization.findFirst({ where: { nameEn: "PhaseD Isolation B" } });
    if (!orgB) {
      orgB = await prisma.organization.create({
        data: { nameAr: "عزل د", nameEn: "PhaseD Isolation B", timezone: "Asia/Riyadh" },
      });
    }
    orgBId = orgB.id;
  }, 90000);

  afterAll(async () => {
    try {
      if (createdApptIds.length) {
        await prisma.appointment.deleteMany({ where: { id: { in: createdApptIds } } });
      }
      await prisma.radiologyOrder.deleteMany({
        where: { clinicalOrder: { orderNumber: { contains: `PD${stamp}` } } },
      });
      await prisma.referralOrder.deleteMany({
        where: { clinicalOrder: { orderNumber: { contains: `PD${stamp}` } } },
      });
      await prisma.clinicalOrderItem.deleteMany({
        where: { order: { orderNumber: { contains: `PD${stamp}` } } },
      });
      await prisma.clinicalOrder.deleteMany({ where: { orderNumber: { contains: `PD${stamp}` } } });
      if (orgBId) {
        await prisma.appointment.deleteMany({ where: { organizationId: orgBId } });
        await prisma.patient.deleteMany({ where: { organizationId: orgBId } });
        await prisma.department.deleteMany({ where: { organizationId: orgBId } });
        await prisma.user.deleteMany({ where: { organizationId: orgBId } });
        await prisma.organization.delete({ where: { id: orgBId } }).catch(() => undefined);
      }
    } finally {
      await app.close();
      await prisma.$disconnect();
    }
  });

  it("reception appointmentCount exceeds items.length when over DAY_TAKE and excludes tomorrow", async () => {
    const org = await prisma.organization.findUnique({ where: { id: orgAId } });
    const tz = org?.timezone || "Asia/Riyadh";
    const today = ymdInTimeZone(new Date(), tz);
    const tomorrow = addDaysYmd(today, 1);
    const { start, end } = dayRangeInTimeZone(today, tz);
    const { start: tomStart } = dayRangeInTimeZone(tomorrow, tz);

    // Seed 105 appointments today for reception org-wide (DAY_TAKE=100)
    for (let i = 0; i < 105; i++) {
      const startsAt = new Date(start.getTime() + (i + 1) * 60_000);
      if (startsAt >= end) break;
      const appt = await prisma.appointment.create({
        data: {
          organizationId: orgAId,
          patientId,
          doctorId,
          departmentId: deptId,
          startsAt,
          endsAt: new Date(startsAt.getTime() + 15 * 60_000),
          status: "BOOKED",
          reason: `PhaseD-today-${stamp}-${i}`,
        },
      });
      createdApptIds.push(appt.id);
    }

    // Tomorrow must not inflate today
    const tom = await prisma.appointment.create({
      data: {
        organizationId: orgAId,
        patientId,
        doctorId,
        departmentId: deptId,
        startsAt: new Date(tomStart.getTime() + 2 * 60 * 60_000),
        endsAt: new Date(tomStart.getTime() + 2.5 * 60 * 60_000),
        status: "BOOKED",
        reason: `PhaseD-tomorrow-${stamp}`,
      },
    });
    createdApptIds.push(tom.id);

    const expectedToday = await prisma.appointment.count({
      where: { organizationId: orgAId, startsAt: { gte: start, lt: end } },
    });

    const res = await request(app.getHttpServer())
      .get("/api/v1/reports/reception")
      .set("Authorization", `Bearer ${receptionToken}`)
      .expect(200);

    expect(res.body.appointments.length).toBeLessThanOrEqual(100);
    expect(res.body.appointmentCount).toBe(expectedToday);
    expect(res.body.appointmentCount).toBeGreaterThan(res.body.appointments.length);
    expect(res.body.appointments.every((a: any) => a.id !== tom.id)).toBe(true);
    expect(res.body.bookedCount).toBeGreaterThanOrEqual(res.body.booked.length);
  });

  it("doctor today uses org timezone end bound (future days excluded)", async () => {
    const org = await prisma.organization.findUnique({ where: { id: orgAId } });
    const tz = org?.timezone || "Asia/Riyadh";
    const today = ymdInTimeZone(new Date(), tz);
    const { start, end } = dayRangeInTimeZone(today, tz);

    const res = await request(app.getHttpServer())
      .get("/api/v1/reports/doctor")
      .set("Authorization", `Bearer ${doctorToken}`)
      .expect(200);

    expect(res.body.appointmentCount).toBeDefined();
    for (const a of res.body.appointments) {
      const t = new Date(a.startsAt).getTime();
      expect(t).toBeGreaterThanOrEqual(start.getTime());
      expect(t).toBeLessThan(end.getTime());
    }
    expect(res.body.appointmentCount).toBeGreaterThanOrEqual(res.body.appointments.length);
  });

  it("radiology ops home returns counts; reception cannot access", async () => {
    // Seed >50 pending radiology for count > length
    for (let i = 0; i < 55; i++) {
      const co = await prisma.clinicalOrder.create({
        data: {
          organizationId: orgAId,
          patientId,
          orderingDoctorId: doctorId,
          departmentId: deptId,
          encounterId,
          orderType: "RADIOLOGY",
          orderNumber: `PD${stamp}-R${i}`,
          status: "PENDING",
          priority: "ROUTINE",
          items: { create: [{ nameAr: "أشعة", nameEn: "XRay", quantity: 1 }] },
        },
      });
      const rad = await prisma.radiologyOrder.create({
        data: { organizationId: orgAId, clinicalOrderId: co.id, substate: "PENDING" },
      });
      createdRadIds.push(rad.id);
    }

    const res = await request(app.getHttpServer())
      .get("/api/v1/reports/ops/radiology")
      .set("Authorization", `Bearer ${radiologyToken}`)
      .expect(200);

    expect(res.body.pending.length).toBeLessThanOrEqual(50);
    expect(res.body.pendingCount).toBeGreaterThan(res.body.pending.length);
    expect(res.body.pendingCount).toBeGreaterThanOrEqual(55);

    await request(app.getHttpServer())
      .get("/api/v1/reports/ops/radiology")
      .set("Authorization", `Bearer ${receptionToken}`)
      .expect(403);
  });

  it("referral ops home returns counts; doctor cannot access specialty ops", async () => {
    for (let i = 0; i < 3; i++) {
      const co = await prisma.clinicalOrder.create({
        data: {
          organizationId: orgAId,
          patientId,
          orderingDoctorId: doctorId,
          departmentId: deptId,
          encounterId,
          orderType: "REFERRAL",
          orderNumber: `PD${stamp}-F${i}`,
          status: "PENDING",
          priority: "ROUTINE",
          items: { create: [{ nameAr: "إحالة", nameEn: "Referral", quantity: 1 }] },
        },
      });
      await prisma.referralOrder.create({
        data: {
          organizationId: orgAId,
          clinicalOrderId: co.id,
          substate: "PENDING",
          destinationKind: "EXTERNAL",
          externalName: "External Clinic",
        },
      });
    }

    const res = await request(app.getHttpServer())
      .get("/api/v1/reports/ops/referrals")
      .set("Authorization", `Bearer ${referralToken}`)
      .expect(200);
    expect(res.body.pendingCount).toBeGreaterThanOrEqual(3);
    expect(res.body.pendingCount).toBeGreaterThanOrEqual(res.body.pending.length);

    await request(app.getHttpServer())
      .get("/api/v1/reports/ops/referrals")
      .set("Authorization", `Bearer ${receptionToken}`)
      .expect(403);
  });

  it("manager/admin dashboards still return aggregate counts (unchanged shape)", async () => {
    const mgr = await request(app.getHttpServer())
      .get("/api/v1/reports/admin")
      .set("Authorization", `Bearer ${managerToken}`)
      .expect(200);
    expect(mgr.body).toEqual(
      expect.objectContaining({
        patientsToday: expect.any(Number),
        visits: expect.any(Number),
        doctors: expect.any(Number),
        revenue: expect.any(Number),
      }),
    );

    const adm = await request(app.getHttpServer())
      .get("/api/v1/reports/admin")
      .set("Authorization", `Bearer ${adminToken}`)
      .expect(200);
    expect(adm.body.doctors).toBe(mgr.body.doctors);
  });

  it("cross-org isolation: reception counts exclude foreign org appointments", async () => {
    const orgBPatient = await prisma.patient.create({
      data: {
        organizationId: orgBId,
        mrn: `MRN-PD-${stamp}`,
        fullNameAr: "ب",
        fullNameEn: "OrgB",
        dateOfBirth: new Date("1990-01-01"),
        gender: "MALE",
        phone: `0588${stamp}`.slice(0, 10),
        status: "ACTIVE",
      },
    });
    const orgBDept = await prisma.department.create({
      data: {
        organizationId: orgBId,
        code: `PD${stamp}`,
        nameAr: "قسم",
        nameEn: "Dept",
        type: "CLINIC",
        isActive: true,
      },
    });
    const orgBUser = await prisma.user.create({
      data: {
        organizationId: orgBId,
        email: `orgb.doc.${stamp}@iso.local`,
        passwordHash: "x",
        fullNameAr: "طبيب",
        fullNameEn: "Doc",
        isActive: true,
      },
    });
    const org = await prisma.organization.findUnique({ where: { id: orgBId } });
    const tz = org?.timezone || "Asia/Riyadh";
    const today = ymdInTimeZone(new Date(), tz);
    const { start } = dayRangeInTimeZone(today, tz);
    await prisma.appointment.create({
      data: {
        organizationId: orgBId,
        patientId: orgBPatient.id,
        doctorId: orgBUser.id,
        departmentId: orgBDept.id,
        startsAt: new Date(start.getTime() + 3 * 60 * 60_000),
        status: "BOOKED",
        reason: `PhaseD-orgB-${stamp}`,
      },
    });

    const before = await request(app.getHttpServer())
      .get("/api/v1/reports/reception")
      .set("Authorization", `Bearer ${receptionToken}`)
      .expect(200);

    const orgAOnly = await prisma.appointment.count({
      where: {
        organizationId: orgAId,
        startsAt: {
          gte: dayRangeInTimeZone(ymdInTimeZone(new Date(), "Asia/Riyadh"), "Asia/Riyadh").start,
          lt: dayRangeInTimeZone(ymdInTimeZone(new Date(), "Asia/Riyadh"), "Asia/Riyadh").end,
        },
      },
    });
    expect(before.body.appointmentCount).toBe(orgAOnly);

    await prisma.appointment.deleteMany({ where: { organizationId: orgBId } });
    await prisma.patient.delete({ where: { id: orgBPatient.id } });
    await prisma.department.delete({ where: { id: orgBDept.id } });
    await prisma.user.delete({ where: { id: orgBUser.id } });
  });
});
