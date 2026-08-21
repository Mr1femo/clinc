import { INestApplication, ValidationPipe } from "@nestjs/common";
import { NestFactory } from "@nestjs/core";
import cookieParser = require("cookie-parser");
import request from "supertest";
import { AppModule } from "../src/app.module";
import { PrismaClient } from "@prisma/client";
import * as bcrypt from "bcryptjs";
import { dayRangeInTimeZone, ymdInTimeZone } from "../src/common/org-day";

const PASSWORD = "Password123!";

const PHI_KEYS = [
  "nationalId",
  "nationalID",
  "phone",
  "addressAr",
  "addressEn",
  "clinicalNotes",
  "diagnosis",
  "interpretation",
  "dosage",
  "frequency",
];

function assertNoPhi(body: unknown, path = "") {
  if (body == null) return;
  if (Array.isArray(body)) {
    body.forEach((v, i) => assertNoPhi(v, `${path}[${i}]`));
    return;
  }
  if (typeof body === "object") {
    for (const [k, v] of Object.entries(body as Record<string, unknown>)) {
      const lower = k.toLowerCase();
      if (PHI_KEYS.some((p) => lower === p.toLowerCase())) {
        throw new Error(`PHI key leaked at ${path}.${k}`);
      }
      // patient-row arrays forbidden on aggregate endpoints
      if (k === "patient" || (k === "items" && Array.isArray(v)) || k === "results") {
        throw new Error(`Detailed clinical payload at ${path}.${k}`);
      }
      if (
        k === "patients" &&
        Array.isArray(v) &&
        v.some((row) => row && typeof row === "object" && ("phone" in row || "nationalId" in row || "mrn" in row))
      ) {
        throw new Error(`Patient list leaked at ${path}.${k}`);
      }
      assertNoPhi(v, `${path}.${k}`);
    }
  }
}

describe("Reports aggregate API", () => {
  let app: INestApplication;
  let prisma: PrismaClient;
  let managerToken: string;
  let adminToken: string;
  let doctorToken: string;
  let receptionToken: string;
  let labToken: string;
  let orgBManagerToken: string;
  let orgAId: string;
  let orgBId: string;
  const stamp = Date.now().toString().slice(-8);

  async function login(email: string) {
    const res = await request(app.getHttpServer()).post("/api/v1/auth/login").send({ email, password: PASSWORD });
    if (res.status !== 201) throw new Error(`login ${email} ${res.status} ${JSON.stringify(res.body)}`);
    return res.body.accessToken as string;
  }

  async function provisionOrgB() {
    const leftover = await prisma.user.findUnique({ where: { email: "orgb.mgr@iso.local" } });
    if (leftover) {
      orgBId = leftover.organizationId!;
      return login("orgb.mgr@iso.local");
    }
    const reportPerm = await prisma.permission.findUnique({ where: { key: "report:org" } });
    const org = await prisma.organization.create({
      data: {
        nameAr: "مركز تقارير ب",
        nameEn: "Reports Isolation B",
        timezone: "Asia/Riyadh",
      },
    });
    orgBId = org.id;
    const role = await prisma.role.create({
      data: {
        organizationId: org.id,
        key: "MANAGER",
        nameAr: "مدير",
        nameEn: "Manager",
        permissions: reportPerm ? { create: { permissionId: reportPerm.id } } : undefined,
      },
    });
    await prisma.user.create({
      data: {
        organizationId: org.id,
        email: "orgb.mgr@iso.local",
        passwordHash: await bcrypt.hash(PASSWORD, 8),
        fullNameAr: "مدير ب",
        fullNameEn: "Org B Manager",
        userRoles: { create: { roleId: role.id, organizationId: org.id } },
      },
    });
    // Seed distinct patients only in Org B
    await prisma.patient.createMany({
      data: [
        {
          organizationId: org.id,
          mrn: `MRN-B-${stamp}-1`,
          fullNameAr: "مريض ب1",
          fullNameEn: "OrgB Patient1",
          dateOfBirth: new Date("1990-01-01"),
          gender: "MALE",
          phone: `0577${stamp}1`.slice(0, 10),
          status: "ACTIVE",
        },
        {
          organizationId: org.id,
          mrn: `MRN-B-${stamp}-2`,
          fullNameAr: "مريض ب2",
          fullNameEn: "OrgB Patient2",
          dateOfBirth: new Date("1991-01-01"),
          gender: "FEMALE",
          phone: `0577${stamp}2`.slice(0, 10),
          status: "ARCHIVED",
        },
      ],
    });
    return login("orgb.mgr@iso.local");
  }

  beforeAll(async () => {
    prisma = new PrismaClient();
    app = await NestFactory.create(AppModule, { logger: false });
    app.setGlobalPrefix("api/v1");
    app.use(cookieParser());
    app.useGlobalPipes(new ValidationPipe({ whitelist: true, transform: true, forbidNonWhitelisted: true }));
    await app.init();

    const admin = await prisma.user.findUnique({ where: { email: "admin@alnoor.local" } });
    orgAId = admin!.organizationId!;
    managerToken = await login("manager@alnoor.local");
    adminToken = await login("admin@alnoor.local");
    doctorToken = await login("dr.ali@alnoor.local");
    receptionToken = await login("reception@alnoor.local");
    labToken = await login("lab@alnoor.local");
    orgBManagerToken = await provisionOrgB();
  }, 90000);

  afterAll(async () => {
    try {
      if (orgBId) {
        await prisma.patient.deleteMany({ where: { organizationId: orgBId } });
        await prisma.session.deleteMany({ where: { user: { organizationId: orgBId } } });
        await prisma.auditLog.deleteMany({ where: { organizationId: orgBId } });
        await prisma.notification.deleteMany({ where: { organizationId: orgBId } });
        await prisma.userRole.deleteMany({ where: { organizationId: orgBId } });
        await prisma.user.deleteMany({ where: { organizationId: orgBId } });
        await prisma.role.deleteMany({ where: { organizationId: orgBId } });
        await prisma.organization.delete({ where: { id: orgBId } }).catch(() => undefined);
      }
    } finally {
      await app.close();
      await prisma.$disconnect();
    }
  });

  it("1. organization isolation — Org A metrics exclude Org B patients", async () => {
    const a = await request(app.getHttpServer())
      .get("/api/v1/reports/patients")
      .query({ preset: "this_year" })
      .set("Authorization", `Bearer ${managerToken}`)
      .expect(200);
    const b = await request(app.getHttpServer())
      .get("/api/v1/reports/patients")
      .query({ preset: "this_year" })
      .set("Authorization", `Bearer ${orgBManagerToken}`)
      .expect(200);

    expect(b.body.summary.totalActive).toBeGreaterThanOrEqual(1);
    expect(b.body.summary.archived).toBeGreaterThanOrEqual(1);
    // Org A totals must not equal Org B's tiny fixture totals by coincidence of isolation leak
    const orgAActive = await prisma.patient.count({ where: { organizationId: orgAId, status: "ACTIVE" } });
    const orgBActive = await prisma.patient.count({ where: { organizationId: orgBId, status: "ACTIVE" } });
    expect(a.body.summary.totalActive).toBe(orgAActive);
    expect(b.body.summary.totalActive).toBe(orgBActive);
    expect(a.body.summary.totalActive).not.toBe(orgBActive);
  });

  it("2. role authorization — reception cannot open org dashboard; doctor cannot open org patients", async () => {
    await request(app.getHttpServer())
      .get("/api/v1/reports/dashboard")
      .set("Authorization", `Bearer ${receptionToken}`)
      .expect(403);
    await request(app.getHttpServer())
      .get("/api/v1/reports/patients")
      .set("Authorization", `Bearer ${doctorToken}`)
      .expect(403);
    await request(app.getHttpServer())
      .get("/api/v1/reports/dashboard")
      .set("Authorization", `Bearer ${managerToken}`)
      .expect(200);
  });

  it("3. today range returns resolved org timezone range", async () => {
    const res = await request(app.getHttpServer())
      .get("/api/v1/reports/dashboard")
      .query({ preset: "today" })
      .set("Authorization", `Bearer ${adminToken}`)
      .expect(200);
    expect(res.body.range.timezone).toBe("Asia/Riyadh");
    expect(res.body.range.preset).toBe("today");
    const today = ymdInTimeZone(new Date(), "Asia/Riyadh");
    expect(res.body.range.from).toBe(today);
    expect(res.body.range.to).toBe(today);
  });

  it("4. custom date range", async () => {
    const res = await request(app.getHttpServer())
      .get("/api/v1/reports/appointments")
      .query({ preset: "custom", from: "2026-01-01", to: "2026-01-31" })
      .set("Authorization", `Bearer ${managerToken}`)
      .expect(200);
    expect(res.body.range.from).toBe("2026-01-01");
    expect(res.body.range.to).toBe("2026-01-31");
    const expected = dayRangeInTimeZone("2026-01-01", "Asia/Riyadh");
    expect(res.body.range.fromInstant).toBe(expected.start.toISOString());
  });

  it("5. organization timezone — America/New_York org resolves different today than Riyadh when near boundary", async () => {
    const nyOrg = await prisma.organization.create({
      data: { nameAr: "NY", nameEn: `NY Reports ${stamp}`, timezone: "America/New_York" },
    });
    const reportPerm = await prisma.permission.findUnique({ where: { key: "report:org" } });
    const role = await prisma.role.create({
      data: {
        organizationId: nyOrg.id,
        key: "MANAGER",
        nameAr: "م",
        nameEn: "M",
        permissions: reportPerm ? { create: { permissionId: reportPerm.id } } : undefined,
      },
    });
    const email = `ny.mgr.${stamp}@iso.local`;
    await prisma.user.create({
      data: {
        organizationId: nyOrg.id,
        email,
        passwordHash: await bcrypt.hash(PASSWORD, 8),
        fullNameAr: "نيويورك",
        fullNameEn: "NY Manager",
        userRoles: { create: { roleId: role.id, organizationId: nyOrg.id } },
      },
    });
    const token = await login(email);
    const res = await request(app.getHttpServer())
      .get("/api/v1/reports/dashboard")
      .query({ preset: "today" })
      .set("Authorization", `Bearer ${token}`)
      .expect(200);
    expect(res.body.range.timezone).toBe("America/New_York");
    expect(res.body.range.from).toBe(ymdInTimeZone(new Date(), "America/New_York"));

    await prisma.session.deleteMany({ where: { user: { organizationId: nyOrg.id } } });
    await prisma.auditLog.deleteMany({ where: { organizationId: nyOrg.id } });
    await prisma.notification.deleteMany({ where: { organizationId: nyOrg.id } });
    await prisma.userRole.deleteMany({ where: { organizationId: nyOrg.id } });
    await prisma.user.deleteMany({ where: { organizationId: nyOrg.id } });
    await prisma.role.deleteMany({ where: { organizationId: nyOrg.id } });
    await prisma.organization.delete({ where: { id: nyOrg.id } });
  });

  it("6. empty organization returns zeros", async () => {
    const res = await request(app.getHttpServer())
      .get("/api/v1/reports/dashboard")
      .query({ preset: "today" })
      .set("Authorization", `Bearer ${orgBManagerToken}`)
      .expect(200);
    // Org B has patients but likely zero appointments today
    expect(res.body.summary.appointments.total).toBe(0);
    expect(res.body.summary.encounters.total).toBe(0);
    expect(res.body.summary.orders.total).toBe(0);
    expect(res.body.summary.laboratory.total).toBe(0);
  });

  it("7. patient metrics shape", async () => {
    const res = await request(app.getHttpServer())
      .get("/api/v1/reports/patients")
      .query({ preset: "this_month" })
      .set("Authorization", `Bearer ${managerToken}`)
      .expect(200);
    expect(res.body.summary).toEqual(
      expect.objectContaining({
        totalActive: expect.any(Number),
        newPatients: expect.any(Number),
        archived: expect.any(Number),
        growthPercent: expect.any(Number),
      }),
    );
    assertNoPhi(res.body);
  });

  it("8. appointment metrics", async () => {
    const res = await request(app.getHttpServer())
      .get("/api/v1/reports/appointments")
      .query({ preset: "this_year" })
      .set("Authorization", `Bearer ${managerToken}`)
      .expect(200);
    expect(res.body.summary).toEqual(
      expect.objectContaining({
        booked: expect.any(Number),
        arrived: expect.any(Number),
        inConsultation: expect.any(Number),
        completed: expect.any(Number),
        cancelled: expect.any(Number),
        noShow: expect.any(Number),
      }),
    );
    assertNoPhi(res.body);
  });

  it("9. encounter metrics + doctor breakdown without PHI", async () => {
    const res = await request(app.getHttpServer())
      .get("/api/v1/reports/encounters")
      .query({ preset: "this_year" })
      .set("Authorization", `Bearer ${managerToken}`)
      .expect(200);
    expect(res.body.summary).toEqual(
      expect.objectContaining({
        total: expect.any(Number),
        open: expect.any(Number),
        completed: expect.any(Number),
        cancelled: expect.any(Number),
      }),
    );
    expect(Array.isArray(res.body.byDoctor)).toBe(true);
    expect(Array.isArray(res.body.byDepartment)).toBe(true);
    assertNoPhi(res.body);
  });

  it("10. clinical order metrics", async () => {
    const res = await request(app.getHttpServer())
      .get("/api/v1/reports/orders")
      .query({ preset: "this_year" })
      .set("Authorization", `Bearer ${managerToken}`)
      .expect(200);
    expect(res.body.summary.total).toEqual(expect.any(Number));
    expect(Array.isArray(res.body.byType)).toBe(true);
    expect(Array.isArray(res.body.byStatus)).toBe(true);
    expect(Array.isArray(res.body.byPriority)).toBe(true);
    assertNoPhi(res.body);
  });

  it("11. laboratory metrics (metrics path; operational /reports/laboratory untouched)", async () => {
    const agg = await request(app.getHttpServer())
      .get("/api/v1/reports/metrics/laboratory")
      .query({ preset: "this_year" })
      .set("Authorization", `Bearer ${managerToken}`)
      .expect(200);
    expect(agg.body.summary).toEqual(
      expect.objectContaining({
        total: expect.any(Number),
        pending: expect.any(Number),
        processing: expect.any(Number),
        verified: expect.any(Number),
      }),
    );
    assertNoPhi(agg.body);

    const ops = await request(app.getHttpServer())
      .get("/api/v1/reports/laboratory")
      .set("Authorization", `Bearer ${labToken}`)
      .expect(200);
    expect(ops.body).toEqual(
      expect.objectContaining({
        newOrders: expect.any(Array),
        samplesWaiting: expect.any(Array),
        inProgress: expect.any(Array),
        awaitingVerification: expect.any(Array),
      }),
    );
  });

  it("12. pharmacy metrics", async () => {
    const res = await request(app.getHttpServer())
      .get("/api/v1/reports/metrics/pharmacy")
      .query({ preset: "this_year" })
      .set("Authorization", `Bearer ${managerToken}`)
      .expect(200);
    expect(res.body.summary).toEqual(
      expect.objectContaining({
        prescriptions: expect.any(Number),
        processing: expect.any(Number),
        partialDispense: expect.any(Number),
        fullyDispensed: expect.any(Number),
      }),
    );
    assertNoPhi(res.body);
  });

  it("13. nursing metrics", async () => {
    const res = await request(app.getHttpServer())
      .get("/api/v1/reports/metrics/nursing")
      .query({ preset: "this_year" })
      .set("Authorization", `Bearer ${managerToken}`)
      .expect(200);
    expect(res.body.summary).toEqual(
      expect.objectContaining({
        orders: expect.any(Number),
        pendingProcedures: expect.any(Number),
        completedProcedures: expect.any(Number),
      }),
    );
    assertNoPhi(res.body);
  });

  it("14. radiology metrics", async () => {
    const res = await request(app.getHttpServer())
      .get("/api/v1/reports/radiology")
      .query({ preset: "this_year" })
      .set("Authorization", `Bearer ${adminToken}`)
      .expect(200);
    expect(res.body.summary).toEqual(
      expect.objectContaining({
        studiesOrdered: expect.any(Number),
        inProgress: expect.any(Number),
        completed: expect.any(Number),
      }),
    );
    assertNoPhi(res.body);
  });

  it("15. referral metrics", async () => {
    const res = await request(app.getHttpServer())
      .get("/api/v1/reports/referrals")
      .query({ preset: "this_year" })
      .set("Authorization", `Bearer ${managerToken}`)
      .expect(200);
    expect(res.body.summary).toEqual(
      expect.objectContaining({
        sent: expect.any(Number),
        received: expect.any(Number),
        pending: expect.any(Number),
        accepted: expect.any(Number),
        completed: expect.any(Number),
        rejected: expect.any(Number),
      }),
    );
    assertNoPhi(res.body);
  });

  it("reception may read appointment aggregates but not lab metrics", async () => {
    await request(app.getHttpServer())
      .get("/api/v1/reports/appointments")
      .query({ preset: "today" })
      .set("Authorization", `Bearer ${receptionToken}`)
      .expect(200);
    await request(app.getHttpServer())
      .get("/api/v1/reports/metrics/laboratory")
      .set("Authorization", `Bearer ${receptionToken}`)
      .expect(403);
  });

  it("large date range this_year completes without patient arrays", async () => {
    const res = await request(app.getHttpServer())
      .get("/api/v1/reports/dashboard")
      .query({ preset: "this_year" })
      .set("Authorization", `Bearer ${managerToken}`)
      .expect(200);
    assertNoPhi(res.body);
    expect(res.body.summary).toBeDefined();
    expect(res.body.breakdown).toBeDefined();
  });

  it("doctor own encounters allowed; scoped response has no PHI", async () => {
    const res = await request(app.getHttpServer())
      .get("/api/v1/reports/encounters")
      .query({ preset: "this_year" })
      .set("Authorization", `Bearer ${doctorToken}`)
      .expect(200);
    assertNoPhi(res.body);
  });
});
