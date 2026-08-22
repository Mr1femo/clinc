import { INestApplication, ValidationPipe } from "@nestjs/common";
import { NestFactory } from "@nestjs/core";
import cookieParser = require("cookie-parser");
import request from "supertest";
import { AppModule } from "../src/app.module";
import { PrismaClient } from "@prisma/client";

const PASSWORD = "Password123!";

describe("Phase A — security & isolation (S1–S3, S5)", () => {
  let app: INestApplication;
  let prisma: PrismaClient;
  let receptionToken: string;
  let accountantToken: string;
  let adminToken: string;
  let radiologyToken: string;
  let referralToken: string;
  let orgAPatientId: string;
  let orgBPatientId: string;
  let orgBId: string;
  let invoiceId: string;
  const stamp = Date.now().toString().slice(-8);

  async function login(email: string) {
    const res = await request(app.getHttpServer()).post("/api/v1/auth/login").send({ email, password: PASSWORD });
    if (res.status !== 201) throw new Error(`login ${email} ${res.status}`);
    return res.body.accessToken as string;
  }

  async function ensurePermission(roleKey: string, permKey: string) {
    const role = await prisma.role.findFirst({ where: { key: roleKey, organization: { nameEn: "Al-Noor Medical Center" } } });
    const perm = await prisma.permission.findUnique({ where: { key: permKey } });
    if (!role || !perm) return;
    const existing = await prisma.rolePermission.findFirst({
      where: { roleId: role.id, permissionId: perm.id },
    });
    if (!existing) {
      await prisma.rolePermission.create({ data: { roleId: role.id, permissionId: perm.id } });
    }
  }

  beforeAll(async () => {
    prisma = new PrismaClient();
    // S2 break-glass: CENTER_ADMIN must have payment:manage after shared roles update
    await ensurePermission("CENTER_ADMIN", "payment:manage");
    await ensurePermission("ACCOUNTANT", "payment:manage");

    app = await NestFactory.create(AppModule, { logger: false });
    app.setGlobalPrefix("api/v1");
    app.use(cookieParser());
    app.useGlobalPipes(new ValidationPipe({ whitelist: true, transform: true, forbidNonWhitelisted: true }));
    await app.init();

    receptionToken = await login("reception@alnoor.local");
    adminToken = await login("admin@alnoor.local");
    radiologyToken = await login("radiology@alnoor.local");
    referralToken = await login("referral@alnoor.local");

    const accountant = await prisma.user.findUnique({ where: { email: "accountant@alnoor.local" } });
    if (accountant) {
      accountantToken = await login("accountant@alnoor.local");
    } else {
      // Seed may use different email — try common pattern
      const acc = await prisma.user.findFirst({
        where: { userRoles: { some: { role: { key: "ACCOUNTANT" } } }, organization: { nameEn: "Al-Noor Medical Center" } },
      });
      if (acc) accountantToken = await login(acc.email);
    }

    const patient = await prisma.patient.findFirst({
      where: { organization: { nameEn: "Al-Noor Medical Center" }, status: "ACTIVE" },
    });
    orgAPatientId = patient!.id;

    // Org B patient for S1 cross-org create attempt
    let orgB = await prisma.organization.findFirst({ where: { nameEn: "PhaseA Isolation B" } });
    if (!orgB) {
      orgB = await prisma.organization.create({
        data: { nameAr: "عزل أ", nameEn: "PhaseA Isolation B", timezone: "Asia/Riyadh" },
      });
    }
    orgBId = orgB.id;
    let orgBPatient = await prisma.patient.findFirst({ where: { organizationId: orgBId } });
    if (!orgBPatient) {
      orgBPatient = await prisma.patient.create({
        data: {
          organizationId: orgBId,
          mrn: `MRN-PA-${stamp}`,
          fullNameAr: "مريض ب",
          fullNameEn: "PhaseA OrgB Patient",
          dateOfBirth: new Date("1990-01-01"),
          gender: "MALE",
          phone: `0566${stamp}`.slice(0, 10),
          nationalId: `NID-B-${stamp}`,
          addressAr: "عنوان سري",
          status: "ACTIVE",
        },
      });
    }
    orgBPatientId = orgBPatient.id;

    // Ensure Org A patient has PHI fields for redact assertions
    await prisma.patient.update({
      where: { id: orgAPatientId },
      data: {
        nationalId: `NID-A-${stamp}`,
        addressAr: "عنوان الرياض",
        email: `phi.${stamp}@example.com`,
      },
    });
  }, 90000);

  afterAll(async () => {
    try {
      if (invoiceId) await prisma.invoice.deleteMany({ where: { id: invoiceId } }).catch(() => undefined);
      if (orgBId) {
        await prisma.patient.deleteMany({ where: { organizationId: orgBId } });
        await prisma.organization.delete({ where: { id: orgBId } }).catch(() => undefined);
      }
    } finally {
      await app.close();
      await prisma.$disconnect();
    }
  });

  it("S1: rejects invoice create with foreign-org patientId", async () => {
    const prices = await request(app.getHttpServer())
      .get("/api/v1/billing/price-list")
      .set("Authorization", `Bearer ${receptionToken}`)
      .expect(200);
    const price = prices.body[0];
    const res = await request(app.getHttpServer())
      .post("/api/v1/billing/invoices")
      .set("Authorization", `Bearer ${receptionToken}`)
      .send({
        patientId: orgBPatientId,
        items: [{ description: price?.nameEn ?? "Consult", unitPrice: 10, quantity: 1 }],
      });
    expect([404, 400]).toContain(res.status);
  });

  it("S1: accepts invoice create for same-org patient", async () => {
    const prices = await request(app.getHttpServer())
      .get("/api/v1/billing/price-list")
      .set("Authorization", `Bearer ${receptionToken}`)
      .expect(200);
    const price = prices.body[0];
    const res = await request(app.getHttpServer())
      .post("/api/v1/billing/invoices")
      .set("Authorization", `Bearer ${receptionToken}`)
      .send({
        patientId: orgAPatientId,
        items: [{ description: price?.nameEn ?? "Consult", unitPrice: Number(price?.amount ?? 50), quantity: 1 }],
      })
      .expect(201);
    invoiceId = res.body.id;
    expect(res.body.patientId).toBe(orgAPatientId);
  });

  it("S2: reception cannot record payments (PAYMENT_MANAGE only)", async () => {
    expect(invoiceId).toBeTruthy();
    await request(app.getHttpServer())
      .post(`/api/v1/billing/invoices/${invoiceId}/payments`)
      .set("Authorization", `Bearer ${receptionToken}`)
      .send({ amount: 1, method: "CASH" })
      .expect(403);
  });

  it("S2: center admin (break-glass) can record payments", async () => {
    const inv = await prisma.invoice.findUnique({ where: { id: invoiceId } });
    const balance = Number(inv!.total) - Number(inv!.paid);
    if (balance <= 0) return;
    await request(app.getHttpServer())
      .post(`/api/v1/billing/invoices/${invoiceId}/payments`)
      .set("Authorization", `Bearer ${adminToken}`)
      .send({ amount: balance, method: "CASH" })
      .expect(201);
  });

  it("S3: radiology and referral can GET patient (limited)", async () => {
    const rad = await request(app.getHttpServer())
      .get(`/api/v1/patients/${orgAPatientId}`)
      .set("Authorization", `Bearer ${radiologyToken}`)
      .expect(200);
    expect(rad.body.id).toBe(orgAPatientId);
    expect(rad.body.accessLevel).toBe("limited");

    const ref = await request(app.getHttpServer())
      .get(`/api/v1/patients/${orgAPatientId}`)
      .set("Authorization", `Bearer ${referralToken}`)
      .expect(200);
    expect(ref.body.accessLevel).toBe("limited");
  });

  it("S5: limited list/get strip nationalId, address, email", async () => {
    const list = await request(app.getHttpServer())
      .get("/api/v1/patients")
      .query({ pageSize: 50 })
      .set("Authorization", `Bearer ${radiologyToken}`)
      .expect(200);
    const row = list.body.items.find((p: any) => p.id === orgAPatientId) ?? list.body.items[0];
    expect(row).toBeTruthy();
    expect(row.nationalId).toBeUndefined();
    expect(row.addressAr).toBeUndefined();
    expect(row.email).toBeUndefined();

    const get = await request(app.getHttpServer())
      .get(`/api/v1/patients/${orgAPatientId}`)
      .set("Authorization", `Bearer ${radiologyToken}`)
      .expect(200);
    expect(get.body.nationalId).toBeUndefined();
    expect(get.body.addressAr).toBeUndefined();
    expect(get.body.email).toBeUndefined();
    expect(get.body.clinicalOrders).toBeUndefined();
    expect(get.body.labResults).toBeUndefined();
  });

  it("S5: reception limited get also strips address/nationalId", async () => {
    const get = await request(app.getHttpServer())
      .get(`/api/v1/patients/${orgAPatientId}`)
      .set("Authorization", `Bearer ${receptionToken}`)
      .expect(200);
    expect(get.body.nationalId).toBeUndefined();
    expect(get.body.addressAr).toBeUndefined();
    expect(get.body.accessLevel).toBe("limited");
  });

  it("S5: center admin break-glass still receives full patient fields", async () => {
    const get = await request(app.getHttpServer())
      .get(`/api/v1/patients/${orgAPatientId}`)
      .set("Authorization", `Bearer ${adminToken}`)
      .expect(200);
    expect(get.body.accessLevel).toBe("full");
    expect(get.body.nationalId).toBeTruthy();
  });

  it("S2 accountant can pay when present", async () => {
    if (!accountantToken || !invoiceId) return;
    // invoice may already be PAID from admin test — create a small new one
    const prices = await request(app.getHttpServer())
      .get("/api/v1/billing/price-list")
      .set("Authorization", `Bearer ${receptionToken}`)
      .expect(200);
    const created = await request(app.getHttpServer())
      .post("/api/v1/billing/invoices")
      .set("Authorization", `Bearer ${receptionToken}`)
      .send({
        patientId: orgAPatientId,
        items: [{ description: "PhaseA pay", unitPrice: 5, quantity: 1 }],
      })
      .expect(201);
    await request(app.getHttpServer())
      .post(`/api/v1/billing/invoices/${created.body.id}/payments`)
      .set("Authorization", `Bearer ${accountantToken}`)
      .send({ amount: 5, method: "CASH" })
      .expect(201);
  });
});
