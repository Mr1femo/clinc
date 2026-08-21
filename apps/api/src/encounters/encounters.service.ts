import {
  BadRequestException,
  ForbiddenException,
  Injectable,
  NotFoundException,
  ConflictException,
} from "@nestjs/common";
import { AppointmentStatus, EncounterStatus, PatientStatus, Prisma } from "@prisma/client";
import { ENCOUNTER_TRANSITIONS, canTransition } from "@mcos/shared";
import { PrismaService } from "../common/prisma/prisma.service";
import { AuthUser } from "../common/auth/auth-user";
import {
  CreateEncounterDto,
  DiagnosisDto,
  ListEncountersQueryDto,
  NoteDto,
  PlanDto,
  RecordVitalsDto,
  SymptomDto,
  UpdateDiagnosisDto,
  UpdateEncounterDto,
  UpdateNoteDto,
  UpdatePlanDto,
  UpdateSymptomDto,
} from "./encounters.dto";
import { PatientAccessPolicy } from "../access/patient-access.policy";
import { AuditService } from "../common/outbox/audit.service";
import { TimelineService } from "../timeline/timeline.service";
import { SchedulingService } from "../scheduling/scheduling.service";
import { presentPatient } from "../patients/patient.presenter";
import { assertVitals, presentVital, recordedFields } from "./vitals.util";

const CLINICAL_FIELDS = ["notes", "diagnoses", "symptoms", "treatmentPlans", "orders", "vitals"] as const;
const PATIENT_CLINICAL_FIELDS = ["allergies", "chronicConditions", "currentMeds", "medicalHistory"] as const;

@Injectable()
export class EncountersService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly access: PatientAccessPolicy,
    private readonly audit: AuditService,
    private readonly timeline: TimelineService,
    private readonly scheduling: SchedulingService,
  ) {}

  async list(user: AuthUser, query: ListEncountersQueryDto) {
    const orgId = this.orgId(user);
    const page = query.page ?? 1;
    const pageSize = query.pageSize ?? 20;
    const clinical = this.hasClinicalChartAccess(user);
    const where: Prisma.EncounterWhereInput = {
      organizationId: orgId,
      ...(query.patientId ? { patientId: query.patientId } : {}),
      ...(query.doctorId ? { doctorId: query.doctorId } : {}),
      ...(query.status ? { status: query.status } : {}),
      ...(query.walkIn === true ? { appointmentId: null } : {}),
      ...(query.walkIn === false ? { appointmentId: { not: null } } : {}),
    };
    if (user.roles.includes("DOCTOR") && !user.roles.includes("CENTER_ADMIN") && !user.roles.includes("SUPER_ADMIN")) {
      where.OR = [{ doctorId: user.id }, { appointment: { doctorId: user.id } }];
    }
    const [rows, total] = await this.prisma.$transaction([
      this.prisma.encounter.findMany({
        where,
        include: this.includeFor(clinical),
        orderBy: { startedAt: "desc" },
        skip: (page - 1) * pageSize,
        take: pageSize,
      }),
      this.prisma.encounter.count({ where }),
    ]);
    return { items: rows.map((row) => this.present(user, row)), total, page, pageSize };
  }

  async create(user: AuthUser, dto: CreateEncounterDto) {
    const orgId = this.orgId(user);
    if (dto.appointmentId && dto.walkIn) {
      throw new BadRequestException("Walk-in encounters cannot include appointmentId");
    }
    if (!dto.appointmentId && !dto.walkIn) {
      throw new BadRequestException("Walk-in must be explicit, or provide appointmentId");
    }
    await this.scheduling.assertPatientActive(orgId, dto.patientId);
    await this.access.assert(user, dto.patientId, "full");

    const coveringDoctor = await this.prisma.user.findFirst({
      where: { id: user.id, organizationId: orgId, isActive: true },
    });
    if (!coveringDoctor) throw new BadRequestException("Doctor not found in this organization");

    if (dto.appointmentId) {
      return this.createFromAppointment(user, dto);
    }
    return this.createWalkIn(user, dto);
  }

  async get(user: AuthUser, id: string) {
    const clinical = this.hasClinicalChartAccess(user);
    const encounter = await this.prisma.encounter.findFirst({
      where: { id, organizationId: this.orgId(user) },
      include: this.includeFor(clinical),
    });
    if (!encounter) throw new NotFoundException();
    await this.access.assert(user, encounter.patientId, "limited");
    return this.present(user, encounter);
  }

  async update(user: AuthUser, id: string, dto: UpdateEncounterDto) {
    await this.requireWritable(user, id);
    const updated = await this.prisma.encounter.update({
      where: { id },
      data: { chiefComplaint: dto.chiefComplaint },
      include: this.includeFor(this.hasClinicalChartAccess(user)),
    });
    await this.audit.log({
      organizationId: user.organizationId!,
      userId: user.id,
      action: "encounter.updated",
      entity: "Encounter",
      entityId: id,
      newJson: { encounterId: id, fields: ["chiefComplaint"] },
    });
    return this.present(user, updated);
  }

  async addNote(user: AuthUser, id: string, dto: NoteDto) {
    const encounter = await this.requireWritable(user, id);
    const note = await this.prisma.clinicalNote.create({
      data: { encounterId: id, authorId: user.id, body: dto.body, section: dto.section ?? "OTHER" },
    });
    await this.timeline.append({
      organizationId: user.organizationId!,
      patientId: encounter.patientId,
      encounterId: id,
      eventType: "clinical_note.created",
      titleAr: "إضافة ملاحظة سريرية",
      titleEn: "Clinical note created",
      actorId: user.id,
    });
    await this.audit.log({
      organizationId: user.organizationId!,
      userId: user.id,
      action: "clinical-note.created",
      entity: "ClinicalNote",
      entityId: note.id,
      newJson: { encounterId: id, noteId: note.id },
    });
    return note;
  }

  async updateNote(user: AuthUser, id: string, noteId: string, dto: UpdateNoteDto) {
    const encounter = await this.requireWritable(user, id);
    if (dto.body == null && dto.section == null) {
      throw new BadRequestException("No note fields to update");
    }
    const existing = await this.prisma.clinicalNote.findFirst({ where: { id: noteId, encounterId: id } });
    if (!existing) throw new NotFoundException("Note not found");
    const note = await this.prisma.clinicalNote.update({
      where: { id: noteId },
      data: {
        ...(dto.body != null ? { body: dto.body } : {}),
        ...(dto.section != null ? { section: dto.section } : {}),
      },
    });
    await this.timeline.append({
      organizationId: user.organizationId!,
      patientId: encounter.patientId,
      encounterId: id,
      eventType: "clinical_note.updated",
      titleAr: "تحديث ملاحظة سريرية",
      titleEn: "Clinical note updated",
      actorId: user.id,
    });
    await this.audit.log({
      organizationId: user.organizationId!,
      userId: user.id,
      action: "clinical-note.updated",
      entity: "ClinicalNote",
      entityId: note.id,
      newJson: { encounterId: id, noteId: note.id },
    });
    return note;
  }

  async addDiagnosis(user: AuthUser, id: string, dto: DiagnosisDto) {
    const encounter = await this.requireWritable(user, id);
    const diagnosis = await this.prisma.$transaction(async (tx) => {
      if (dto.isPrimary) {
        await tx.diagnosis.updateMany({ where: { encounterId: id, isPrimary: true }, data: { isPrimary: false } });
      }
      return tx.diagnosis.create({
        data: { encounterId: id, doctorId: user.id, ...dto },
      });
    });
    await this.timeline.append({
      organizationId: user.organizationId!,
      patientId: encounter.patientId,
      encounterId: id,
      eventType: "diagnosis.added",
      titleAr: `إضافة تشخيص: ${dto.nameAr}`,
      titleEn: `Diagnosis added: ${dto.nameEn}`,
      actorId: user.id,
    });
    await this.audit.log({
      organizationId: user.organizationId!,
      userId: user.id,
      action: "diagnosis.added",
      entity: "Diagnosis",
      entityId: diagnosis.id,
      newJson: {
        encounterId: id,
        diagnosisId: diagnosis.id,
        icd10: diagnosis.icd10,
        isPrimary: diagnosis.isPrimary,
      },
    });
    return diagnosis;
  }

  async updateDiagnosis(user: AuthUser, id: string, diagnosisId: string, dto: UpdateDiagnosisDto) {
    await this.requireWritable(user, id);
    if (dto.nameAr == null && dto.nameEn == null && dto.icd10 == null && dto.isPrimary == null) {
      throw new BadRequestException("No diagnosis fields to update");
    }
    const existing = await this.prisma.diagnosis.findFirst({ where: { id: diagnosisId, encounterId: id } });
    if (!existing) throw new NotFoundException("Diagnosis not found");
    const diagnosis = await this.prisma.$transaction(async (tx) => {
      if (dto.isPrimary) {
        await tx.diagnosis.updateMany({
          where: { encounterId: id, isPrimary: true, id: { not: diagnosisId } },
          data: { isPrimary: false },
        });
      }
      return tx.diagnosis.update({
        where: { id: diagnosisId },
        data: {
          ...(dto.nameAr != null ? { nameAr: dto.nameAr } : {}),
          ...(dto.nameEn != null ? { nameEn: dto.nameEn } : {}),
          ...(dto.icd10 != null ? { icd10: dto.icd10 } : {}),
          ...(dto.isPrimary != null ? { isPrimary: dto.isPrimary } : {}),
        },
      });
    });
    await this.audit.log({
      organizationId: user.organizationId!,
      userId: user.id,
      action: "diagnosis.updated",
      entity: "Diagnosis",
      entityId: diagnosis.id,
      newJson: {
        encounterId: id,
        diagnosisId: diagnosis.id,
        icd10: diagnosis.icd10,
        isPrimary: diagnosis.isPrimary,
      },
    });
    return diagnosis;
  }

  async addSymptom(user: AuthUser, id: string, dto: SymptomDto) {
    const encounter = await this.requireWritable(user, id);
    const symptom = await this.prisma.symptom.create({ data: { encounterId: id, ...dto } });
    await this.timeline.append({
      organizationId: user.organizationId!,
      patientId: encounter.patientId,
      encounterId: id,
      eventType: "symptom.added",
      titleAr: `إضافة عرض: ${dto.nameAr}`,
      titleEn: `Symptom added: ${dto.nameEn}`,
      actorId: user.id,
    });
    await this.audit.log({
      organizationId: user.organizationId!,
      userId: user.id,
      action: "symptom.added",
      entity: "Symptom",
      entityId: symptom.id,
      newJson: { encounterId: id, symptomId: symptom.id },
    });
    return symptom;
  }

  async updateSymptom(user: AuthUser, id: string, symptomId: string, dto: UpdateSymptomDto) {
    await this.requireWritable(user, id);
    if (dto.nameAr == null && dto.nameEn == null && dto.notes == null) {
      throw new BadRequestException("No symptom fields to update");
    }
    const existing = await this.prisma.symptom.findFirst({ where: { id: symptomId, encounterId: id } });
    if (!existing) throw new NotFoundException("Symptom not found");
    const symptom = await this.prisma.symptom.update({
      where: { id: symptomId },
      data: {
        ...(dto.nameAr != null ? { nameAr: dto.nameAr } : {}),
        ...(dto.nameEn != null ? { nameEn: dto.nameEn } : {}),
        ...(dto.notes != null ? { notes: dto.notes } : {}),
      },
    });
    await this.audit.log({
      organizationId: user.organizationId!,
      userId: user.id,
      action: "symptom.updated",
      entity: "Symptom",
      entityId: symptom.id,
      newJson: { encounterId: id, symptomId: symptom.id },
    });
    return symptom;
  }

  async addPlan(user: AuthUser, id: string, dto: PlanDto) {
    const encounter = await this.requireWritable(user, id);
    const plan = await this.prisma.treatmentPlan.create({
      data: {
        encounterId: id,
        body: dto.body,
        followUpOn: dto.followUpOn ? new Date(dto.followUpOn) : undefined,
        updatedById: user.id,
      },
    });
    await this.timeline.append({
      organizationId: user.organizationId!,
      patientId: encounter.patientId,
      encounterId: id,
      eventType: "treatment_plan.created",
      titleAr: "إنشاء خطة علاج",
      titleEn: "Treatment plan created",
      actorId: user.id,
    });
    await this.audit.log({
      organizationId: user.organizationId!,
      userId: user.id,
      action: "treatment-plan.created",
      entity: "TreatmentPlan",
      entityId: plan.id,
      newJson: { encounterId: id, planId: plan.id, followUpOn: plan.followUpOn },
    });
    return plan;
  }

  async updatePlan(user: AuthUser, id: string, planId: string, dto: UpdatePlanDto) {
    const encounter = await this.requireWritable(user, id);
    if (dto.body == null && dto.followUpOn === undefined) {
      throw new BadRequestException("No treatment plan fields to update");
    }
    const existing = await this.prisma.treatmentPlan.findFirst({ where: { id: planId, encounterId: id } });
    if (!existing) throw new NotFoundException("Treatment plan not found");
    const plan = await this.prisma.treatmentPlan.update({
      where: { id: planId },
      data: {
        ...(dto.body != null ? { body: dto.body } : {}),
        ...(dto.followUpOn !== undefined
          ? { followUpOn: dto.followUpOn ? new Date(dto.followUpOn) : null }
          : {}),
        updatedById: user.id,
      },
    });
    await this.timeline.append({
      organizationId: user.organizationId!,
      patientId: encounter.patientId,
      encounterId: id,
      eventType: "treatment_plan.updated",
      titleAr: "تحديث خطة العلاج",
      titleEn: "Treatment plan updated",
      actorId: user.id,
    });
    await this.audit.log({
      organizationId: user.organizationId!,
      userId: user.id,
      action: "treatment-plan.updated",
      entity: "TreatmentPlan",
      entityId: plan.id,
      newJson: { encounterId: id, planId: plan.id, followUpOn: plan.followUpOn },
    });
    return plan;
  }

  async recordVitals(user: AuthUser, id: string, dto: RecordVitalsDto) {
    const encounter = await this.requireWritable(user, id);
    assertVitals(dto);
    const fields = recordedFields(dto);
    const row = await this.prisma.vitalSign.create({
      data: {
        patientId: encounter.patientId,
        encounterId: id,
        recordedById: user.id,
        systolic: dto.systolic,
        diastolic: dto.diastolic,
        heartRate: dto.heartRate,
        respiratoryRate: dto.respiratoryRate,
        temperature: dto.temperature,
        spo2: dto.spo2,
        glucose: dto.glucose,
        weightKg: dto.weightKg,
        heightCm: dto.heightCm,
        notes: dto.notes,
      },
    });
    await this.timeline.append({
      organizationId: user.organizationId!,
      patientId: encounter.patientId,
      encounterId: id,
      eventType: "vitals.recorded",
      titleAr: "تسجيل العلامات الحيوية",
      titleEn: "Vital signs recorded",
      actorId: user.id,
    });
    await this.audit.log({
      organizationId: user.organizationId!,
      userId: user.id,
      action: "vitals.recorded",
      entity: "VitalSign",
      entityId: row.id,
      newJson: { encounterId: id, vitalSignId: row.id, fieldsRecorded: fields },
    });
    return presentVital(row);
  }

  async close(user: AuthUser, id: string) {
    const encounter = await this.requireWritable(user, id);
    this.assertEncounterTransition(encounter.status, EncounterStatus.CLOSED);
    const updated = await this.prisma.$transaction(async (tx) => {
      const row = await tx.encounter.update({
        where: { id },
        data: { status: EncounterStatus.CLOSED, closedAt: new Date() },
        include: this.includeFor(this.hasClinicalChartAccess(user)),
      });
      if (encounter.appointmentId) {
        const appt = await tx.appointment.findFirst({
          where: { id: encounter.appointmentId, organizationId: user.organizationId! },
        });
        if (!appt) throw new NotFoundException();
        this.scheduling.assertTransition(appt.status, AppointmentStatus.COMPLETED);
        await tx.appointment.update({
          where: { id: appt.id },
          data: { status: AppointmentStatus.COMPLETED },
        });
      }
      await this.timeline.append(
        {
          organizationId: user.organizationId!,
          patientId: encounter.patientId,
          encounterId: id,
          eventType: "encounter.closed",
          titleAr: "تم إنهاء الكشف",
          titleEn: "Encounter closed",
          actorId: user.id,
        },
        tx,
      );
      await this.audit.log(
        {
          organizationId: user.organizationId!,
          userId: user.id,
          action: "encounter.closed",
          entity: "Encounter",
          entityId: id,
          previousJson: { status: encounter.status },
          newJson: { status: EncounterStatus.CLOSED },
        },
        tx,
      );
      return row;
    });
    return this.present(user, updated);
  }

  async cancel(user: AuthUser, id: string) {
    const encounter = await this.requireWritable(user, id);
    this.assertEncounterTransition(encounter.status, EncounterStatus.CANCELLED);
    const updated = await this.prisma.$transaction(async (tx) => {
      const linkedAppointmentId = encounter.appointmentId;
      const row = await tx.encounter.update({
        where: { id },
        data: { status: EncounterStatus.CANCELLED, appointmentId: null },
        include: this.includeFor(this.hasClinicalChartAccess(user)),
      });
      if (linkedAppointmentId) {
        const appt = await tx.appointment.findFirst({
          where: { id: linkedAppointmentId, organizationId: user.organizationId! },
        });
        if (appt) {
          this.scheduling.assertTransition(appt.status, AppointmentStatus.ARRIVED);
          await tx.appointment.update({
            where: { id: appt.id },
            data: { status: AppointmentStatus.ARRIVED },
          });
        }
      }
      await this.timeline.append(
        {
          organizationId: user.organizationId!,
          patientId: encounter.patientId,
          encounterId: id,
          eventType: "encounter.cancelled",
          titleAr: "إلغاء الكشف",
          titleEn: "Encounter cancelled",
          actorId: user.id,
        },
        tx,
      );
      await this.audit.log(
        {
          organizationId: user.organizationId!,
          userId: user.id,
          action: "encounter.cancelled",
          entity: "Encounter",
          entityId: id,
          previousJson: { status: encounter.status, appointmentId: linkedAppointmentId },
          newJson: { status: EncounterStatus.CANCELLED },
        },
        tx,
      );
      return row;
    });
    return this.present(user, updated);
  }

  private async createFromAppointment(user: AuthUser, dto: CreateEncounterDto) {
    const orgId = this.orgId(user);
    try {
      const encounter = await this.prisma.$transaction(async (tx) => {
        const appt = await tx.appointment.findFirst({
          where: { id: dto.appointmentId, organizationId: orgId },
          include: { encounter: true, patient: true, doctor: true, department: true },
        });
        if (!appt) throw new NotFoundException();
        if (appt.patientId !== dto.patientId) {
          throw new BadRequestException("Appointment does not belong to this patient");
        }
        if (appt.patient.status === PatientStatus.ARCHIVED) {
          throw new BadRequestException("Archived patient must be restored before starting an encounter");
        }
        if (appt.patient.organizationId !== orgId) throw new NotFoundException();
        if (appt.doctor.organizationId !== orgId) throw new BadRequestException("Doctor not found in this organization");
        if (appt.department.organizationId !== orgId) {
          throw new BadRequestException("Department not found in this organization");
        }
        if (appt.encounter) throw new ConflictException("Appointment already has an encounter");
        if (appt.status !== AppointmentStatus.ARRIVED) {
          throw new BadRequestException(`Appointment must be ARRIVED to start an encounter (current: ${appt.status})`);
        }
        this.scheduling.assertTransition(appt.status, AppointmentStatus.IN_CONSULTATION);
        await tx.appointment.update({
          where: { id: appt.id },
          data: { status: AppointmentStatus.IN_CONSULTATION },
        });
        const departmentId = dto.departmentId || appt.departmentId || user.homeClinicId;
        if (!departmentId) throw new BadRequestException("Department is required");
        const department = await tx.department.findFirst({ where: { id: departmentId, organizationId: orgId } });
        if (!department) throw new BadRequestException("Department not found in this organization");
        const created = await tx.encounter.create({
          data: {
            organizationId: orgId,
            patientId: dto.patientId,
            doctorId: user.id,
            departmentId,
            appointmentId: appt.id,
            chiefComplaint: dto.chiefComplaint,
            status: EncounterStatus.IN_PROGRESS,
          },
          include: this.includeFor(this.hasClinicalChartAccess(user)),
        });
        await this.timeline.append(
          {
            organizationId: orgId,
            patientId: dto.patientId,
            encounterId: created.id,
            eventType: "encounter.started",
            titleAr: "بدء الكشف الطبي",
            titleEn: "Doctor consultation started",
            actorId: user.id,
            payload: { appointmentId: appt.id, coveringDoctorId: user.id, bookedDoctorId: appt.doctorId },
          },
          tx,
        );
        await this.audit.log(
          {
            organizationId: orgId,
            userId: user.id,
            action: "encounter.created",
            entity: "Encounter",
            entityId: created.id,
            newJson: { appointmentId: appt.id, walkIn: false },
          },
          tx,
        );
        return created;
      });
      return this.present(user, encounter);
    } catch (err: any) {
      if (err?.code === "P2002") throw new ConflictException("Appointment already has an encounter");
      throw err;
    }
  }

  private async createWalkIn(user: AuthUser, dto: CreateEncounterDto) {
    const orgId = this.orgId(user);
    const departmentId = dto.departmentId || user.homeClinicId;
    if (!departmentId) throw new BadRequestException("Department is required");
    const department = await this.prisma.department.findFirst({
      where: { id: departmentId, organizationId: orgId, isActive: true },
    });
    if (!department) throw new BadRequestException("Department not found in this organization");
    const created = await this.prisma.$transaction(async (tx) => {
      const encounter = await tx.encounter.create({
        data: {
          organizationId: orgId,
          patientId: dto.patientId,
          doctorId: user.id,
          departmentId,
          appointmentId: null,
          chiefComplaint: dto.chiefComplaint,
          status: EncounterStatus.IN_PROGRESS,
        },
        include: this.includeFor(this.hasClinicalChartAccess(user)),
      });
      await this.timeline.append(
        {
          organizationId: orgId,
          patientId: dto.patientId,
          encounterId: encounter.id,
          eventType: "encounter.started",
          titleAr: "بدء كشف بدون موعد",
          titleEn: "Walk-in consultation started",
          actorId: user.id,
          payload: { walkIn: true },
        },
        tx,
      );
      await this.audit.log(
        {
          organizationId: orgId,
          userId: user.id,
          action: "encounter.created",
          entity: "Encounter",
          entityId: encounter.id,
          newJson: { walkIn: true },
        },
        tx,
      );
      return encounter;
    });
    return this.present(user, created);
  }

  private async requireWritable(user: AuthUser, id: string) {
    const orgId = this.orgId(user);
    const encounter = await this.prisma.encounter.findFirst({
      where: { id, organizationId: orgId },
      include: { patient: { select: { id: true, organizationId: true, status: true } } },
    });
    if (!encounter) throw new NotFoundException();
    if (encounter.patient.organizationId !== orgId) throw new NotFoundException();
    if (encounter.patient.status === PatientStatus.ARCHIVED) {
      throw new BadRequestException("Archived patient must be restored before clinical changes");
    }
    if (encounter.status !== EncounterStatus.IN_PROGRESS && encounter.status !== EncounterStatus.OPEN) {
      throw new BadRequestException("Encounter is closed");
    }
    if (user.id !== encounter.doctorId) {
      throw new ForbiddenException("Only the treating doctor can modify this encounter");
    }
    await this.access.assert(user, encounter.patientId, "full");
    return encounter;
  }

  private assertEncounterTransition(from: EncounterStatus | string, to: EncounterStatus | string) {
    if (!canTransition(ENCOUNTER_TRANSITIONS, from, to)) {
      throw new BadRequestException(`Cannot transition ${from} → ${to}`);
    }
  }

  private includeFor(clinical: boolean): Prisma.EncounterInclude {
    return {
      patient: clinical
        ? { include: { allergies: true, chronicConditions: true, currentMeds: true } }
        : {
            select: {
              id: true,
              mrn: true,
              fullNameAr: true,
              fullNameEn: true,
              dateOfBirth: true,
              gender: true,
              phone: true,
              status: true,
              organizationId: true,
            },
          },
      doctor: { omit: { passwordHash: true as const } },
      department: true,
      appointment: {
        include: { doctor: { omit: { passwordHash: true as const } }, department: true },
      },
      notes: clinical
        ? { include: { author: { omit: { passwordHash: true as const } } }, orderBy: { createdAt: "asc" as const } }
        : false,
      diagnoses: clinical,
      symptoms: clinical,
      treatmentPlans: clinical,
      orders: clinical
        ? { include: { items: true, department: true }, orderBy: { createdAt: "asc" as const } }
        : false,
      vitals: clinical ? { orderBy: { recordedAt: "desc" as const } } : false,
    };
  }

  private present(user: AuthUser, encounter: any) {
    const walkIn = !encounter.appointmentId;
    const clinical = this.hasClinicalChartAccess(user);
    const patient = encounter.patient ? presentPatient(encounter.patient) : encounter.patient;
    const vitals = Array.isArray(encounter.vitals)
      ? encounter.vitals.map((v: Record<string, unknown>) => presentVital(v))
      : encounter.vitals;
    const base = { ...encounter, patient, vitals, walkIn, visitType: walkIn ? "WALK_IN" : "APPOINTMENT" };
    if (clinical) return base;
    const copy = { ...base };
    for (const key of CLINICAL_FIELDS) delete copy[key];
    if (copy.patient && typeof copy.patient === "object") {
      for (const key of PATIENT_CLINICAL_FIELDS) delete copy.patient[key];
    }
    return copy;
  }

  /** Clinical chart: practicing roles only. Admin/manager/reception are redacted. SUPER_ADMIN is existing break-glass read. */
  private hasClinicalChartAccess(user: AuthUser) {
    return user.roles.includes("DOCTOR") || user.roles.includes("NURSE") || user.roles.includes("SUPER_ADMIN");
  }

  private orgId(user: AuthUser) {
    if (!user.organizationId) throw new BadRequestException("Organization required");
    return user.organizationId;
  }
}
