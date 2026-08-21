import { INestApplication, ValidationPipe } from "@nestjs/common";
import { NestFactory } from "@nestjs/core";
import cookieParser = require("cookie-parser");
import request from "supertest";
import { AppModule } from "../src/app.module";
import { PrismaClient } from "@prisma/client";

const PASSWORD = "Password123!";

describe("End-to-end clinical journey", () => {
  let app: INestApplication;
  let prisma: PrismaClient;
  let reception: string;
  let doctor: string;
  let lab: string;
  let pharmacy: string;
  let nurse: string;
  let radiology: string;
  let coordinator: string;
  const stamp = Date.now().toString().slice(-8);
  const ids: {
    organizationId?: string;
    patientId?: string;
    encounterId?: string;
    orderingDoctorId?: string;
    appointmentId?: string;
    labOrderId?: string;
    pharmacyOrderId?: string;
    nursingOrderId?: string;
    radiologyOrderId?: string;
    referralOrderId?: string;
  } = {};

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
    reception = await login("reception@alnoor.local");
    doctor = await login("dr.ali@alnoor.local");
    lab = await login("lab@alnoor.local");
    pharmacy = await login("pharmacy@alnoor.local");
    nurse = await login("nurse@alnoor.local");
    radiology = await login("radiology@alnoor.local");
    coordinator = await login("referral@alnoor.local");
  }, 60000);

  afterAll(async () => {
    try {
      if (ids.patientId) {
        await prisma.patientTimelineEvent.deleteMany({ where: { patientId: ids.patientId } });
        await prisma.clinicalOrder.deleteMany({ where: { patientId: ids.patientId } });
        await prisma.encounter.deleteMany({ where: { patientId: ids.patientId } });
        await prisma.appointment.deleteMany({ where: { patientId: ids.patientId } });
        await prisma.patient.deleteMany({ where: { id: ids.patientId } });
      }
    } finally {
      await app.close();
      await prisma.$disconnect();
    }
  });

  it("runs the full Reception → clinical departments → close journey with consistent IDs", async () => {
    const doctors = await request(app.getHttpServer())
      .get("/api/v1/doctors")
      .set("Authorization", `Bearer ${reception}`)
      .expect(200);
    const ali = doctors.body.find((d: any) => d.email === "dr.ali@alnoor.local") ?? doctors.body[1];
    const sara = doctors.body.find((d: any) => d.email === "dr.sara@alnoor.local") ?? doctors.body[3];
    const departmentId = ali.homeClinicId || ali.homeClinic?.id;
    ids.orderingDoctorId = ali.id;
    ids.organizationId = ali.organizationId;

    const patient = await request(app.getHttpServer())
      .post("/api/v1/patients")
      .set("Authorization", `Bearer ${reception}`)
      .send({
        fullNameAr: "رحلة تكامل",
        fullNameEn: `E2E Journey ${stamp}`,
        dateOfBirth: "1985-07-07",
        gender: "MALE",
        phone: `0588${stamp}`.slice(0, 10),
        forceCreate: true,
      })
      .expect(201);
    ids.patientId = patient.body.id;
    expect(patient.body.organizationId || ids.organizationId).toBeTruthy();

    const startsAt = new Date(Date.now() + 72 * 60 * 60 * 1000);
    const endsAt = new Date(startsAt.getTime() + 30 * 60 * 1000);
    const appt = await request(app.getHttpServer())
      .post("/api/v1/appointments")
      .set("Authorization", `Bearer ${reception}`)
      .send({
        patientId: ids.patientId,
        doctorId: ali.id,
        departmentId,
        startsAt: startsAt.toISOString(),
        endsAt: endsAt.toISOString(),
        reason: "E2E journey",
      })
      .expect(201);
    ids.appointmentId = appt.body.id;
    expect(appt.body.patientId).toBe(ids.patientId);

    await request(app.getHttpServer())
      .post(`/api/v1/appointments/${ids.appointmentId}/arrive`)
      .set("Authorization", `Bearer ${reception}`)
      .expect(201);

    const enc = await request(app.getHttpServer())
      .post("/api/v1/encounters")
      .set("Authorization", `Bearer ${doctor}`)
      .send({ patientId: ids.patientId, departmentId, appointmentId: ids.appointmentId })
      .expect(201);
    ids.encounterId = enc.body.id;
    expect(enc.body.patientId).toBe(ids.patientId);
    expect(enc.body.doctorId).toBe(ids.orderingDoctorId);

    await request(app.getHttpServer())
      .post(`/api/v1/encounters/${ids.encounterId}/notes`)
      .set("Authorization", `Bearer ${doctor}`)
      .send({ body: "E2E consultation note", section: "SUBJECTIVE" })
      .expect(201);

    const labCatalog = await request(app.getHttpServer())
      .get("/api/v1/laboratory/catalog")
      .set("Authorization", `Bearer ${doctor}`)
      .expect(200);
    const labTest = labCatalog.body[0];
    const labOrder = await request(app.getHttpServer())
      .post("/api/v1/clinical-orders")
      .set("Authorization", `Bearer ${doctor}`)
      .send({
        encounterId: ids.encounterId,
        orderType: "LAB",
        items: [{ nameAr: labTest.nameAr, nameEn: labTest.nameEn, labTestId: labTest.id, catalogCode: labTest.code }],
      })
      .expect(201);
    ids.labOrderId = labOrder.body.id;
    expect(labOrder.body.patientId).toBe(ids.patientId);
    expect(labOrder.body.encounterId).toBe(ids.encounterId);
    expect(labOrder.body.orderingDoctorId).toBe(ids.orderingDoctorId);
    expect(labOrder.body.organizationId).toBeTruthy();
    ids.organizationId = labOrder.body.organizationId;

    await request(app.getHttpServer())
      .post(`/api/v1/laboratory/orders/${ids.labOrderId}/accept`)
      .set("Authorization", `Bearer ${lab}`)
      .expect(201);
    const sample = await request(app.getHttpServer())
      .post(`/api/v1/laboratory/orders/${ids.labOrderId}/sample`)
      .set("Authorization", `Bearer ${lab}`)
      .send({})
      .expect(201);
    await request(app.getHttpServer())
      .post(`/api/v1/laboratory/orders/${ids.labOrderId}/process`)
      .set("Authorization", `Bearer ${lab}`)
      .expect(201);
    await request(app.getHttpServer())
      .post(`/api/v1/laboratory/orders/${ids.labOrderId}/results`)
      .set("Authorization", `Bearer ${lab}`)
      .send({
        items: [{ name: labTest.nameEn, value: "11.1", orderItemId: sample.body.items[0].id, labTestId: labTest.id }],
      })
      .expect(201);
    await request(app.getHttpServer())
      .post(`/api/v1/laboratory/orders/${ids.labOrderId}/verify`)
      .set("Authorization", `Bearer ${lab}`)
      .expect(201);
    expect((await prisma.clinicalOrder.findUnique({ where: { id: ids.labOrderId } }))?.status).toBe("COMPLETED");

    const rxCatalog = await request(app.getHttpServer())
      .get("/api/v1/pharmacy/catalog")
      .set("Authorization", `Bearer ${doctor}`)
      .expect(200);
    const med = rxCatalog.body.find((m: any) => m.code === "MET500") ?? rxCatalog.body[0];
    const rx = await request(app.getHttpServer())
      .post("/api/v1/clinical-orders")
      .set("Authorization", `Bearer ${doctor}`)
      .send({
        encounterId: ids.encounterId,
        orderType: "PHARMACY",
        items: [
          {
            nameAr: med.nameAr,
            nameEn: med.nameEn,
            medicationId: med.id,
            catalogCode: med.code,
            quantity: 1,
            metadata: { dosage: "500mg", frequency: "QD", duration: "1d" },
          },
        ],
      })
      .expect(201);
    ids.pharmacyOrderId = rx.body.id;
    expect(rx.body.patientId).toBe(ids.patientId);
    expect(rx.body.encounterId).toBe(ids.encounterId);
    expect(rx.body.orderingDoctorId).toBe(ids.orderingDoctorId);
    expect(rx.body.organizationId).toBe(ids.organizationId);

    await request(app.getHttpServer())
      .post(`/api/v1/pharmacy/orders/${ids.pharmacyOrderId}/process`)
      .set("Authorization", `Bearer ${pharmacy}`)
      .expect(201);
    const lot = await prisma.inventoryLot.create({
      data: {
        medicationId: med.id,
        batchNumber: `E2E-${stamp}`,
        expiryDate: new Date("2031-01-01"),
        quantity: 10,
      },
    });
    const rxDetail = await request(app.getHttpServer())
      .get(`/api/v1/pharmacy/orders/${ids.pharmacyOrderId}`)
      .set("Authorization", `Bearer ${pharmacy}`)
      .expect(200);
    await request(app.getHttpServer())
      .post(`/api/v1/pharmacy/orders/${ids.pharmacyOrderId}/dispense`)
      .set("Authorization", `Bearer ${pharmacy}`)
      .send({ items: [{ pharmacyOrderItemId: rxDetail.body.items[0].id, lotId: lot.id, quantity: 1 }] })
      .expect(201);
    expect((await prisma.clinicalOrder.findUnique({ where: { id: ids.pharmacyOrderId } }))?.status).toBe("COMPLETED");

    const nurCatalog = await request(app.getHttpServer())
      .get("/api/v1/nursing/catalog")
      .set("Authorization", `Bearer ${doctor}`)
      .expect(200);
    const proc = nurCatalog.body[0];
    const nur = await request(app.getHttpServer())
      .post("/api/v1/clinical-orders")
      .set("Authorization", `Bearer ${doctor}`)
      .send({
        encounterId: ids.encounterId,
        orderType: "NURSING",
        items: [{ nameAr: proc.nameAr, nameEn: proc.nameEn, procedureId: proc.id, catalogCode: proc.code, quantity: 1 }],
      })
      .expect(201);
    ids.nursingOrderId = nur.body.id;
    expect(nur.body.patientId).toBe(ids.patientId);
    expect(nur.body.encounterId).toBe(ids.encounterId);
    expect(nur.body.orderingDoctorId).toBe(ids.orderingDoctorId);

    await request(app.getHttpServer())
      .post(`/api/v1/nursing/orders/${ids.nursingOrderId}/accept`)
      .set("Authorization", `Bearer ${nurse}`)
      .expect(201);
    await request(app.getHttpServer())
      .post(`/api/v1/nursing/orders/${ids.nursingOrderId}/start`)
      .set("Authorization", `Bearer ${nurse}`)
      .expect(201);
    const nurItems = await prisma.clinicalOrderItem.findMany({ where: { orderId: ids.nursingOrderId } });
    await request(app.getHttpServer())
      .post(`/api/v1/nursing/orders/${ids.nursingOrderId}/complete`)
      .set("Authorization", `Bearer ${nurse}`)
      .send({ orderItemId: nurItems[0].id })
      .expect(201);
    expect((await prisma.clinicalOrder.findUnique({ where: { id: ids.nursingOrderId } }))?.status).toBe("COMPLETED");

    const radCatalog = await request(app.getHttpServer())
      .get("/api/v1/radiology/catalog")
      .set("Authorization", `Bearer ${doctor}`)
      .expect(200);
    const study = radCatalog.body[0];
    const rad = await request(app.getHttpServer())
      .post("/api/v1/clinical-orders")
      .set("Authorization", `Bearer ${doctor}`)
      .send({
        encounterId: ids.encounterId,
        orderType: "RADIOLOGY",
        items: [
          { nameAr: study.nameAr, nameEn: study.nameEn, radiologyStudyId: study.id, catalogCode: study.code, quantity: 1 },
        ],
      })
      .expect(201);
    ids.radiologyOrderId = rad.body.id;
    expect(rad.body.patientId).toBe(ids.patientId);
    expect(rad.body.encounterId).toBe(ids.encounterId);
    expect(rad.body.orderingDoctorId).toBe(ids.orderingDoctorId);

    await request(app.getHttpServer())
      .post(`/api/v1/radiology/orders/${ids.radiologyOrderId}/accept`)
      .set("Authorization", `Bearer ${radiology}`)
      .expect(201);
    await request(app.getHttpServer())
      .post(`/api/v1/radiology/orders/${ids.radiologyOrderId}/start`)
      .set("Authorization", `Bearer ${radiology}`)
      .expect(201);
    const radItems = await prisma.clinicalOrderItem.findMany({ where: { orderId: ids.radiologyOrderId } });
    await request(app.getHttpServer())
      .post(`/api/v1/radiology/orders/${ids.radiologyOrderId}/complete`)
      .set("Authorization", `Bearer ${radiology}`)
      .send({ orderItemId: radItems[0].id })
      .expect(201);
    expect((await prisma.clinicalOrder.findUnique({ where: { id: ids.radiologyOrderId } }))?.status).toBe("COMPLETED");

    const referral = await request(app.getHttpServer())
      .post("/api/v1/clinical-orders")
      .set("Authorization", `Bearer ${doctor}`)
      .send({
        encounterId: ids.encounterId,
        orderType: "REFERRAL",
        items: [
          {
            nameAr: "استشارة",
            nameEn: "Consultation",
            metadata: {
              destinationKind: "INTERNAL_DOCTOR",
              targetDoctorId: sara.id,
              reason: "E2E referral",
              requestedService: "Dermatology",
            },
          },
        ],
      })
      .expect(201);
    ids.referralOrderId = referral.body.id;
    expect(referral.body.patientId).toBe(ids.patientId);
    expect(referral.body.encounterId).toBe(ids.encounterId);
    expect(referral.body.orderingDoctorId).toBe(ids.orderingDoctorId);

    await request(app.getHttpServer())
      .post(`/api/v1/referral/orders/${ids.referralOrderId}/accept`)
      .set("Authorization", `Bearer ${coordinator}`)
      .expect(201);
    await request(app.getHttpServer())
      .post(`/api/v1/referral/orders/${ids.referralOrderId}/start`)
      .set("Authorization", `Bearer ${coordinator}`)
      .expect(201);
    await request(app.getHttpServer())
      .post(`/api/v1/referral/orders/${ids.referralOrderId}/complete`)
      .set("Authorization", `Bearer ${coordinator}`)
      .expect(201);
    expect((await prisma.clinicalOrder.findUnique({ where: { id: ids.referralOrderId } }))?.status).toBe("COMPLETED");

    await request(app.getHttpServer())
      .post(`/api/v1/encounters/${ids.encounterId}/close`)
      .set("Authorization", `Bearer ${doctor}`)
      .expect(201);

    const timeline = await request(app.getHttpServer())
      .get(`/api/v1/patients/${ids.patientId}/timeline`)
      .set("Authorization", `Bearer ${doctor}`)
      .expect(200);
    const types = new Set(timeline.body.map((e: any) => e.eventType));
    expect(types.has("patient.registered") || types.has("encounter.opened") || types.has("encounter.started")).toBe(true);
    expect([...types].some((t) => String(t).includes("order.created") || String(t).includes("lab") || String(t).includes("laboratory"))).toBe(
      true,
    );
    expect([...types].some((t) => String(t).includes("pharmacy"))).toBe(true);
    expect([...types].some((t) => String(t).includes("nursing"))).toBe(true);
    expect([...types].some((t) => String(t).includes("radiology"))).toBe(true);
    expect([...types].some((t) => String(t).includes("referral"))).toBe(true);
    expect(types.has("encounter.closed")).toBe(true);

    for (const ev of timeline.body) {
      expect(ev.patientId).toBe(ids.patientId);
      if (ev.encounterId) expect(ev.encounterId).toBe(ids.encounterId);
    }

    const orderIds = [
      ids.labOrderId,
      ids.pharmacyOrderId,
      ids.nursingOrderId,
      ids.radiologyOrderId,
      ids.referralOrderId,
    ];
    for (const orderId of orderIds) {
      const row = await prisma.clinicalOrder.findUnique({ where: { id: orderId } });
      expect(row?.patientId).toBe(ids.patientId);
      expect(row?.encounterId).toBe(ids.encounterId);
      expect(row?.organizationId).toBe(ids.organizationId);
      expect(row?.orderingDoctorId).toBe(ids.orderingDoctorId);
    }
  }, 120000);
});
