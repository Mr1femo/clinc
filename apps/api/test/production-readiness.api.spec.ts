import { INestApplication, ValidationPipe } from "@nestjs/common";
import { NestFactory } from "@nestjs/core";
import cookieParser = require("cookie-parser");
import request from "supertest";
import { AppModule } from "../src/app.module";
import { PrismaClient } from "@prisma/client";

const PASSWORD = "Password123!";

describe("Production readiness — pagination & query hardening", () => {
  let app: INestApplication;
  let prisma: PrismaClient;
  let doctorToken: string;
  let managerToken: string;
  let receptionToken: string;
  let patientId: string;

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
    doctorToken = await login("dr.ali@alnoor.local");
    managerToken = await login("manager@alnoor.local");
    receptionToken = await login("reception@alnoor.local");
    const patient = await prisma.patient.findFirst({
      where: { organization: { nameEn: "Al-Noor Medical Center" }, status: "ACTIVE" },
      select: { id: true },
    });
    patientId = patient!.id;
  }, 60000);

  afterAll(async () => {
    await app.close();
    await prisma.$disconnect();
  });

  it("timeline legacy (no page) remains an array", async () => {
    const res = await request(app.getHttpServer())
      .get(`/api/v1/patients/${patientId}/timeline`)
      .set("Authorization", `Bearer ${doctorToken}`)
      .expect(200);
    expect(Array.isArray(res.body)).toBe(true);
  });

  it("timeline paginated returns items/total/page/pageSize", async () => {
    const res = await request(app.getHttpServer())
      .get(`/api/v1/patients/${patientId}/timeline`)
      .query({ page: 1, pageSize: 10 })
      .set("Authorization", `Bearer ${doctorToken}`)
      .expect(200);
    expect(res.body).toEqual(
      expect.objectContaining({
        items: expect.any(Array),
        total: expect.any(Number),
        page: 1,
        pageSize: 10,
      }),
    );
    expect(res.body.items.length).toBeLessThanOrEqual(10);
  });

  it("chart encounters/orders/appointments are paginated", async () => {
    for (const path of ["encounters", "orders", "appointments", "vitals", "lab-results"]) {
      const res = await request(app.getHttpServer())
        .get(`/api/v1/patients/${patientId}/chart/${path}`)
        .query({ page: 1, pageSize: 5 })
        .set("Authorization", `Bearer ${doctorToken}`)
        .expect(200);
      expect(res.body).toEqual(
        expect.objectContaining({
          items: expect.any(Array),
          total: expect.any(Number),
          page: 1,
          pageSize: 5,
        }),
      );
    }
  });

  it("pending-for-doctor legacy array and paginated envelope", async () => {
    const legacy = await request(app.getHttpServer())
      .get("/api/v1/clinical-orders/mine/pending")
      .set("Authorization", `Bearer ${doctorToken}`)
      .expect(200);
    expect(Array.isArray(legacy.body)).toBe(true);

    const page = await request(app.getHttpServer())
      .get("/api/v1/clinical-orders/mine/pending")
      .query({ page: 1, pageSize: 10 })
      .set("Authorization", `Bearer ${doctorToken}`)
      .expect(200);
    expect(page.body).toEqual(
      expect.objectContaining({
        items: expect.any(Array),
        total: expect.any(Number),
        page: 1,
        pageSize: 10,
      }),
    );
  });

  it("billing invoices legacy array and paginated envelope", async () => {
    const legacy = await request(app.getHttpServer())
      .get("/api/v1/billing/invoices")
      .set("Authorization", `Bearer ${receptionToken}`)
      .expect(200);
    expect(Array.isArray(legacy.body)).toBe(true);

    const page = await request(app.getHttpServer())
      .get("/api/v1/billing/invoices")
      .query({ page: 1, pageSize: 10 })
      .set("Authorization", `Bearer ${receptionToken}`)
      .expect(200);
    expect(page.body).toEqual(
      expect.objectContaining({
        items: expect.any(Array),
        total: expect.any(Number),
        page: 1,
        pageSize: 10,
      }),
    );
    // Hardened patient projection — no address/phone dump required on list
    if (page.body.items[0]?.patient) {
      expect(page.body.items[0].patient.phone).toBeUndefined();
      expect(page.body.items[0].patient.addressAr).toBeUndefined();
    }
  });

  it("operational reports keep array queue contracts and stay bounded", async () => {
    const lab = await request(app.getHttpServer())
      .get("/api/v1/reports/laboratory")
      .set("Authorization", `Bearer ${await login("lab@alnoor.local")}`)
      .expect(200);
    expect(Array.isArray(lab.body.newOrders)).toBe(true);
    expect(lab.body.newOrders.length).toBeLessThanOrEqual(50);

    const admin = await request(app.getHttpServer())
      .get("/api/v1/reports/admin")
      .set("Authorization", `Bearer ${managerToken}`)
      .expect(200);
    expect(typeof admin.body.revenue).toBe("number");
    expect(typeof admin.body.invoiceCount).toBe("number");
    expect(admin.body.invoices).toBeUndefined();
  });

  it("GET patient chart preview still returns nested arrays (compat)", async () => {
    const res = await request(app.getHttpServer())
      .get(`/api/v1/patients/${patientId}`)
      .set("Authorization", `Bearer ${doctorToken}`)
      .expect(200);
    expect(Array.isArray(res.body.encounters)).toBe(true);
    expect(res.body.encounters.length).toBeLessThanOrEqual(20);
  });
});
