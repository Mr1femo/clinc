import {
  BadRequestException,
  ConflictException,
  ForbiddenException,
  Injectable,
  NotFoundException,
  StreamableFile,
} from "@nestjs/common";
import { createReadStream, existsSync, mkdirSync, writeFileSync } from "fs";
import { dirname, join } from "path";
import { randomUUID } from "crypto";
import { DocumentCategory, PatientStatus, Prisma, PreviousDoctorKind } from "@prisma/client";
import { PrismaService } from "../common/prisma/prisma.service";
import { NumberingService } from "../common/numbering/numbering.service";
import {
  AllergyDto,
  ConditionDto,
  CreatePatientDto,
  DuplicateCheckDto,
  HistoryDto,
  ListPatientsQueryDto,
  PatientChartPageQueryDto,
  PreviousDoctorDto,
  UpdatePatientDto,
} from "./patients.dto";
import { AuthUser, hasPermission } from "../common/auth/auth-user";
import { AuditService } from "../common/outbox/audit.service";
import { TimelineService } from "../timeline/timeline.service";
import { PatientAccessPolicy } from "../access/patient-access.policy";
import { isDuplicateMatch } from "./duplicate.util";
import { presentPatient } from "./patient.presenter";
import { PERMISSIONS } from "@mcos/shared";

const ALLOWED_DOC_TYPES = new Set(["application/pdf", "image/jpeg", "image/png", "image/webp"]);
const SORTABLE = new Set(["createdAt", "fullNameEn", "mrn", "dateOfBirth"]);

export type UploadedPatientFile = {
  originalname: string;
  mimetype: string;
  buffer: Buffer;
  size: number;
};

@Injectable()
export class PatientsService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly numbering: NumberingService,
    private readonly audit: AuditService,
    private readonly timeline: TimelineService,
    private readonly access: PatientAccessPolicy,
  ) {}

  async list(user: AuthUser, query: ListPatientsQueryDto) {
    const orgId = this.orgId(user);
    const page = query.page ?? 1;
    const pageSize = query.pageSize ?? 20;
    const sort = SORTABLE.has(query.sort ?? "") ? query.sort! : "createdAt";
    const order = query.order === "asc" ? "asc" : "desc";
    const status = query.status ?? PatientStatus.ACTIVE;
    const q = query.q?.trim();

    const where: Prisma.PatientWhereInput = {
      organizationId: orgId,
      status,
      ...(q
        ? {
            OR: [
              { mrn: { contains: q, mode: "insensitive" } },
              { fullNameAr: { contains: q, mode: "insensitive" } },
              { fullNameEn: { contains: q, mode: "insensitive" } },
              { phone: { contains: q } },
              { secondaryPhone: { contains: q } },
              { email: { contains: q, mode: "insensitive" } },
            ],
          }
        : {}),
    };

    const [rows, total] = await this.prisma.$transaction([
      this.prisma.patient.findMany({
        where,
        orderBy: { [sort]: order },
        skip: (page - 1) * pageSize,
        take: pageSize,
      }),
      this.prisma.patient.count({ where }),
    ]);

    return {
      items: rows.map((row) => {
        const presented = presentPatient(row) as Record<string, unknown>;
        const level = this.access.roleAccessLevel(user);
        const redacted = this.access.redact(presented, level);
        return redacted ?? presented;
      }),
      total,
      page,
      pageSize,
    };
  }

  async findDuplicates(user: AuthUser, dto: DuplicateCheckDto, excludeId?: string) {
    const matches = await this.duplicateMatches(this.orgId(user), dto, excludeId);
    return {
      possibleDuplicate: matches.length > 0,
      matches: matches.map(presentPatient),
    };
  }

  async create(user: AuthUser, dto: CreatePatientDto) {
    const orgId = this.orgId(user);
    this.assertDob(dto.dateOfBirth);
    if (!dto.forceCreate) {
      const matches = await this.duplicateMatches(orgId, dto);
      if (matches.length) {
        throw new ConflictException({
          code: "POSSIBLE_DUPLICATE",
          message: "Possible existing patient found.",
          matches: matches.map(presentPatient),
        });
      }
    }

    const patient = await this.prisma.$transaction(async (tx) => {
      const mrn = await this.numbering.next(orgId, "MRN", "MRN", tx);
      const fullNameEn = dto.fullNameEn?.trim() || dto.fullNameAr;
      const previousDoctors = dto.previousDoctors?.length
        ? await Promise.all(dto.previousDoctors.map((row) => this.resolvePreviousDoctor(orgId, row)))
        : [];
      const created = await tx.patient.create({
        data: {
          organizationId: orgId,
          mrn,
          fullNameAr: dto.fullNameAr,
          fullNameEn,
          dateOfBirth: new Date(dto.dateOfBirth),
          gender: dto.gender,
          phone: dto.phone,
          secondaryPhone: dto.secondaryPhone || null,
          email: dto.email || null,
          nationalId: dto.nationalId,
          addressAr: dto.addressAr,
          addressEn: dto.addressEn,
          city: dto.city,
          country: dto.country,
          nationality: dto.nationality,
          bloodType: dto.bloodType,
          maritalStatus: dto.maritalStatus,
          occupation: dto.occupation,
          status: PatientStatus.ACTIVE,
          createdById: user.id,
          updatedById: user.id,
          emergencyContacts: dto.emergencyContacts?.length
            ? { create: dto.emergencyContacts }
            : undefined,
          chronicConditions: dto.reportedConditions?.length
            ? {
                create: dto.reportedConditions.map((c) => ({
                  nameAr: c.nameAr,
                  nameEn: c.nameEn?.trim() || c.nameAr,
                  notes: c.notes,
                  source: "PATIENT_REPORTED" as const,
                  recordedById: user.id,
                })),
              }
            : undefined,
          previousDoctors: previousDoctors.length ? { create: previousDoctors } : undefined,
        },
        include: { emergencyContacts: true, chronicConditions: true, previousDoctors: true },
      });
      await this.audit.log(
        {
          organizationId: orgId,
          userId: user.id,
          action: "patient.created",
          entity: "Patient",
          entityId: created.id,
          newJson: { mrn, patientNumber: mrn, status: PatientStatus.ACTIVE },
        },
        tx,
      );
      await this.timeline.append(
        {
          organizationId: orgId,
          patientId: created.id,
          eventType: "patient.registered",
          titleAr: "تم تسجيل المريض",
          titleEn: "Patient registered",
          actorId: user.id,
        },
        tx,
      );
      return created;
    });
    return presentPatient(patient);
  }

  async get(user: AuthUser, id: string) {
    await this.requireInOrg(user, id);
    const roleLevel = this.access.roleAccessLevel(user);
    const minLevel = roleLevel === "billing" ? "billing" : "limited";
    const level = await this.access.assert(user, id, minLevel);
    const hideClinical =
      user.roles.includes("RECEPTIONIST") ||
      user.roles.includes("ACCOUNTANT") ||
      level === "limited" ||
      level === "billing";

    const patient = await this.prisma.patient.findFirst({
      where: { id, organizationId: user.organizationId! },
      include: {
        emergencyContacts: true,
        allergies: true,
        chronicConditions: true,
        medicalHistory: { orderBy: { recordedAt: "desc" } },
        previousDoctors: {
          include: { internalDoctor: { omit: { passwordHash: true } } },
          orderBy: { createdAt: "desc" },
        },
        currentMeds: true,
        documents: true,
        appointments: {
          include: { doctor: { omit: { passwordHash: true } }, department: true },
          orderBy: { startsAt: "desc" },
          take: 20,
        },
        encounters: hideClinical
          ? {
              select: { id: true, startedAt: true, status: true, departmentId: true, doctorId: true },
              orderBy: { startedAt: "desc" },
              take: 20,
            }
          : {
              include: { doctor: { omit: { passwordHash: true } }, department: true, diagnoses: true },
              orderBy: { startedAt: "desc" },
              take: 20,
            },
        clinicalOrders: hideClinical
          ? false
          : {
              include: {
                items: true,
                orderingDoctor: { omit: { passwordHash: true } },
                department: true,
                referralOrder: {
                  include: {
                    targetDoctor: { select: { id: true, fullNameAr: true, fullNameEn: true } },
                    targetDepartment: { select: { id: true, nameAr: true, nameEn: true, code: true } },
                  },
                },
              },
              orderBy: { createdAt: "desc" },
              take: 50,
            },
        vitals: hideClinical ? false : { orderBy: { recordedAt: "desc" }, take: 20 },
        labResults: hideClinical
          ? false
          : { include: { items: true }, orderBy: { createdAt: "desc" }, take: 20 },
      },
    });
    if (!patient) throw new NotFoundException();
    const presented = { ...presentPatient(patient), accessLevel: level } as Record<string, unknown>;
    const redacted = this.access.redact(presented, level);
    if (!redacted) throw new ForbiddenException("Not authorized to access this patient record");
    return redacted;
  }

  async update(user: AuthUser, id: string, dto: UpdatePatientDto) {
    const existing = await this.requireInOrg(user, id);
    if (existing.status === PatientStatus.ARCHIVED) {
      throw new BadRequestException("Archived patient must be restored before editing");
    }
    if (dto.dateOfBirth) this.assertDob(dto.dateOfBirth);
    const nextNameAr = dto.fullNameAr ?? existing.fullNameAr;
    const nextNameEn = dto.fullNameEn ?? existing.fullNameEn;
    const nextDob = dto.dateOfBirth ?? existing.dateOfBirth.toISOString().slice(0, 10);
    const nextPhone = dto.phone ?? existing.phone;
    const nextEmail = dto.email === undefined ? existing.email ?? undefined : dto.email;
    const identityChanged =
      nextNameAr !== existing.fullNameAr ||
      nextNameEn !== existing.fullNameEn ||
      nextDob !== existing.dateOfBirth.toISOString().slice(0, 10) ||
      nextPhone !== existing.phone ||
      (nextEmail || "") !== (existing.email || "");
    if (identityChanged && !dto.forceCreate) {
      const matches = await this.duplicateMatches(
        user.organizationId!,
        {
          fullNameAr: nextNameAr,
          fullNameEn: nextNameEn,
          dateOfBirth: nextDob,
          phone: nextPhone,
          email: nextEmail,
        },
        id,
      );
      if (matches.length) {
        throw new ConflictException({
          code: "POSSIBLE_DUPLICATE",
          message: "Possible existing patient found.",
          matches: matches.map(presentPatient),
        });
      }
    }

    const { forceCreate: _, emergencyContacts, ...fields } = dto;
    const updated = await this.prisma.$transaction(async (tx) => {
      if (emergencyContacts) {
        await tx.emergencyContact.deleteMany({ where: { patientId: id } });
        if (emergencyContacts.length) {
          await tx.emergencyContact.createMany({
            data: emergencyContacts.map((c) => ({ patientId: id, ...c })),
          });
        }
      }
      return tx.patient.update({
        where: { id },
        data: {
          ...fields,
          dateOfBirth: dto.dateOfBirth ? new Date(dto.dateOfBirth) : undefined,
          email: dto.email === undefined ? undefined : dto.email || null,
          secondaryPhone: dto.secondaryPhone === undefined ? undefined : dto.secondaryPhone || null,
          updatedById: user.id,
        },
        include: { emergencyContacts: true },
      });
    });
    await this.audit.log({
      organizationId: user.organizationId!,
      userId: user.id,
      action: "patient.updated",
      entity: "Patient",
      entityId: id,
      previousJson: { mrn: existing.mrn, status: existing.status },
      newJson: { mrn: updated.mrn, status: updated.status },
    });
    await this.timeline.append({
      organizationId: user.organizationId!,
      patientId: id,
      eventType: "patient.updated",
      titleAr: "تم تحديث بيانات المريض",
      titleEn: "Patient updated",
      actorId: user.id,
    });
    return presentPatient(updated);
  }

  async archive(user: AuthUser, id: string) {
    const existing = await this.requireInOrg(user, id);
    const updated = await this.prisma.patient.update({
      where: { id },
      data: { status: PatientStatus.ARCHIVED, updatedById: user.id },
    });
    await this.audit.log({
      organizationId: user.organizationId!,
      userId: user.id,
      action: "patient.archived",
      entity: "Patient",
      entityId: id,
      previousJson: { status: existing.status },
      newJson: { status: PatientStatus.ARCHIVED },
    });
    await this.timeline.append({
      organizationId: user.organizationId!,
      patientId: id,
      eventType: "patient.archived",
      titleAr: "تم أرشفة المريض",
      titleEn: "Patient archived",
      actorId: user.id,
    });
    return presentPatient(updated);
  }

  async restore(user: AuthUser, id: string) {
    await this.requireInOrg(user, id);
    const updated = await this.prisma.patient.update({
      where: { id },
      data: { status: PatientStatus.ACTIVE, updatedById: user.id },
    });
    await this.audit.log({
      organizationId: user.organizationId!,
      userId: user.id,
      action: "patient.restored",
      entity: "Patient",
      entityId: id,
      newJson: { status: PatientStatus.ACTIVE },
    });
    return presentPatient(updated);
  }

  listAllergies(user: AuthUser, patientId: string) {
    return this.withPatient(user, patientId, () =>
      this.prisma.patientAllergy.findMany({ where: { patientId }, orderBy: { notedAt: "desc" } }),
    );
  }

  async addAllergy(user: AuthUser, patientId: string, dto: AllergyDto) {
    await this.requireInOrg(user, patientId);
    await this.access.assert(user, patientId, "full");
    const row = await this.prisma.patientAllergy.create({
      data: { patientId, ...dto, recordedById: user.id },
    });
    await this.audit.log({
      organizationId: user.organizationId!,
      userId: user.id,
      action: "allergy.added",
      entity: "PatientAllergy",
      entityId: row.id,
      newJson: { allergyId: row.id, patientId, severity: dto.severity, status: row.status },
    });
    await this.timeline.append({
      organizationId: user.organizationId!,
      patientId,
      eventType: "allergy.added",
      titleAr: `حساسية: ${dto.substance}`,
      titleEn: `Allergy: ${dto.substance}`,
      actorId: user.id,
    });
    return row;
  }

  async updateAllergy(user: AuthUser, patientId: string, allergyId: string, dto: AllergyDto) {
    await this.requireInOrg(user, patientId);
    await this.access.assert(user, patientId, "full");
    const existing = await this.prisma.patientAllergy.findFirst({ where: { id: allergyId, patientId } });
    if (!existing) throw new NotFoundException();
    return this.prisma.patientAllergy.update({ where: { id: allergyId }, data: dto });
  }

  async deactivateAllergy(user: AuthUser, patientId: string, allergyId: string) {
    await this.requireInOrg(user, patientId);
    await this.access.assert(user, patientId, "full");
    const existing = await this.prisma.patientAllergy.findFirst({ where: { id: allergyId, patientId } });
    if (!existing) throw new NotFoundException();
    const row = await this.prisma.patientAllergy.update({
      where: { id: allergyId },
      data: { status: "INACTIVE" },
    });
    await this.audit.log({
      organizationId: user.organizationId!,
      userId: user.id,
      action: "allergy.deactivated",
      entity: "PatientAllergy",
      entityId: allergyId,
    });
    return row;
  }

  listConditions(user: AuthUser, patientId: string) {
    return this.withPatient(user, patientId, () =>
      this.prisma.chronicCondition.findMany({ where: { patientId } }),
    );
  }

  async addCondition(user: AuthUser, patientId: string, dto: ConditionDto) {
    await this.requireInOrg(user, patientId);
    const clinical = this.canWriteClinical(user);
    await this.access.assert(user, patientId, clinical && dto.source === "CLINICAL" ? "full" : "limited");
    const source = clinical ? dto.source ?? "CLINICAL" : "PATIENT_REPORTED";
    const row = await this.prisma.chronicCondition.create({
      data: {
        patientId,
        nameAr: dto.nameAr,
        nameEn: dto.nameEn?.trim() || dto.nameAr,
        icd10: source === "CLINICAL" ? dto.icd10 : undefined,
        notes: dto.notes,
        status: dto.status,
        source,
        diagnosedAt: dto.diagnosedAt ? new Date(dto.diagnosedAt) : undefined,
        recordedById: user.id,
      },
    });
    await this.audit.log({
      organizationId: user.organizationId!,
      userId: user.id,
      action: source === "PATIENT_REPORTED" ? "condition.patient_reported" : "condition.added",
      entity: "ChronicCondition",
      entityId: row.id,
      newJson: { conditionId: row.id, patientId, source, status: row.status },
    });
    await this.timeline.append({
      organizationId: user.organizationId!,
      patientId,
      eventType: source === "PATIENT_REPORTED" ? "condition.patient_reported" : "condition.added",
      titleAr: source === "PATIENT_REPORTED" ? `حالة مبلغ عنها من المريض: ${dto.nameAr}` : `حالة مزمنة: ${dto.nameAr}`,
      titleEn: source === "PATIENT_REPORTED" ? `Patient-reported condition: ${row.nameEn}` : `Condition: ${row.nameEn}`,
      actorId: user.id,
    });
    return row;
  }

  async updateCondition(user: AuthUser, patientId: string, conditionId: string, dto: ConditionDto) {
    await this.requireInOrg(user, patientId);
    await this.access.assert(user, patientId, "full");
    const existing = await this.prisma.chronicCondition.findFirst({ where: { id: conditionId, patientId } });
    if (!existing) throw new NotFoundException();
    return this.prisma.chronicCondition.update({
      where: { id: conditionId },
      data: {
        nameAr: dto.nameAr,
        nameEn: dto.nameEn,
        icd10: dto.icd10,
        notes: dto.notes,
        status: dto.status,
        diagnosedAt: dto.diagnosedAt ? new Date(dto.diagnosedAt) : undefined,
      },
    });
  }

  async deactivateCondition(user: AuthUser, patientId: string, conditionId: string) {
    await this.requireInOrg(user, patientId);
    await this.access.assert(user, patientId, "full");
    const existing = await this.prisma.chronicCondition.findFirst({ where: { id: conditionId, patientId } });
    if (!existing) throw new NotFoundException();
    return this.prisma.chronicCondition.update({
      where: { id: conditionId },
      data: { status: "INACTIVE" },
    });
  }

  listHistory(user: AuthUser, patientId: string) {
    return this.withPatient(user, patientId, () =>
      this.prisma.medicalHistoryEntry.findMany({
        where: { patientId },
        orderBy: { recordedAt: "desc" },
      }),
    );
  }

  async addHistory(user: AuthUser, patientId: string, dto: HistoryDto) {
    await this.requireInOrg(user, patientId);
    await this.access.assert(user, patientId, "full");
    const row = await this.prisma.medicalHistoryEntry.create({
      data: {
        patientId,
        category: dto.category,
        titleAr: dto.titleAr,
        titleEn: dto.titleEn,
        notes: dto.notes,
        occurredOn: dto.occurredOn ? new Date(dto.occurredOn) : undefined,
        recordedById: user.id,
      },
    });
    await this.audit.log({
      organizationId: user.organizationId!,
      userId: user.id,
      action: "history.added",
      entity: "MedicalHistoryEntry",
      entityId: row.id,
      newJson: { category: dto.category },
    });
    await this.timeline.append({
      organizationId: user.organizationId!,
      patientId,
      eventType: "history.added",
      titleAr: dto.titleAr,
      titleEn: dto.titleEn,
      actorId: user.id,
    });
    return row;
  }

  async addMedication(user: AuthUser, patientId: string, dto: { name: string; dosage?: string; frequency?: string }) {
    await this.requireInOrg(user, patientId);
    await this.access.assert(user, patientId, "full");
    const row = await this.prisma.patientMedication.create({ data: { patientId, ...dto } });
    await this.audit.log({
      organizationId: user.organizationId!,
      userId: user.id,
      action: "medication.added",
      entity: "PatientMedication",
      entityId: row.id,
      newJson: { medicationId: row.id, patientId, hasDosage: Boolean(dto.dosage), hasFrequency: Boolean(dto.frequency) },
    });
    return row;
  }

  /**
   * Timeline — backward compatible:
   * - No page/pageSize → raw array (legacy contract for encounter + older clients)
   * - With page and/or pageSize → { items, total, page, pageSize }
   */
  async getTimeline(user: AuthUser, patientId: string, query: PatientChartPageQueryDto = {}) {
    await this.requireInOrg(user, patientId);
    await this.access.assert(user, patientId, "limited");
    const where: Prisma.PatientTimelineEventWhereInput = {
      patientId,
      ...(query.encounterId ? { encounterId: query.encounterId } : {}),
    };
    const include = { actor: { omit: { passwordHash: true as const } } };
    const paginate = query.page != null || query.pageSize != null;
    if (!paginate) {
      return this.prisma.patientTimelineEvent.findMany({
        where,
        include,
        orderBy: { occurredAt: "asc" },
      });
    }
    const page = query.page ?? 1;
    const pageSize = query.pageSize ?? 50;
    const [items, total] = await this.prisma.$transaction([
      this.prisma.patientTimelineEvent.findMany({
        where,
        include,
        orderBy: { occurredAt: "desc" },
        skip: (page - 1) * pageSize,
        take: pageSize,
      }),
      this.prisma.patientTimelineEvent.count({ where }),
    ]);
    return { items, total, page, pageSize };
  }

  async listChartEncounters(user: AuthUser, patientId: string, query: PatientChartPageQueryDto) {
    await this.requireInOrg(user, patientId);
    const level = await this.access.assert(user, patientId, "limited");
    const hideClinical =
      user.roles.includes("RECEPTIONIST") ||
      user.roles.includes("ACCOUNTANT") ||
      level === "limited" ||
      level === "billing";
    const page = query.page ?? 1;
    const pageSize = query.pageSize ?? 20;
    const where: Prisma.EncounterWhereInput = {
      patientId,
      organizationId: user.organizationId!,
    };
    const total = await this.prisma.encounter.count({ where });
    const items = hideClinical
      ? await this.prisma.encounter.findMany({
          where,
          select: {
            id: true,
            startedAt: true,
            status: true,
            departmentId: true,
            doctorId: true,
          },
          orderBy: { startedAt: "desc" },
          skip: (page - 1) * pageSize,
          take: pageSize,
        })
      : await this.prisma.encounter.findMany({
          where,
          include: {
            doctor: { omit: { passwordHash: true } },
            department: true,
            diagnoses: true,
          },
          orderBy: { startedAt: "desc" },
          skip: (page - 1) * pageSize,
          take: pageSize,
        });
    return { items, total, page, pageSize };
  }

  async listChartOrders(user: AuthUser, patientId: string, query: PatientChartPageQueryDto) {
    await this.requireInOrg(user, patientId);
    const level = await this.access.assert(user, patientId, "limited");
    const hideClinical =
      user.roles.includes("RECEPTIONIST") ||
      user.roles.includes("ACCOUNTANT") ||
      level === "limited" ||
      level === "billing";
    if (hideClinical) return { items: [], total: 0, page: query.page ?? 1, pageSize: query.pageSize ?? 20 };
    const page = query.page ?? 1;
    const pageSize = query.pageSize ?? 20;
    const where: Prisma.ClinicalOrderWhereInput = {
      patientId,
      organizationId: user.organizationId!,
    };
    const [rows, total] = await this.prisma.$transaction([
      this.prisma.clinicalOrder.findMany({
        where,
        include: {
          items: true,
          orderingDoctor: { omit: { passwordHash: true } },
          department: true,
          referralOrder: {
            include: {
              targetDoctor: { select: { id: true, fullNameAr: true, fullNameEn: true } },
              targetDepartment: { select: { id: true, nameAr: true, nameEn: true, code: true } },
            },
          },
        },
        orderBy: { createdAt: "desc" },
        skip: (page - 1) * pageSize,
        take: pageSize,
      }),
      this.prisma.clinicalOrder.count({ where }),
    ]);
    return { items: rows, total, page, pageSize };
  }

  async listChartAppointments(user: AuthUser, patientId: string, query: PatientChartPageQueryDto) {
    await this.requireInOrg(user, patientId);
    await this.access.assert(user, patientId, "limited");
    const page = query.page ?? 1;
    const pageSize = query.pageSize ?? 20;
    const where: Prisma.AppointmentWhereInput = {
      patientId,
      organizationId: user.organizationId!,
    };
    const [rows, total] = await this.prisma.$transaction([
      this.prisma.appointment.findMany({
        where,
        include: { doctor: { omit: { passwordHash: true } }, department: true },
        orderBy: { startsAt: "desc" },
        skip: (page - 1) * pageSize,
        take: pageSize,
      }),
      this.prisma.appointment.count({ where }),
    ]);
    return { items: rows, total, page, pageSize };
  }

  async listChartVitals(user: AuthUser, patientId: string, query: PatientChartPageQueryDto) {
    await this.requireInOrg(user, patientId);
    const level = await this.access.assert(user, patientId, "limited");
    const hideClinical =
      user.roles.includes("RECEPTIONIST") ||
      user.roles.includes("ACCOUNTANT") ||
      level === "limited" ||
      level === "billing";
    if (hideClinical) return { items: [], total: 0, page: query.page ?? 1, pageSize: query.pageSize ?? 20 };
    const page = query.page ?? 1;
    const pageSize = query.pageSize ?? 20;
    const where: Prisma.VitalSignWhereInput = { patientId };
    const [rows, total] = await this.prisma.$transaction([
      this.prisma.vitalSign.findMany({
        where,
        orderBy: { recordedAt: "desc" },
        skip: (page - 1) * pageSize,
        take: pageSize,
      }),
      this.prisma.vitalSign.count({ where }),
    ]);
    return { items: rows, total, page, pageSize };
  }

  async listChartLabResults(user: AuthUser, patientId: string, query: PatientChartPageQueryDto) {
    await this.requireInOrg(user, patientId);
    const level = await this.access.assert(user, patientId, "limited");
    const hideClinical =
      user.roles.includes("RECEPTIONIST") ||
      user.roles.includes("ACCOUNTANT") ||
      level === "limited" ||
      level === "billing";
    if (hideClinical) return { items: [], total: 0, page: query.page ?? 1, pageSize: query.pageSize ?? 20 };
    const page = query.page ?? 1;
    const pageSize = query.pageSize ?? 20;
    const where: Prisma.LabResultWhereInput = {
      patientId,
      organizationId: user.organizationId!,
    };
    const [rows, total] = await this.prisma.$transaction([
      this.prisma.labResult.findMany({
        where,
        include: { items: true },
        orderBy: { createdAt: "desc" },
        skip: (page - 1) * pageSize,
        take: pageSize,
      }),
      this.prisma.labResult.count({ where }),
    ]);
    return { items: rows, total, page, pageSize };
  }

  async addPreviousDoctor(user: AuthUser, patientId: string, dto: PreviousDoctorDto) {
    await this.requireInOrg(user, patientId);
    await this.access.assert(user, patientId, "limited");
    const data = await this.resolvePreviousDoctor(this.orgId(user), dto);
    const row = await this.prisma.patientPreviousDoctor.create({
      data: { patientId, ...data },
      include: { internalDoctor: { omit: { passwordHash: true } } },
    });
    await this.audit.log({
      organizationId: user.organizationId!,
      userId: user.id,
      action: "previous_doctor.added",
      entity: "PatientPreviousDoctor",
      entityId: row.id,
      newJson: {
        previousDoctorId: row.id,
        patientId,
        kind: row.kind,
        internalDoctorId: row.internalDoctorId ?? undefined,
      },
    });
    await this.timeline.append({
      organizationId: user.organizationId!,
      patientId,
      eventType: "previous_doctor.added",
      titleAr: `طبيب سابق: ${row.name}`,
      titleEn: `Previous doctor: ${row.name}`,
      actorId: user.id,
    });
    return row;
  }

  async uploadDocument(
    user: AuthUser,
    patientId: string,
    file: UploadedPatientFile | undefined,
    title?: string,
    category?: DocumentCategory,
  ) {
    await this.requireInOrg(user, patientId);
    await this.access.assert(user, patientId, "limited");
    if (!file?.buffer?.length) throw new BadRequestException("File required");
    if (file.size > 10 * 1024 * 1024) throw new BadRequestException("File too large");
    if (!ALLOWED_DOC_TYPES.has(file.mimetype)) throw new BadRequestException("Unsupported file type");
    const docCategories = new Set(Object.values(DocumentCategory));
    const resolvedCategory =
      category && docCategories.has(category) ? category : DocumentCategory.OTHER;
    const ext = file.originalname.includes(".") ? file.originalname.slice(file.originalname.lastIndexOf(".")) : "";
    const fileKey = `${user.organizationId}/${patientId}/${randomUUID()}${ext}`;
    const fullPath = join(this.storageRoot(), fileKey);
    mkdirSync(dirname(fullPath), { recursive: true });
    writeFileSync(fullPath, file.buffer);
    const row = await this.prisma.patientDocument.create({
      data: {
        patientId,
        title: (title || file.originalname).slice(0, 200),
        category: resolvedCategory,
        fileKey,
        mimeType: file.mimetype,
        uploadedById: user.id,
      },
    });
    await this.audit.log({
      organizationId: user.organizationId!,
      userId: user.id,
      action: "document.uploaded",
      entity: "PatientDocument",
      entityId: row.id,
      newJson: { title: row.title, mimeType: row.mimeType, category: row.category },
    });
    return row;
  }

  async downloadDocument(user: AuthUser, patientId: string, documentId: string) {
    await this.requireInOrg(user, patientId);
    await this.access.assert(user, patientId, "limited");
    const doc = await this.prisma.patientDocument.findFirst({
      where: { id: documentId, patientId },
    });
    if (!doc) throw new NotFoundException();
    const fullPath = join(this.storageRoot(), doc.fileKey);
    if (!existsSync(fullPath)) throw new NotFoundException("File missing");
    return new StreamableFile(createReadStream(fullPath), {
      type: doc.mimeType,
      disposition: `attachment; filename="${encodeURIComponent(doc.title)}"`,
    });
  }

  private async duplicateMatches(
    orgId: string,
    dto: { fullNameAr: string; fullNameEn?: string; dateOfBirth: string; phone: string; email?: string | null },
    excludeId?: string,
  ) {
    const dob = new Date(dto.dateOfBirth);
    const candidates = await this.prisma.patient.findMany({
      where: {
        organizationId: orgId,
        ...(excludeId ? { id: { not: excludeId } } : {}),
        OR: [
          { phone: dto.phone },
          ...(dto.email ? [{ email: dto.email }] : []),
          { dateOfBirth: dob },
        ],
      },
      take: 25,
    });
    return candidates.filter((row) =>
      isDuplicateMatch(
        {
          fullNameAr: dto.fullNameAr,
          fullNameEn: dto.fullNameEn || dto.fullNameAr,
          dateOfBirth: dto.dateOfBirth,
          phone: dto.phone,
          email: dto.email,
          excludeId,
        },
        row,
      ),
    );
  }

  private assertDob(value: string | Date) {
    const dob = new Date(value);
    if (Number.isNaN(dob.getTime())) throw new BadRequestException("Invalid date of birth");
    const min = new Date("1900-01-01");
    const today = new Date();
    if (dob < min || dob > today) throw new BadRequestException("Date of birth is out of range");
  }

  private orgId(user: AuthUser) {
    if (!user.organizationId) throw new BadRequestException("Organization required");
    return user.organizationId;
  }

  private async requireInOrg(user: AuthUser, id: string) {
    const patient = await this.prisma.patient.findFirst({
      where: { id, organizationId: this.orgId(user) },
    });
    if (!patient) throw new NotFoundException();
    return patient;
  }

  private async withPatient<T>(user: AuthUser, patientId: string, fn: () => Promise<T>) {
    await this.requireInOrg(user, patientId);
    await this.access.assert(user, patientId, "limited");
    return fn();
  }

  private canWriteClinical(user: AuthUser) {
    return hasPermission(user, PERMISSIONS.CLINICAL_NOTE_WRITE);
  }

  private async resolvePreviousDoctor(orgId: string, dto: PreviousDoctorDto) {
    if (dto.kind === PreviousDoctorKind.INTERNAL) {
      if (!dto.internalDoctorId) throw new BadRequestException("Internal doctor is required");
      const doctor = await this.prisma.user.findFirst({
        where: {
          id: dto.internalDoctorId,
          organizationId: orgId,
          isActive: true,
          userRoles: { some: { role: { key: "DOCTOR" } } },
        },
        include: { homeClinic: true },
      });
      if (!doctor) throw new BadRequestException("Doctor not found in this medical center");
      return {
        kind: PreviousDoctorKind.INTERNAL,
        internalDoctorId: doctor.id,
        name: doctor.fullNameAr,
        specialty: dto.specialty || doctor.homeClinic?.nameAr || doctor.homeClinic?.nameEn || null,
        clinicName: dto.clinicName || doctor.homeClinic?.nameAr || null,
        lastVisitOn: dto.lastVisitOn ? new Date(dto.lastVisitOn) : null,
        notes: dto.notes || null,
      };
    }
    if (!dto.name?.trim()) throw new BadRequestException("External doctor name is required");
    return {
      kind: PreviousDoctorKind.EXTERNAL,
      internalDoctorId: null,
      name: dto.name.trim(),
      specialty: dto.specialty || null,
      clinicName: dto.clinicName || null,
      lastVisitOn: dto.lastVisitOn ? new Date(dto.lastVisitOn) : null,
      notes: dto.notes || null,
    };
  }

  private storageRoot() {
    const dir = process.env.FILE_STORAGE_DIR || join(process.cwd(), "storage");
    mkdirSync(dir, { recursive: true });
    return dir;
  }
}
