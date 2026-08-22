import { INestApplication, ValidationPipe } from "@nestjs/common";
import { NestFactory } from "@nestjs/core";
import cookieParser = require("cookie-parser");
import request from "supertest";
import { AppModule } from "../src/app.module";
import { PrismaClient } from "@prisma/client";

const PASSWORD = "Password123!";

describe("Phase C — billing operational completeness", () => {
  let app: INestApplication;
  let prisma: PrismaClient;
  let receptionToken: string;
  let accountantToken: string;
  let adminToken: string;
  let orgAId: string;
  let orgBId: string;
  let orgAPatientId: string;
  let orgBPatientId: string;
  const stamp = Date.now().toString().slice(-8);
  const createdInvoiceIds: string[] = [];

  async function login(email: string) {
    const res = await request(app.getHttpServer()).post("/api/v1/auth/login").send({ email, password: PASSWORD });
    if (res.status !== 201) throw new Error(`login ${email} ${res.status}`);
    return res.body.accessToken as string;
  }

  async function ensurePermission(roleKey: string, permKey: string) {
    const role = await prisma.role.findFirst({
      where: { key: roleKey, organization: { nameEn: "Al-Noor Medical Center" } },
    });
    const perm = await prisma.permission.findUnique({ where: { key: permKey } });
    if (!role || !perm) return;
    const existing = await prisma.rolePermission.findFirst({
      where: { roleId: role.id, permissionId: perm.id },
    });
    if (!existing) {
      await prisma.rolePermission.create({ data: { roleId: role.id, permissionId: perm.id } });
    }
  }

  async function createInvoice(token: string, patientId: string, amount: number) {
    const res = await request(app.getHttpServer())
      .post("/api/v1/billing/invoices")
      .set("Authorization", `Bearer ${token}`)
      .send({
        patientId,
        items: [{ description: `PhaseC ${stamp}`, unitPrice: amount, quantity: 1 }],
      })
      .expect(201);
    createdInvoiceIds.push(res.body.id);
    return res.body;
  }

  beforeAll(async () => {
    prisma = new PrismaClient();
    await ensurePermission("CENTER_ADMIN", "payment:manage");
    await ensurePermission("ACCOUNTANT", "payment:manage");

    app = await NestFactory.create(AppModule, { logger: false });
    app.setGlobalPrefix("api/v1");
    app.use(cookieParser());
    app.useGlobalPipes(new ValidationPipe({ whitelist: true, transform: true, forbidNonWhitelisted: true }));
    await app.init();

    receptionToken = await login("reception@alnoor.local");
    adminToken = await login("admin@alnoor.local");

    const accountant = await prisma.user.findUnique({ where: { email: "accountant@alnoor.local" } });
    if (accountant) accountantToken = await login("accountant@alnoor.local");
    else {
      const acc = await prisma.user.findFirst({
        where: {
          userRoles: { some: { role: { key: "ACCOUNTANT" } } },
          organization: { nameEn: "Al-Noor Medical Center" },
        },
      });
      if (!acc) throw new Error("No accountant user");
      accountantToken = await login(acc.email);
    }

    const orgA = await prisma.organization.findFirst({ where: { nameEn: "Al-Noor Medical Center" } });
    orgAId = orgA!.id;
    const patient = await prisma.patient.findFirst({ where: { organizationId: orgAId, status: "ACTIVE" } });
    orgAPatientId = patient!.id;

    let orgB = await prisma.organization.findFirst({ where: { nameEn: "PhaseC Isolation B" } });
    if (!orgB) {
      orgB = await prisma.organization.create({
        data: { nameAr: "عزل ج", nameEn: "PhaseC Isolation B", timezone: "Asia/Riyadh" },
      });
    }
    orgBId = orgB.id;
    let orgBPatient = await prisma.patient.findFirst({ where: { organizationId: orgBId } });
    if (!orgBPatient) {
      orgBPatient = await prisma.patient.create({
        data: {
          organizationId: orgBId,
          mrn: `MRN-PC-${stamp}`,
          fullNameAr: "مريض ب",
          fullNameEn: "PhaseC OrgB Patient",
          dateOfBirth: new Date("1990-01-01"),
          gender: "MALE",
          phone: `0577${stamp}`.slice(0, 10),
          status: "ACTIVE",
        },
      });
    }
    orgBPatientId = orgBPatient.id;
  }, 90000);

  afterAll(async () => {
    try {
      if (createdInvoiceIds.length) {
        await prisma.payment.deleteMany({ where: { invoiceId: { in: createdInvoiceIds } } });
        await prisma.invoiceItem.deleteMany({ where: { invoiceId: { in: createdInvoiceIds } } });
        await prisma.invoice.deleteMany({ where: { id: { in: createdInvoiceIds } } });
      }
      if (orgBId) {
        await prisma.invoice.deleteMany({ where: { organizationId: orgBId } });
        await prisma.patient.deleteMany({ where: { organizationId: orgBId } });
        await prisma.organization.delete({ where: { id: orgBId } }).catch(() => undefined);
      }
    } finally {
      await app.close();
      await prisma.$disconnect();
    }
  });

  it("lists outstanding invoices with server-side filter + pagination envelope", async () => {
    const unpaid = await createInvoice(accountantToken, orgAPatientId, 40);
    const partial = await createInvoice(accountantToken, orgAPatientId, 100);
    await request(app.getHttpServer())
      .post(`/api/v1/billing/invoices/${partial.id}/payments`)
      .set("Authorization", `Bearer ${accountantToken}`)
      .send({ amount: 25, method: "CASH" })
      .expect(201);
    const paid = await createInvoice(accountantToken, orgAPatientId, 30);
    await request(app.getHttpServer())
      .post(`/api/v1/billing/invoices/${paid.id}/payments`)
      .set("Authorization", `Bearer ${accountantToken}`)
      .send({ amount: 30, method: "CASH" })
      .expect(201);

    const res = await request(app.getHttpServer())
      .get("/api/v1/billing/invoices")
      .query({ page: 1, pageSize: 50, status: "OUTSTANDING" })
      .set("Authorization", `Bearer ${accountantToken}`)
      .expect(200);

    expect(res.body.items).toBeDefined();
    expect(res.body.total).toBeGreaterThanOrEqual(2);
    const ids = res.body.items.map((i: any) => i.id);
    expect(ids).toContain(unpaid.id);
    expect(ids).toContain(partial.id);
    expect(ids).not.toContain(paid.id);
    expect(res.body.items.every((i: any) => ["ISSUED", "PARTIALLY_PAID"].includes(i.status))).toBe(true);
  });

  it("organization isolation: list never returns foreign-org invoices", async () => {
    const foreign = await prisma.invoice.create({
      data: {
        organizationId: orgBId,
        invoiceNumber: `INV-B-${stamp}`,
        patientId: orgBPatientId,
        status: "ISSUED",
        total: 99,
        paid: 0,
        items: { create: [{ description: "Secret", unitPrice: 99, quantity: 1 }] },
      },
    });
    createdInvoiceIds.push(foreign.id);

    const res = await request(app.getHttpServer())
      .get("/api/v1/billing/invoices")
      .query({ page: 1, pageSize: 100 })
      .set("Authorization", `Bearer ${accountantToken}`)
      .expect(200);
    expect(res.body.items.every((i: any) => i.id !== foreign.id)).toBe(true);
  });

  it("cross-org payment attempt → 404", async () => {
    const foreign = await prisma.invoice.create({
      data: {
        organizationId: orgBId,
        invoiceNumber: `INV-BPAY-${stamp}`,
        patientId: orgBPatientId,
        status: "ISSUED",
        total: 50,
        paid: 0,
        items: { create: [{ description: "Foreign pay", unitPrice: 50, quantity: 1 }] },
      },
    });
    createdInvoiceIds.push(foreign.id);

    await request(app.getHttpServer())
      .post(`/api/v1/billing/invoices/${foreign.id}/payments`)
      .set("Authorization", `Bearer ${accountantToken}`)
      .send({ amount: 10, method: "CASH" })
      .expect(404);
  });

  it("Reception payment → 403; Accountant + Center Admin allowed", async () => {
    const inv = await createInvoice(accountantToken, orgAPatientId, 80);

    await request(app.getHttpServer())
      .post(`/api/v1/billing/invoices/${inv.id}/payments`)
      .set("Authorization", `Bearer ${receptionToken}`)
      .send({ amount: 10, method: "CASH" })
      .expect(403);

    await request(app.getHttpServer())
      .post(`/api/v1/billing/invoices/${inv.id}/payments`)
      .set("Authorization", `Bearer ${accountantToken}`)
      .send({ amount: 20, method: "CASH" })
      .expect(201);

    await request(app.getHttpServer())
      .post(`/api/v1/billing/invoices/${inv.id}/payments`)
      .set("Authorization", `Bearer ${adminToken}`)
      .send({ amount: 20, method: "CASH" })
      .expect(201);
  });

  it("overpayment prevention", async () => {
    const inv = await createInvoice(accountantToken, orgAPatientId, 50);
    await request(app.getHttpServer())
      .post(`/api/v1/billing/invoices/${inv.id}/payments`)
      .set("Authorization", `Bearer ${accountantToken}`)
      .send({ amount: 60, method: "CASH" })
      .expect(400);

    const row = await prisma.invoice.findUnique({ where: { id: inv.id } });
    expect(Number(row!.paid)).toBe(0);
  });

  it("concurrent payment race cannot exceed balance", async () => {
    const inv = await createInvoice(accountantToken, orgAPatientId, 100);
    const [a, b] = await Promise.all([
      request(app.getHttpServer())
        .post(`/api/v1/billing/invoices/${inv.id}/payments`)
        .set("Authorization", `Bearer ${accountantToken}`)
        .send({ amount: 70, method: "CASH" }),
      request(app.getHttpServer())
        .post(`/api/v1/billing/invoices/${inv.id}/payments`)
        .set("Authorization", `Bearer ${adminToken}`)
        .send({ amount: 70, method: "CASH" }),
    ]);
    const statuses = [a.status, b.status].sort();
    expect(statuses).toEqual([201, 400]);
    const row = await prisma.invoice.findUnique({
      where: { id: inv.id },
      include: { payments: true },
    });
    expect(Number(row!.paid)).toBeLessThanOrEqual(100.001);
    expect(Number(row!.paid)).toBe(70);
    expect(row!.payments).toHaveLength(1);
  });

  it("voided invoice cannot be paid; paid invoice cannot be voided", async () => {
    const toVoid = await createInvoice(accountantToken, orgAPatientId, 45);
    await request(app.getHttpServer())
      .post(`/api/v1/billing/invoices/${toVoid.id}/void`)
      .set("Authorization", `Bearer ${accountantToken}`)
      .expect(201);
    expect((await prisma.invoice.findUnique({ where: { id: toVoid.id } }))!.status).toBe("VOID");

    await request(app.getHttpServer())
      .post(`/api/v1/billing/invoices/${toVoid.id}/payments`)
      .set("Authorization", `Bearer ${accountantToken}`)
      .send({ amount: 10, method: "CASH" })
      .expect(400);

    const paid = await createInvoice(accountantToken, orgAPatientId, 35);
    await request(app.getHttpServer())
      .post(`/api/v1/billing/invoices/${paid.id}/payments`)
      .set("Authorization", `Bearer ${accountantToken}`)
      .send({ amount: 35, method: "CASH" })
      .expect(201);
    await request(app.getHttpServer())
      .post(`/api/v1/billing/invoices/${paid.id}/void`)
      .set("Authorization", `Bearer ${accountantToken}`)
      .expect(400);
  });

  it("audit events are PHI-safe (no patient names / payment notes)", async () => {
    const inv = await createInvoice(accountantToken, orgAPatientId, 55);
    await request(app.getHttpServer())
      .post(`/api/v1/billing/invoices/${inv.id}/payments`)
      .set("Authorization", `Bearer ${accountantToken}`)
      .send({ amount: 15, method: "CARD", notes: "secret PHI note" })
      .expect(201);
    await request(app.getHttpServer())
      .post(`/api/v1/billing/invoices/${inv.id}/void`)
      .set("Authorization", `Bearer ${accountantToken}`)
      .expect(201);

    const logs = await prisma.auditLog.findMany({
      where: {
        entityId: inv.id,
        action: { in: ["invoice.created", "payment.recorded", "invoice.voided"] },
      },
      orderBy: { occurredAt: "asc" },
    });
    expect(logs.length).toBeGreaterThanOrEqual(3);
    const blob = JSON.stringify(logs);
    expect(blob).not.toMatch(/secret PHI note/i);
    expect(blob).not.toMatch(/nationalId|addressAr|fullName/i);
  });

  it("pagination does not require loading full dataset (pageSize respected)", async () => {
    for (let i = 0; i < 5; i++) {
      await createInvoice(accountantToken, orgAPatientId, 11 + i);
    }
    const res = await request(app.getHttpServer())
      .get("/api/v1/billing/invoices")
      .query({ page: 1, pageSize: 2, status: "OUTSTANDING" })
      .set("Authorization", `Bearer ${accountantToken}`)
      .expect(200);
    expect(res.body.items).toHaveLength(2);
    expect(res.body.pageSize).toBe(2);
    expect(res.body.total).toBeGreaterThanOrEqual(2);
  });
});
