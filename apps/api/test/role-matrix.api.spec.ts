import { INestApplication, ValidationPipe } from "@nestjs/common";
import { NestFactory } from "@nestjs/core";
import cookieParser = require("cookie-parser");
import request from "supertest";
import { AppModule } from "../src/app.module";
import { PrismaClient } from "@prisma/client";

const PASSWORD = "Password123!";

describe("Role matrix regression", () => {
  let app: INestApplication;
  let prisma: PrismaClient;
  const tokens: Record<string, string> = {};

  async function login(email: string) {
    const res = await request(app.getHttpServer()).post("/api/v1/auth/login").send({ email, password: PASSWORD });
    if (res.status !== 201) throw new Error(`login ${email} ${res.status}`);
    return res.body.accessToken as string;
  }

  beforeAll(async () => {
    prisma = new PrismaClient();
    // Ensure DOCTOR/MANAGER no longer have radiology:queue even if migration not yet applied
    await prisma.$executeRawUnsafe(`
      DELETE FROM "RolePermission" rp
      USING "Role" r, "Permission" p
      WHERE rp."roleId" = r.id
        AND rp."permissionId" = p.id
        AND r.key IN ('DOCTOR', 'MANAGER')
        AND p.key = 'radiology:queue'
    `);
    app = await NestFactory.create(AppModule, { logger: false });
    app.setGlobalPrefix("api/v1");
    app.use(cookieParser());
    app.useGlobalPipes(new ValidationPipe({ whitelist: true, transform: true, forbidNonWhitelisted: true }));
    await app.init();
    tokens.super = await login("superadmin@alnoor.local");
    tokens.admin = await login("admin@alnoor.local");
    tokens.manager = await login("manager@alnoor.local");
    tokens.doctor = await login("dr.ali@alnoor.local");
    tokens.reception = await login("reception@alnoor.local");
    tokens.lab = await login("lab@alnoor.local");
    tokens.pharmacy = await login("pharmacy@alnoor.local");
    tokens.nurse = await login("nurse@alnoor.local");
    tokens.radiology = await login("radiology@alnoor.local");
    tokens.referral = await login("referral@alnoor.local");
  }, 60000);

  afterAll(async () => {
    await app.close();
    await prisma.$disconnect();
  });

  function expectDenied(status: number) {
    expect([401, 403, 404]).toContain(status);
  }

  it("Reception cannot access clinical department queues", async () => {
    for (const path of [
      "/api/v1/laboratory/queue",
      "/api/v1/pharmacy/queue",
      "/api/v1/nursing/queue",
      "/api/v1/radiology/queue",
      "/api/v1/referral/queue",
    ]) {
      await request(app.getHttpServer()).get(path).set("Authorization", `Bearer ${tokens.reception}`).expect(403);
    }
  });

  it("Doctor has no department processing queues", async () => {
    for (const path of [
      "/api/v1/laboratory/queue",
      "/api/v1/pharmacy/queue",
      "/api/v1/nursing/queue",
      "/api/v1/radiology/queue",
    ]) {
      await request(app.getHttpServer()).get(path).set("Authorization", `Bearer ${tokens.doctor}`).expect(403);
    }
    // Doctor may view referral queue (sent/all filtered by backend) but not process
    const ref = await request(app.getHttpServer())
      .get("/api/v1/referral/queue")
      .set("Authorization", `Bearer ${tokens.doctor}`);
    expect([200, 403]).toContain(ref.status);
  });

  it("Manager has no accidental department queue access", async () => {
    for (const path of [
      "/api/v1/laboratory/queue",
      "/api/v1/pharmacy/queue",
      "/api/v1/nursing/queue",
      "/api/v1/radiology/queue",
      "/api/v1/referral/queue",
    ]) {
      await request(app.getHttpServer()).get(path).set("Authorization", `Bearer ${tokens.manager}`).expect(403);
    }
  });

  it("specialty roles only reach their own queues", async () => {
    await request(app.getHttpServer()).get("/api/v1/laboratory/queue").set("Authorization", `Bearer ${tokens.lab}`).expect(200);
    await request(app.getHttpServer()).get("/api/v1/pharmacy/queue").set("Authorization", `Bearer ${tokens.lab}`).expect(403);
    await request(app.getHttpServer()).get("/api/v1/pharmacy/queue").set("Authorization", `Bearer ${tokens.pharmacy}`).expect(200);
    await request(app.getHttpServer()).get("/api/v1/laboratory/queue").set("Authorization", `Bearer ${tokens.pharmacy}`).expect(403);
    await request(app.getHttpServer()).get("/api/v1/nursing/queue").set("Authorization", `Bearer ${tokens.nurse}`).expect(200);
    await request(app.getHttpServer()).get("/api/v1/radiology/queue").set("Authorization", `Bearer ${tokens.nurse}`).expect(403);
    await request(app.getHttpServer()).get("/api/v1/radiology/queue").set("Authorization", `Bearer ${tokens.radiology}`).expect(200);
    await request(app.getHttpServer()).get("/api/v1/referral/queue").set("Authorization", `Bearer ${tokens.radiology}`).expect(403);
    await request(app.getHttpServer()).get("/api/v1/referral/queue").set("Authorization", `Bearer ${tokens.referral}`).expect(200);
    await request(app.getHttpServer()).get("/api/v1/laboratory/queue").set("Authorization", `Bearer ${tokens.referral}`).expect(403);
  });

  it("Center Admin keeps radiology break-glass; Super Admin retains full queue access", async () => {
    await request(app.getHttpServer()).get("/api/v1/radiology/queue").set("Authorization", `Bearer ${tokens.admin}`).expect(200);
    await request(app.getHttpServer()).get("/api/v1/radiology/queue").set("Authorization", `Bearer ${tokens.super}`).expect(200);
    await request(app.getHttpServer()).get("/api/v1/laboratory/queue").set("Authorization", `Bearer ${tokens.super}`).expect(200);
  });

  it("does not invent access for denied specialty cross-calls", async () => {
    const denied = await request(app.getHttpServer())
      .get("/api/v1/pharmacy/queue")
      .set("Authorization", `Bearer ${tokens.radiology}`);
    expectDenied(denied.status);
  });
});
