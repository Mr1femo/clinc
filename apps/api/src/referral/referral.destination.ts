import { BadRequestException } from "@nestjs/common";
import { DepartmentType, ReferralDestinationKind, Prisma } from "@prisma/client";
import { REFERRAL_DESTINATION_KINDS } from "@mcos/shared";
import { CreateOrderInput } from "../clinical-orders/order-handler";

export type ReferralCreatePayload = {
  destinationKind: ReferralDestinationKind;
  targetDepartmentId?: string;
  targetDoctorId?: string;
  externalName?: string;
  externalSpecialty?: string;
  externalFacility?: string;
  reason?: string;
  clinicalSummary?: string;
  requestedService?: string;
};

const CLINIC_DEPARTMENT_TYPES: DepartmentType[] = ["CLINIC", "NURSING"];

export function parseReferralMetadata(input: CreateOrderInput): ReferralCreatePayload {
  const meta = (input.items[0]?.metadata ?? {}) as Record<string, unknown>;
  const destinationKind = String(meta.destinationKind ?? "").trim() as ReferralDestinationKind;
  if (!REFERRAL_DESTINATION_KINDS.includes(destinationKind as (typeof REFERRAL_DESTINATION_KINDS)[number])) {
    throw new BadRequestException("Referral destinationKind is required");
  }
  const item = input.items[0];
  const requestedService =
    (typeof meta.requestedService === "string" && meta.requestedService.trim()) ||
    item?.nameEn?.trim() ||
    item?.nameAr?.trim() ||
    undefined;
  if (!requestedService) {
    throw new BadRequestException("Referral requested service is required");
  }
  const reason =
    (typeof meta.reason === "string" && meta.reason.trim()) || input.notes?.trim() || undefined;
  if (!reason) {
    throw new BadRequestException("Referral reason is required");
  }
  return {
    destinationKind,
    targetDepartmentId:
      typeof meta.targetDepartmentId === "string" ? meta.targetDepartmentId.trim() : undefined,
    targetDoctorId: typeof meta.targetDoctorId === "string" ? meta.targetDoctorId.trim() : undefined,
    externalName: typeof meta.externalName === "string" ? meta.externalName.trim() : undefined,
    externalSpecialty:
      typeof meta.externalSpecialty === "string" ? meta.externalSpecialty.trim() : undefined,
    externalFacility:
      typeof meta.externalFacility === "string" ? meta.externalFacility.trim() : undefined,
    reason,
    clinicalSummary:
      typeof meta.clinicalSummary === "string" ? meta.clinicalSummary.trim() : undefined,
    requestedService,
  };
}

export async function validateReferralDestination(
  tx: Prisma.TransactionClient,
  orgId: string,
  payload: ReferralCreatePayload,
) {
  if (payload.destinationKind === "INTERNAL_DOCTOR") {
    if (!payload.targetDoctorId) {
      throw new BadRequestException("targetDoctorId is required for internal doctor referrals");
    }
    if (payload.targetDepartmentId || payload.externalName || payload.externalSpecialty || payload.externalFacility) {
      throw new BadRequestException("External or department fields are not allowed for internal doctor referrals");
    }
    const doctor = await tx.user.findFirst({
      where: {
        id: payload.targetDoctorId,
        organizationId: orgId,
        isActive: true,
        userRoles: { some: { role: { key: "DOCTOR" }, organizationId: orgId } },
      },
      select: { id: true },
    });
    if (!doctor) throw new BadRequestException("Target doctor not found in this organization");
    return;
  }

  if (payload.destinationKind === "INTERNAL_DEPARTMENT") {
    if (!payload.targetDepartmentId) {
      throw new BadRequestException("targetDepartmentId is required for internal department referrals");
    }
    if (payload.targetDoctorId || payload.externalName || payload.externalSpecialty || payload.externalFacility) {
      throw new BadRequestException("Doctor or external fields are not allowed for internal department referrals");
    }
    const department = await tx.department.findFirst({
      where: {
        id: payload.targetDepartmentId,
        organizationId: orgId,
        isActive: true,
        type: { in: CLINIC_DEPARTMENT_TYPES },
      },
      select: { id: true },
    });
    if (!department) {
      throw new BadRequestException("Target department not found in this organization");
    }
    return;
  }

  if (payload.destinationKind === "EXTERNAL") {
    if (payload.targetDoctorId || payload.targetDepartmentId) {
      throw new BadRequestException("Internal target fields are not allowed for external referrals");
    }
    if (!payload.externalName?.trim()) {
      throw new BadRequestException("externalName is required for external referrals");
    }
    if (!payload.externalFacility?.trim()) {
      throw new BadRequestException("externalFacility is required for external referrals");
    }
  }
}
