import { PrismaClient, OrderType, DepartmentType } from "@prisma/client";

type ForeignOrderFixture = {
  organizationId: string;
  clinicalOrderId: string;
  patientId: string;
  cleanup: () => Promise<void>;
};

/**
 * Creates a minimal foreign-org clinical order (+ satellite) for cross-org isolation tests.
 * Does not create login users; Org A specialty tokens attempt to access these IDs.
 */
export async function createForeignClinicalOrder(
  prisma: PrismaClient,
  orderType: OrderType,
  stamp: string,
): Promise<ForeignOrderFixture> {
  const deptType: DepartmentType =
    orderType === "LAB"
      ? "LABORATORY"
      : orderType === "PHARMACY"
        ? "PHARMACY"
        : orderType === "NURSING"
          ? "NURSING"
          : orderType === "RADIOLOGY"
            ? "RADIOLOGY"
            : "ADMIN";

  const org = await prisma.organization.create({
    data: {
      nameAr: `عزل ${stamp}`,
      nameEn: `Iso ${orderType} ${stamp}`,
      timezone: "Asia/Riyadh",
      locale: "ar",
    },
  });
  const dept = await prisma.department.create({
    data: {
      organizationId: org.id,
      type: deptType,
      code: `X${orderType.slice(0, 3)}${stamp}`.slice(0, 12),
      nameAr: "قسم",
      nameEn: "Dept",
    },
  });
  const clinic = await prisma.department.create({
    data: {
      organizationId: org.id,
      type: "CLINIC",
      code: `XC${stamp}`.slice(0, 12),
      nameAr: "عيادة",
      nameEn: "Clinic",
    },
  });
  const doctor = await prisma.user.create({
    data: {
      organizationId: org.id,
      email: `fx.${orderType.toLowerCase()}.${stamp}@iso.local`,
      passwordHash: "x",
      fullNameAr: "طبيب",
      fullNameEn: "Foreign Doctor",
      homeClinicId: clinic.id,
    },
  });
  const patient = await prisma.patient.create({
    data: {
      organizationId: org.id,
      mrn: `FX-${stamp}-${orderType.slice(0, 3)}`,
      fullNameAr: "مريض أجنبي",
      fullNameEn: `Foreign Patient ${stamp}`,
      dateOfBirth: new Date("1990-01-01"),
      gender: "MALE",
      phone: `0599${stamp}`.slice(0, 10),
    },
  });
  const encounter = await prisma.encounter.create({
    data: {
      organizationId: org.id,
      patientId: patient.id,
      doctorId: doctor.id,
      departmentId: clinic.id,
      status: "IN_PROGRESS",
    },
  });
  const order = await prisma.clinicalOrder.create({
    data: {
      organizationId: org.id,
      orderNumber: `FX-${orderType}-${stamp}`,
      patientId: patient.id,
      encounterId: encounter.id,
      orderingDoctorId: doctor.id,
      departmentId: dept.id,
      orderType,
      status: "PENDING",
      items: { create: [{ nameAr: "بند", nameEn: "Item", quantity: 1 }] },
    },
  });

  if (orderType === "LAB") {
    await prisma.labOrder.create({ data: { organizationId: org.id, clinicalOrderId: order.id } });
  } else if (orderType === "PHARMACY") {
    await prisma.pharmacyOrder.create({ data: { organizationId: org.id, clinicalOrderId: order.id } });
  } else if (orderType === "NURSING") {
    await prisma.nursingOrder.create({ data: { organizationId: org.id, clinicalOrderId: order.id } });
  } else if (orderType === "RADIOLOGY") {
    await prisma.radiologyOrder.create({ data: { organizationId: org.id, clinicalOrderId: order.id } });
  } else if (orderType === "REFERRAL") {
    await prisma.referralOrder.create({
      data: {
        organizationId: org.id,
        clinicalOrderId: order.id,
        destinationKind: "EXTERNAL",
        externalName: "External",
        externalFacility: "Hospital",
        requestedService: "Consult",
      },
    });
  }

  return {
    organizationId: org.id,
    clinicalOrderId: order.id,
    patientId: patient.id,
    cleanup: async () => {
      await prisma.clinicalOrder.deleteMany({ where: { organizationId: org.id } }).catch(() => undefined);
      await prisma.encounter.deleteMany({ where: { organizationId: org.id } }).catch(() => undefined);
      await prisma.patient.deleteMany({ where: { organizationId: org.id } }).catch(() => undefined);
      await prisma.user.deleteMany({ where: { organizationId: org.id } }).catch(() => undefined);
      await prisma.department.deleteMany({ where: { organizationId: org.id } }).catch(() => undefined);
      await prisma.organization.delete({ where: { id: org.id } }).catch(() => undefined);
    },
  };
}
