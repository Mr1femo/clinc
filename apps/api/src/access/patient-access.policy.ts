import { ForbiddenException, Injectable } from "@nestjs/common";
import { PrismaService } from "../common/prisma/prisma.service";
import { AuthUser } from "../common/auth/auth-user";

export type PatientAccessLevel = "none" | "billing" | "limited" | "full";

const PHI_STRIP_KEYS = [
  "nationalId",
  "addressAr",
  "addressEn",
  "city",
  "country",
  "nationality",
  "email",
  "secondaryPhone",
  "occupation",
  "maritalStatus",
  "bloodType",
] as const;

@Injectable()
export class PatientAccessPolicy {
  constructor(private readonly prisma: PrismaService) {}

  /** Role-derived access level (no patient lookup). Used for list redaction. */
  roleAccessLevel(user: AuthUser): PatientAccessLevel {
    if (user.roles.includes("SUPER_ADMIN") || user.roles.includes("CENTER_ADMIN")) {
      return "full";
    }
    if (user.roles.includes("MANAGER")) return "full";
    if (user.roles.includes("ACCOUNTANT") && !user.roles.includes("DOCTOR")) {
      return "billing";
    }
    if (user.roles.includes("DOCTOR") || user.roles.includes("NURSE")) {
      return "full";
    }
    if (
      user.roles.includes("RECEPTIONIST") ||
      user.roles.includes("LAB_TECH") ||
      user.roles.includes("PHARMACIST") ||
      user.roles.includes("RADIOLOGY_TECH") ||
      user.roles.includes("REFERRAL_COORDINATOR")
    ) {
      return "limited";
    }
    return "none";
  }

  async level(user: AuthUser, patientId: string): Promise<PatientAccessLevel> {
    // Break-glass / management — full without requiring patient row for SUPER_ADMIN org-null edge
    if (user.roles.includes("SUPER_ADMIN") || user.roles.includes("CENTER_ADMIN")) {
      return "full";
    }
    if (user.roles.includes("MANAGER")) return "full";
    if (user.roles.includes("ACCOUNTANT") && !user.roles.includes("DOCTOR")) {
      const orgId = user.organizationId;
      if (!orgId) return "none";
      const patient = await this.prisma.patient.findFirst({
        where: { id: patientId, organizationId: orgId },
        select: { id: true },
      });
      return patient ? "billing" : "none";
    }

    const orgId = user.organizationId;
    if (!orgId) return "none";

    const patient = await this.prisma.patient.findFirst({
      where: { id: patientId, organizationId: orgId },
      select: { id: true },
    });
    if (!patient) return "none";

    if (user.roles.includes("RECEPTIONIST")) return "limited";
    if (user.roles.includes("DOCTOR") || user.roles.includes("NURSE")) return "full";
    if (
      user.roles.includes("LAB_TECH") ||
      user.roles.includes("PHARMACIST") ||
      user.roles.includes("RADIOLOGY_TECH") ||
      user.roles.includes("REFERRAL_COORDINATOR")
    ) {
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

  /**
   * Strip PHI for limited/billing. Full returns unchanged.
   * Limited keeps operational safety fields (allergies, meds, contacts) but not national ID / address / email.
   */
  redact<T extends Record<string, unknown>>(patient: T, level: PatientAccessLevel): Record<string, unknown> | null {
    if (level === "full") return patient;
    if (level === "none") return null;

    const out: Record<string, unknown> = { ...patient };
    for (const key of PHI_STRIP_KEYS) {
      delete out[key];
    }

    if (level === "billing") {
      const allowed = new Set([
        "id",
        "mrn",
        "patientNumber",
        "fullNameAr",
        "fullNameEn",
        "dateOfBirth",
        "gender",
        "phone",
        "status",
        "organizationId",
        "createdAt",
        "updatedAt",
        "invoices",
        "accessLevel",
      ]);
      for (const key of Object.keys(out)) {
        if (!allowed.has(key)) delete out[key];
      }
      return out;
    }

    // limited — no deep clinical order/result payloads; keep front-desk operational nests
    delete out.clinicalOrders;
    delete out.labResults;
    delete out.vitals;
    return out;
  }
}
