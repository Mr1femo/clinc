import { PrismaClient } from "@prisma/client";
import * as bcrypt from "bcryptjs";
import { ALL_PERMISSIONS, ROLE_PERMISSIONS, ROLE_KEYS } from "../../../packages/shared/src";

const prisma = new PrismaClient();

/**
 * Destructive wipe is opt-in only.
 * - Empty DB: seed may proceed without ALLOW_SEED_WIPE.
 * - Non-empty DB: requires ALLOW_SEED_WIPE=true.
 * - NODE_ENV=production: still requires the flag; never wipes silently.
 */
async function ensureWipeAllowed(): Promise<boolean> {
  const orgCount = await prisma.organization.count();
  const wipe = process.env.ALLOW_SEED_WIPE === "true";
  if (orgCount === 0) return false;
  if (!wipe) {
    throw new Error(
      "Refusing to wipe existing database data. " +
        "Re-run with ALLOW_SEED_WIPE=true only if you intentionally want a full reset. " +
        "Production databases must never be wiped silently.",
    );
  }
  if (process.env.NODE_ENV === "production") {
    console.warn("[seed] ALLOW_SEED_WIPE=true in production — performing destructive reset");
  }
  return true;
}

async function wipeAll() {
  await prisma.$transaction(async (tx) => {
    await tx.outboxEvent.deleteMany();
    await tx.notification.deleteMany();
    await tx.payment.deleteMany();
    await tx.invoiceItem.deleteMany();
    await tx.invoice.deleteMany();
    await tx.dispenseItem.deleteMany();
    await tx.dispense.deleteMany();
    await tx.pharmacyOrderItem.deleteMany();
    await tx.labResultItem.deleteMany();
    await tx.labResult.deleteMany();
    await tx.labSample.deleteMany();
    await tx.nursingProcedureRecord.deleteMany();
    await tx.vitalSign.deleteMany();
    await tx.clinicalOrderItem.deleteMany();
    await tx.orderStatusHistory.deleteMany();
    await tx.labOrder.deleteMany();
    await tx.pharmacyOrder.deleteMany();
    await tx.nursingOrder.deleteMany();
    await tx.radiologyOrder.deleteMany();
    await tx.referralOrder.deleteMany();
    await tx.clinicalOrder.deleteMany();
    await tx.clinicalNote.deleteMany();
    await tx.diagnosis.deleteMany();
    await tx.symptom.deleteMany();
    await tx.treatmentPlan.deleteMany();
    await tx.encounter.deleteMany();
    await tx.appointment.deleteMany();
    await tx.patientTimelineEvent.deleteMany();
    await tx.auditLog.deleteMany();
    await tx.patientDocument.deleteMany();
    await tx.patientMedication.deleteMany();
    await tx.medicalHistoryEntry.deleteMany();
    await tx.patientPreviousDoctor.deleteMany();
    await tx.chronicCondition.deleteMany();
    await tx.patientAllergy.deleteMany();
    await tx.emergencyContact.deleteMany();
    await tx.patient.deleteMany();
    await tx.session.deleteMany();
    await tx.userRole.deleteMany();
    await tx.userDepartment.deleteMany();
    await tx.rolePermission.deleteMany();
    await tx.user.deleteMany();
    await tx.role.deleteMany();
    await tx.permission.deleteMany();
    await tx.inventoryLot.deleteMany();
    await tx.priceListItem.deleteMany();
    await tx.labTest.deleteMany();
    await tx.medication.deleteMany();
    await tx.nursingProcedure.deleteMany();
    await tx.radiologyStudyRecord.deleteMany();
    await tx.radiologyStudy.deleteMany();
    await tx.numberSequence.deleteMany();
    await tx.department.deleteMany();
    await tx.organization.deleteMany();
  });
}

async function main() {
  const passwordHash = await bcrypt.hash("Password123!", 10);
  const shouldWipe = await ensureWipeAllowed();
  if (shouldWipe) {
    await wipeAll();
  }

  const org = await prisma.organization.create({
    data: { nameAr: "مركز النور الطبي", nameEn: "Al-Noor Medical Center", timezone: "Asia/Riyadh", locale: "ar" },
  });

  for (const key of ALL_PERMISSIONS) {
    await prisma.permission.create({ data: { key, description: key } });
  }
  const permissions = await prisma.permission.findMany();
  const permByKey = Object.fromEntries(permissions.map((p) => [p.key, p]));

  const roles = {};
  for (const key of ROLE_KEYS) {
    const names: Record<string, { ar: string; en: string }> = {
      SUPER_ADMIN: { ar: "مدير النظام", en: "Super Admin" },
      CENTER_ADMIN: { ar: "مدير المركز", en: "Medical Center Admin" },
      DOCTOR: { ar: "طبيب", en: "Doctor" },
      NURSE: { ar: "ممرض", en: "Nurse" },
      LAB_TECH: { ar: "فني مختبر", en: "Laboratory Technician" },
      PHARMACIST: { ar: "صيدلي", en: "Pharmacist" },
      RADIOLOGY_TECH: { ar: "فني أشعة", en: "Radiology Technician" },
      REFERRAL_COORDINATOR: { ar: "منسق الإحالات", en: "Referral Coordinator" },
      RECEPTIONIST: { ar: "موظف استقبال", en: "Receptionist" },
      ACCOUNTANT: { ar: "محاسب", en: "Accountant" },
      MANAGER: { ar: "مدير تشغيلي", en: "Manager" },
    };
    const role = await prisma.role.create({
      data: {
        organizationId: org.id,
        key,
        nameAr: names[key].ar,
        nameEn: names[key].en,
        permissions: {
          create: ROLE_PERMISSIONS[key].map((pk) => ({ permissionId: permByKey[pk].id })),
        },
      },
    });
    roles[key] = role;
  }

  const depts = {
    intmed: await prisma.department.create({
      data: { organizationId: org.id, type: "CLINIC", code: "INTMED", nameAr: "الباطنة", nameEn: "Internal Medicine" },
    }),
    derm: await prisma.department.create({
      data: { organizationId: org.id, type: "CLINIC", code: "DERM", nameAr: "الجلدية", nameEn: "Dermatology" },
    }),
    pedia: await prisma.department.create({
      data: { organizationId: org.id, type: "CLINIC", code: "PEDIA", nameAr: "الأطفال", nameEn: "Pediatrics" },
    }),
    lab: await prisma.department.create({
      data: { organizationId: org.id, type: "LABORATORY", code: "LAB", nameAr: "المختبر", nameEn: "Laboratory" },
    }),
    pharm: await prisma.department.create({
      data: { organizationId: org.id, type: "PHARMACY", code: "PHARM", nameAr: "الصيدلية", nameEn: "Pharmacy" },
    }),
    nurs: await prisma.department.create({
      data: { organizationId: org.id, type: "NURSING", code: "NURS", nameAr: "العيادة التمريضية", nameEn: "Nursing Clinic" },
    }),
    rad: await prisma.department.create({
      data: { organizationId: org.id, type: "RADIOLOGY", code: "RAD", nameAr: "الأشعة", nameEn: "Radiology" },
    }),
    admin: await prisma.department.create({
      data: { organizationId: org.id, type: "ADMIN", code: "ADMIN", nameAr: "الإدارة", nameEn: "Administration" },
    }),
  };

  async function createUser(opts: {
    email: string;
    ar: string;
    en: string;
    role: string;
    dept?: any;
    homeClinicId?: string;
  }) {
    return prisma.user.create({
      data: {
        organizationId: org.id,
        email: opts.email,
        passwordHash,
        fullNameAr: opts.ar,
        fullNameEn: opts.en,
        homeClinicId: opts.homeClinicId,
        userRoles: { create: { roleId: roles[opts.role].id, organizationId: org.id, departmentId: opts.dept?.id } },
        userDepartments: opts.dept ? { create: { departmentId: opts.dept.id } } : undefined,
      },
    });
  }

  const superAdmin = await createUser({ email: "superadmin@alnoor.local", ar: "مدير النظام", en: "Super Admin", role: "SUPER_ADMIN", dept: depts.admin });
  const admin = await createUser({ email: "admin@alnoor.local", ar: "سارة الإدارة", en: "Sara Admin", role: "CENTER_ADMIN", dept: depts.admin });
  const drAhmed = await createUser({ email: "dr.ahmed@alnoor.local", ar: "د. أحمد", en: "Dr. Ahmed", role: "DOCTOR", dept: depts.intmed, homeClinicId: depts.intmed.id });
  const drAli = await createUser({ email: "dr.ali@alnoor.local", ar: "د. علي", en: "Dr. Ali", role: "DOCTOR", dept: depts.intmed, homeClinicId: depts.intmed.id });
  const drSara = await createUser({ email: "dr.sara@alnoor.local", ar: "د. سارة", en: "Dr. Sara", role: "DOCTOR", dept: depts.derm, homeClinicId: depts.derm.id });
  const drOmar = await createUser({ email: "dr.omar@alnoor.local", ar: "د. عمر", en: "Dr. Omar", role: "DOCTOR", dept: depts.derm, homeClinicId: depts.derm.id });
  const drHassan = await createUser({ email: "dr.hassan@alnoor.local", ar: "د. حسن", en: "Dr. Hassan", role: "DOCTOR", dept: depts.pedia, homeClinicId: depts.pedia.id });
  const nurse = await createUser({ email: "nurse@alnoor.local", ar: "الممرضة فاطمة", en: "Nurse Fatima", role: "NURSE", dept: depts.nurs });
  const labTech = await createUser({ email: "lab@alnoor.local", ar: "فني المختبر خالد", en: "Lab Tech Khaled", role: "LAB_TECH", dept: depts.lab });
  const pharmacist = await createUser({ email: "pharmacy@alnoor.local", ar: "الصيدلي يوسف", en: "Pharmacist Yousef", role: "PHARMACIST", dept: depts.pharm });
  const radiologyTech = await createUser({
    email: "radiology@alnoor.local",
    ar: "فني الأشعة سامي",
    en: "Radiology Tech Sami",
    role: "RADIOLOGY_TECH",
    dept: depts.rad,
  });
  const referralCoordinator = await createUser({
    email: "referral@alnoor.local",
    ar: "منسق الإحالات خالد",
    en: "Referral Coordinator Khaled",
    role: "REFERRAL_COORDINATOR",
    dept: depts.admin,
  });
  const reception = await createUser({ email: "reception@alnoor.local", ar: "منى الاستقبال", en: "Mona Reception", role: "RECEPTIONIST", dept: depts.admin });
  const accountant = await createUser({ email: "accountant@alnoor.local", ar: "المحاسب فهد", en: "Accountant Fahad", role: "ACCOUNTANT", dept: depts.admin });
  const manager = await createUser({ email: "manager@alnoor.local", ar: "المدير نورة", en: "Manager Noura", role: "MANAGER", dept: depts.admin });
  void superAdmin;
  void admin;
  void drAli;
  void drOmar;
  void drHassan;
  void reception;
  void accountant;
  void manager;
  void radiologyTech;
  void referralCoordinator;

  const cbc = await prisma.labTest.create({
    data: { organizationId: org.id, code: "CBC", nameAr: "صورة دم كاملة", nameEn: "CBC", specimenType: "Blood", unit: "g/dL" },
  });
  const hba1c = await prisma.labTest.create({
    data: {
      organizationId: org.id,
      code: "HBA1C",
      nameAr: "السكر التراكمي",
      nameEn: "HbA1c",
      specimenType: "Blood",
      unit: "%",
      refLow: 4.0,
      refHigh: 5.6,
    },
  });
  await prisma.labTest.create({
    data: { organizationId: org.id, code: "GLU", nameAr: "سكر الدم", nameEn: "Glucose", specimenType: "Blood", unit: "mg/dL", refLow: 70, refHigh: 100 },
  });

  const metformin = await prisma.medication.create({
    data: {
      organizationId: org.id,
      code: "MET500",
      nameAr: "ميتفورمين 500",
      nameEn: "Metformin 500mg",
      form: "tablet",
      strength: "500mg",
      lowStockThreshold: 20,
      lots: {
        create: [
          { batchNumber: "B-2026-01", expiryDate: new Date("2027-06-01"), quantity: 200 },
          { batchNumber: "B-2026-02", expiryDate: new Date("2026-09-15"), quantity: 15 },
        ],
      },
    },
    include: { lots: true },
  });
  await prisma.medication.create({
    data: {
      organizationId: org.id,
      code: "NS500",
      nameAr: "محلول ملحي 500 مل",
      nameEn: "Normal Saline 500ml",
      form: "IV",
      lots: { create: { batchNumber: "NS-88", expiryDate: new Date("2027-01-01"), quantity: 40 } },
    },
  });
  await prisma.medication.create({
    data: {
      organizationId: org.id,
      code: "AMOX500",
      nameAr: "أموكسيسيلين 500",
      nameEn: "Amoxicillin 500mg",
      form: "capsule",
      lowStockThreshold: 50,
      lots: { create: { batchNumber: "AM-11", expiryDate: new Date("2026-08-25"), quantity: 8 } },
    },
  });

  const iv = await prisma.nursingProcedure.create({
    data: { organizationId: org.id, code: "IVNS", nameAr: "محلول وريدي", nameEn: "IV Fluid" },
  });
  await prisma.nursingProcedure.createMany({
    data: [
      { organizationId: org.id, code: "INJ", nameAr: "حقنة", nameEn: "Injection" },
      { organizationId: org.id, code: "DRESS", nameAr: "تضميد", nameEn: "Dressing" },
      { organizationId: org.id, code: "VITALS", nameAr: "علامات حيوية", nameEn: "Vital Signs" },
      { organizationId: org.id, code: "GLUCOSE", nameAr: "قياس السكر", nameEn: "Blood Glucose Check" },
      { organizationId: org.id, code: "NEB", nameAr: "بخار", nameEn: "Nebulization" },
    ],
  });
  await prisma.radiologyStudy.create({
    data: { organizationId: org.id, code: "CXR", nameAr: "أشعة صدر", nameEn: "Chest X-Ray" },
  });
  await prisma.radiologyStudy.createMany({
    data: [
      { organizationId: org.id, code: "CTCHEST", nameAr: "مقطعية صدر", nameEn: "CT Chest" },
      { organizationId: org.id, code: "XRAYKNEE", nameAr: "أشعة ركبة", nameEn: "X-Ray Knee" },
      { organizationId: org.id, code: "USABD", nameAr: "سونار بطن", nameEn: "Abdominal Ultrasound" },
    ],
  });

  await prisma.priceListItem.createMany({
    data: [
      { organizationId: org.id, code: "CONSULT-INT", nameAr: "كشف باطنة", nameEn: "Internal Medicine consult", category: "CONSULTATION", amount: 150 },
      { organizationId: org.id, code: "CBC", nameAr: "صورة دم", nameEn: "CBC", category: "LAB", amount: 40, labTestId: cbc.id },
      { organizationId: org.id, code: "HBA1C", nameAr: "سكر تراكمي", nameEn: "HbA1c", category: "LAB", amount: 60, labTestId: hba1c.id },
      { organizationId: org.id, code: "MET500", nameAr: "ميتفورمين", nameEn: "Metformin", category: "PHARMACY", amount: 25, medicationId: metformin.id },
      { organizationId: org.id, code: "IVNS", nameAr: "محلول وريدي", nameEn: "IV Fluid", category: "NURSING", amount: 80, procedureId: iv.id },
    ],
  });

  const patient = await prisma.patient.create({
    data: {
      organizationId: org.id,
      mrn: "MRN-2026-0001",
      fullNameAr: "أحمد محمد",
      fullNameEn: "Ahmed Mohammed",
      dateOfBirth: new Date("1988-03-12"),
      gender: "MALE",
      phone: "0501234567",
      addressAr: "الرياض",
      addressEn: "Riyadh",
      bloodType: "O+",
      emergencyContacts: { create: { name: "محمد أحمد", relationship: "أخ", phone: "0507654321" } },
      allergies: { create: { substance: "Penicillin", reaction: "Rash", severity: "MODERATE" } },
      chronicConditions: {
        create: { nameAr: "سكري النوع الثاني", nameEn: "Type 2 Diabetes", icd10: "E11" },
      },
      currentMeds: { create: { name: "Metformin 500mg", dosage: "500mg", frequency: "BID", isActive: true } },
    },
  });

  const patient2 = await prisma.patient.create({
    data: {
      organizationId: org.id,
      mrn: "MRN-2026-0002",
      fullNameAr: "نورة العتيبي",
      fullNameEn: "Noura Al-Otaibi",
      dateOfBirth: new Date("1995-11-02"),
      gender: "FEMALE",
      phone: "0559876543",
      addressAr: "جدة",
      addressEn: "Jeddah",
    },
  });

  const day = new Date("2026-08-19T06:30:00.000Z");
  const appt = await prisma.appointment.create({
    data: {
      organizationId: org.id,
      patientId: patient.id,
      doctorId: drAhmed.id,
      departmentId: depts.intmed.id,
      startsAt: new Date("2026-08-19T06:45:00.000Z"),
      reason: "متابعة سكري",
      status: "IN_CONSULTATION",
      arrivedAt: new Date("2026-08-19T06:30:00.000Z"),
    },
  });
  await prisma.appointment.create({
    data: {
      organizationId: org.id,
      patientId: patient2.id,
      doctorId: drSara.id,
      departmentId: depts.derm.id,
      startsAt: new Date("2026-08-19T08:00:00.000Z"),
      reason: "حساسية جلدية",
      status: "BOOKED",
    },
  });

  const encounter = await prisma.encounter.create({
    data: {
      organizationId: org.id,
      patientId: patient.id,
      doctorId: drAhmed.id,
      departmentId: depts.intmed.id,
      appointmentId: appt.id,
      chiefComplaint: "متابعة السكري وإرهاق",
      status: "IN_PROGRESS",
      startedAt: new Date("2026-08-19T06:45:00.000Z"),
    },
  });

  await prisma.clinicalNote.create({
    data: { encounterId: encounter.id, authorId: drAhmed.id, body: "Patient with T2DM, poorly controlled. Fatigue. Plan: labs, metformin refill, IV hydration." },
  });
  await prisma.diagnosis.create({
    data: { encounterId: encounter.id, doctorId: drAhmed.id, icd10: "E11.9", nameAr: "سكري غير مضبوط", nameEn: "Uncontrolled T2DM", isPrimary: true },
  });
  await prisma.symptom.create({ data: { encounterId: encounter.id, nameAr: "إرهاق", nameEn: "Fatigue" } });
  await prisma.treatmentPlan.create({ data: { encounterId: encounter.id, body: "CBC + HbA1c, continue metformin, IV NS 500ml in nursing clinic." } });

  const labOrder = await prisma.clinicalOrder.create({
    data: {
      organizationId: org.id,
      orderNumber: "LAB-2026-0001",
      patientId: patient.id,
      encounterId: encounter.id,
      orderingDoctorId: drAhmed.id,
      departmentId: depts.lab.id,
      orderType: "LAB",
      status: "COMPLETED",
      completedAt: new Date("2026-08-19T08:15:00.000Z"),
      createdAt: new Date("2026-08-19T07:00:00.000Z"),
      items: {
        create: [
          { catalogCode: "CBC", nameAr: "صورة دم كاملة", nameEn: "CBC", labTestId: cbc.id },
          { catalogCode: "HBA1C", nameAr: "السكر التراكمي", nameEn: "HbA1c", labTestId: hba1c.id },
        ],
      },
      statusHistory: { create: { toStatus: "COMPLETED", actorId: labTech.id } },
      labOrder: {
        create: {
          organizationId: org.id,
          substate: "VERIFIED",
          acceptedAt: new Date("2026-08-19T07:10:00.000Z"),
          acceptedById: labTech.id,
        },
      },
    },
    include: { items: true, labOrder: true },
  });
  await prisma.labSample.create({
    data: {
      labOrderId: labOrder.labOrder!.id,
      specimenType: "Blood",
      collectedAt: new Date("2026-08-19T07:30:00.000Z"),
      collectedById: labTech.id,
    },
  });
  await prisma.labResult.create({
    data: {
      organizationId: org.id,
      labOrderId: labOrder.labOrder!.id,
      patientId: patient.id,
      enteredById: labTech.id,
      verifiedById: labTech.id,
      verifiedAt: new Date("2026-08-19T08:15:00.000Z"),
      interpretation: "Elevated HbA1c",
      items: {
        create: [
          { labTestId: cbc.id, orderItemId: labOrder.items[0].id, name: "Hb", value: "13.2", unit: "g/dL", flag: "NORMAL" },
          { labTestId: hba1c.id, orderItemId: labOrder.items[1].id, name: "HbA1c", value: "8.4", unit: "%", flag: "HIGH", refLow: 4, refHigh: 5.6 },
        ],
      },
    },
  });

  const rxOrder = await prisma.clinicalOrder.create({
    data: {
      organizationId: org.id,
      orderNumber: "RX-2026-0001",
      patientId: patient.id,
      encounterId: encounter.id,
      orderingDoctorId: drAhmed.id,
      departmentId: depts.pharm.id,
      orderType: "PHARMACY",
      status: "COMPLETED",
      completedAt: new Date("2026-08-19T08:30:00.000Z"),
      createdAt: new Date("2026-08-19T07:02:00.000Z"),
      items: {
        create: {
          catalogCode: "MET500",
          nameAr: "ميتفورمين 500",
          nameEn: "Metformin 500mg",
          medicationId: metformin.id,
          quantity: 30,
          instructions: "1 tablet BID after meals",
          metadata: { dosage: "500mg", frequency: "BID", duration: "30 days" },
        },
      },
      pharmacyOrder: {
        create: {
          organizationId: org.id,
          substate: "FULLY_DISPENSED",
          items: {
            create: {
              medicationId: metformin.id,
              medicationName: "Metformin 500mg",
              dosage: "500mg",
              frequency: "BID",
              duration: "30 days",
              quantity: 30,
              quantityDispensed: 30,
              instructions: "1 tablet BID after meals",
            },
          },
        },
      },
    },
    include: { pharmacyOrder: { include: { items: true } }, items: true },
  });
  const rxPharmacyItem = rxOrder.pharmacyOrder!.items[0];
  await prisma.pharmacyOrderItem.update({
    where: { id: rxPharmacyItem.id },
    data: { orderItemId: rxOrder.items[0].id },
  });
  const lot = metformin.lots[0];
  const disp = await prisma.dispense.create({
    data: { pharmacyOrderId: rxOrder.pharmacyOrder!.id, pharmacistId: pharmacist.id },
  });
  await prisma.dispenseItem.create({
    data: {
      dispenseId: disp.id,
      lotId: lot.id,
      quantity: 30,
      orderItemId: rxOrder.items[0].id,
      pharmacyOrderItemId: rxPharmacyItem.id,
    },
  });
  await prisma.inventoryLot.update({ where: { id: lot.id }, data: { quantity: { decrement: 30 } } });

  const nurOrder = await prisma.clinicalOrder.create({
    data: {
      organizationId: org.id,
      orderNumber: "NUR-2026-0001",
      patientId: patient.id,
      encounterId: encounter.id,
      orderingDoctorId: drAhmed.id,
      departmentId: depts.nurs.id,
      orderType: "NURSING",
      status: "COMPLETED",
      completedAt: new Date("2026-08-19T09:00:00.000Z"),
      createdAt: new Date("2026-08-19T07:05:00.000Z"),
      items: {
        create: { catalogCode: "IVNS", nameAr: "محلول ملحي 500 مل", nameEn: "IV Normal Saline 500ml", procedureId: iv.id },
      },
      nursingOrder: {
        create: {
          organizationId: org.id,
          substate: "COMPLETED",
          records: {
            create: {
              nurseId: nurse.id,
              procedureDone: "IV Normal Saline 500ml",
              startedAt: new Date("2026-08-19T08:40:00.000Z"),
              endedAt: new Date("2026-08-19T09:00:00.000Z"),
              notes: "Completed without complications",
            },
          },
        },
      },
    },
    include: { nursingOrder: { include: { records: true } }, items: true },
  });
  const nurItem = nurOrder.items[0];
  await prisma.nursingProcedureRecord.update({
    where: { id: nurOrder.nursingOrder!.records[0].id },
    data: { orderItemId: nurItem.id, procedureId: iv.id },
  });

  const events = [
    { at: "06:30", ar: "تم تسجيل المريض", en: "Patient registered", type: "patient.registered", actor: reception.id },
    { at: "06:45", ar: "بدء الكشف الطبي", en: "Doctor consultation started", type: "encounter.started", actor: drAhmed.id },
    { at: "06:55", ar: "إضافة تشخيص: سكري غير مضبوط", en: "Diagnosis added", type: "diagnosis.added", actor: drAhmed.id },
    { at: "07:00", ar: "إنشاء طلب مختبر LAB-2026-0001", en: "Laboratory order created LAB-2026-0001", type: "order.created.LAB", actor: drAhmed.id },
    { at: "07:02", ar: "إنشاء وصفة طبية RX-2026-0001", en: "Prescription created RX-2026-0001", type: "order.created.PHARMACY", actor: drAhmed.id },
    { at: "07:05", ar: "إنشاء طلب تمريض NUR-2026-0001", en: "Nursing order created NUR-2026-0001", type: "order.created.NURSING", actor: drAhmed.id },
    { at: "07:30", ar: "تم سحب العينة", en: "Sample collected", type: "lab.sample-collected", actor: labTech.id },
    { at: "08:15", ar: "اعتماد نتيجة المختبر", en: "Laboratory result verified", type: "lab.result-verified", actor: labTech.id },
    { at: "08:20", ar: "الطبيب راجع النتيجة", en: "Doctor reviewed result", type: "lab.result-reviewed", actor: drAhmed.id },
    { at: "08:30", ar: "صرف الوصفة بالكامل", en: "Prescription dispensed", type: "pharmacy.dispensed", actor: pharmacist.id },
    { at: "09:00", ar: "اكتمال إجراء التمريض", en: "Nursing procedure completed", type: "nursing.completed", actor: nurse.id },
  ];
  for (const e of events) {
    const [h, m] = e.at.split(":").map(Number);
    const occurredAt = new Date(day);
    occurredAt.setUTCHours(h, m, 0, 0);
    await prisma.patientTimelineEvent.create({
      data: {
        organizationId: org.id,
        patientId: patient.id,
        encounterId: encounter.id,
        eventType: e.type,
        titleAr: e.ar,
        titleEn: e.en,
        actorId: e.actor,
        occurredAt,
      },
    });
  }

  await prisma.invoice.create({
    data: {
      organizationId: org.id,
      invoiceNumber: "INV-2026-0001",
      patientId: patient.id,
      encounterId: encounter.id,
      status: "PARTIALLY_PAID",
      total: 355,
      paid: 150,
      createdById: reception.id,
      items: {
        create: [
          { description: "Internal Medicine consult", quantity: 1, unitPrice: 150 },
          { description: "CBC + HbA1c", quantity: 1, unitPrice: 100 },
          { description: "Metformin 500mg x30", quantity: 1, unitPrice: 25 },
          { description: "IV NS 500ml", quantity: 1, unitPrice: 80 },
        ],
      },
      payments: { create: { amount: 150, method: "CASH", receivedById: accountant.id } },
    },
  });

  await prisma.numberSequence.createMany({
    data: [
      { organizationId: org.id, kind: "MRN", year: 2026, current: 2 },
      { organizationId: org.id, kind: "LAB", year: 2026, current: 1 },
      { organizationId: org.id, kind: "RX", year: 2026, current: 1 },
      { organizationId: org.id, kind: "NUR", year: 2026, current: 1 },
      { organizationId: org.id, kind: "INV", year: 2026, current: 1 },
    ],
  });

  console.log("Seed complete. Demo login: dr.ahmed@alnoor.local / Password123!");
}

main()
  .catch((e) => {
    console.error(e);
    process.exit(1);
  })
  .finally(async () => {
    await prisma.$disconnect();
  });
