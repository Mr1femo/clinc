import { ForbiddenException, Injectable } from "@nestjs/common";
import { PrismaService } from "../common/prisma/prisma.service";
import { AuthUser } from "../common/auth/auth-user";

export type PatientAccessLevel = "none" | "billing" | "limited" | "full";

@Injectable()
export class PatientAccessPolicy {
  constructor(private readonly prisma: PrismaService) {}

  async level(user: AuthUser, patientId: string): Promise<PatientAccessLevel> {
    if (user.roles.includes("SUPER_ADMIN") || user.roles.includes("CENTER_ADMIN")) {
      return "full";
    }
    if (user.roles.includes("MANAGER")) return "full";
    if (user.roles.includes("ACCOUNTANT") && !user.roles.includes("DOCTOR")) {
      return "billing";
    }

    const orgId = user.organizationId;
    if (!orgId) return "none";

    const patient = await this.prisma.patient.findFirst({
      where: { id: patientId, organizationId: orgId },
      select: { id: true },
    });
    if (!patient) return "none";

    if (user.roles.includes("RECEPTIONIST")) return "limited";

    // Single-center clinical staff may open any org patient (walk-in / coverage).
    if (user.roles.includes("DOCTOR") || user.roles.includes("NURSE")) {
      return "full";
    }
    if (user.roles.includes("LAB_TECH") || user.roles.includes("PHARMACIST")) {
      return "limited";
    }
    return "none";
  }

  async assert(user: AuthUser, patientId: string, min: PatientAccessLevel) {
    const level = await this.level(user, patientId);
    const rank = { none: 0, billing: 1, limited: 2, full: 3 };
    if (rank[level] < rank[min]) {
      throw new ForbiddenException("Not authorized to access this patient record");
    }
    return level;
  }

  redact<T extends Record<string, unknown>>(patient: T, level: PatientAccessLevel) {
    if (level === "full") return patient;
    const base = {
      id: patient.id,
      mrn: patient.mrn,
      fullNameAr: patient.fullNameAr,
      fullNameEn: patient.fullNameEn,
      dateOfBirth: patient.dateOfBirth,
      gender: patient.gender,
      phone: patient.phone,
    };
    if (level === "billing") return { ...base, invoices: patient.invoices };
    if (level === "limited") {
      return { ...base, allergies: patient.allergies, currentMeds: patient.currentMeds };
    }
    return null;
  }
}
