export const ROLE_KEYS = [
  "SUPER_ADMIN",
  "CENTER_ADMIN",
  "DOCTOR",
  "NURSE",
  "LAB_TECH",
  "PHARMACIST",
  "RADIOLOGY_TECH",
  "REFERRAL_COORDINATOR",
  "RECEPTIONIST",
  "ACCOUNTANT",
  "MANAGER",
] as const;

export type RoleKey = (typeof ROLE_KEYS)[number];

export const DEPARTMENT_TYPES = [
  "CLINIC",
  "LABORATORY",
  "PHARMACY",
  "NURSING",
  "RADIOLOGY",
  "ADMIN",
  "OTHER",
] as const;

export const ORDER_TYPES = [
  "LAB",
  "PHARMACY",
  "NURSING",
  "RADIOLOGY",
  "REFERRAL",
  "OTHER",
] as const;

export const ORDER_STATUSES = [
  "PENDING",
  "ACCEPTED",
  "IN_PROGRESS",
  "COMPLETED",
  "CANCELLED",
  "REJECTED",
] as const;

export const ORDER_PRIORITIES = ["ROUTINE", "URGENT", "STAT"] as const;

export const GENDERS = ["MALE", "FEMALE", "OTHER", "UNKNOWN"] as const;

export const APPOINTMENT_STATUSES = [
  "BOOKED",
  "ARRIVED",
  "IN_CONSULTATION",
  "COMPLETED",
  "NO_SHOW",
  "CANCELLED",
] as const;

export const ENCOUNTER_STATUSES = ["OPEN", "IN_PROGRESS", "CLOSED", "CANCELLED"] as const;

export const CLINICAL_NOTE_SECTIONS = [
  "SUBJECTIVE",
  "OBJECTIVE",
  "ASSESSMENT",
  "PLAN",
  "OTHER",
] as const;

export type ClinicalNoteSection = (typeof CLINICAL_NOTE_SECTIONS)[number];

export const LAB_SUBSTATES = [
  "NEW",
  "ACCEPTED",
  "SAMPLE_COLLECTED",
  "PROCESSING",
  "RESULT_ENTERED",
  "VERIFIED",
  "CANCELLED",
  "REJECTED",
] as const;

/** Laboratory workflow. VERIFIED is terminal for LabOrder. ClinicalOrder.COMPLETED remains the shared terminal. */
export const LAB_SUBSTATE_TRANSITIONS: Record<string, string[]> = {
  NEW: ["ACCEPTED"],
  ACCEPTED: ["SAMPLE_COLLECTED"],
  SAMPLE_COLLECTED: ["PROCESSING"],
  PROCESSING: ["RESULT_ENTERED"],
  RESULT_ENTERED: ["VERIFIED"],
  VERIFIED: [],
  CANCELLED: [],
  REJECTED: [],
};

export const PHARMACY_SUBSTATES = [
  "PENDING_PHARMACY",
  "PROCESSING",
  "PARTIALLY_DISPENSED",
  "FULLY_DISPENSED",
  "CANCELLED",
  "REJECTED",
] as const;

/** Pharmacy workflow. FULLY_DISPENSED is terminal for PharmacyOrder. ClinicalOrder.COMPLETED remains the shared terminal. */
export const PHARMACY_SUBSTATE_TRANSITIONS: Record<string, string[]> = {
  PENDING_PHARMACY: ["PROCESSING"],
  PROCESSING: ["PARTIALLY_DISPENSED", "FULLY_DISPENSED"],
  PARTIALLY_DISPENSED: ["PARTIALLY_DISPENSED", "FULLY_DISPENSED"],
  FULLY_DISPENSED: [],
  CANCELLED: [],
  REJECTED: [],
};

export const NURSING_SUBSTATES = [
  "PENDING",
  "ACCEPTED",
  "IN_PROGRESS",
  "COMPLETED",
  "CANCELLED",
  "REJECTED",
] as const;

/** Nursing workflow. COMPLETED is terminal for NursingOrder. ClinicalOrder.COMPLETED remains the shared terminal. */
export const NURSING_SUBSTATE_TRANSITIONS: Record<string, string[]> = {
  PENDING: ["ACCEPTED"],
  ACCEPTED: ["IN_PROGRESS"],
  IN_PROGRESS: ["COMPLETED"],
  COMPLETED: [],
  CANCELLED: [],
  REJECTED: [],
};

export const RADIOLOGY_SUBSTATES = [
  "PENDING",
  "ACCEPTED",
  "IN_PROGRESS",
  "COMPLETED",
  "CANCELLED",
  "REJECTED",
] as const;

/** Radiology workflow. COMPLETED is terminal for RadiologyOrder. ClinicalOrder.COMPLETED remains the shared terminal. */
export const RADIOLOGY_SUBSTATE_TRANSITIONS: Record<string, string[]> = {
  PENDING: ["ACCEPTED"],
  ACCEPTED: ["IN_PROGRESS"],
  IN_PROGRESS: ["COMPLETED"],
  COMPLETED: [],
  CANCELLED: [],
  REJECTED: [],
};

export const REFERRAL_SUBSTATES = [
  "PENDING",
  "ACCEPTED",
  "IN_PROGRESS",
  "COMPLETED",
  "CANCELLED",
  "REJECTED",
] as const;

export const REFERRAL_DESTINATION_KINDS = [
  "INTERNAL_DOCTOR",
  "INTERNAL_DEPARTMENT",
  "EXTERNAL",
] as const;

/** Referral workflow. COMPLETED is terminal for ReferralOrder. ClinicalOrder.COMPLETED remains the shared terminal. */
export const REFERRAL_SUBSTATE_TRANSITIONS: Record<string, string[]> = {
  PENDING: ["ACCEPTED", "REJECTED", "CANCELLED"],
  ACCEPTED: ["IN_PROGRESS", "REJECTED", "CANCELLED"],
  IN_PROGRESS: ["COMPLETED", "CANCELLED"],
  COMPLETED: [],
  CANCELLED: [],
  REJECTED: [],
};

export const INVOICE_STATUSES = [
  "DRAFT",
  "ISSUED",
  "PARTIALLY_PAID",
  "PAID",
  "VOID",
] as const;

export const PAYMENT_METHODS = ["CASH", "CARD", "TRANSFER"] as const;

export const ENGINE_TRANSITIONS: Record<string, string[]> = {
  PENDING: ["ACCEPTED", "CANCELLED", "REJECTED"],
  ACCEPTED: ["IN_PROGRESS", "CANCELLED", "REJECTED"],
  IN_PROGRESS: ["COMPLETED", "CANCELLED"],
  COMPLETED: [],
  CANCELLED: [],
  REJECTED: [],
};

/** Appointment status machine. Terminal: COMPLETED, CANCELLED, NO_SHOW. */
export const APPOINTMENT_TRANSITIONS: Record<string, string[]> = {
  BOOKED: ["ARRIVED", "CANCELLED", "NO_SHOW"],
  ARRIVED: ["IN_CONSULTATION"],
  IN_CONSULTATION: ["COMPLETED", "ARRIVED"],
  COMPLETED: [],
  NO_SHOW: [],
  CANCELLED: [],
};

/**
 * Encounter status machine.
 * OPEN is legacy/unused by create (create writes IN_PROGRESS).
 * IN_CONSULTATION → ARRIVED is only used when a covering encounter is cancelled and the slot is returned.
 */
export const ENCOUNTER_TRANSITIONS: Record<string, string[]> = {
  OPEN: ["IN_PROGRESS", "CANCELLED"],
  IN_PROGRESS: ["CLOSED", "CANCELLED"],
  CLOSED: [],
  CANCELLED: [],
};

export function canTransition(map: Record<string, string[]>, from: string, to: string) {
  return (map[from] ?? []).includes(to);
}
