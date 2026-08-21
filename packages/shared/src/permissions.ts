export const PERMISSIONS = {
  USER_READ: "user:read",
  USER_MANAGE: "user:manage",
  ROLE_MANAGE: "role:manage",
  DEPARTMENT_READ: "department:read",
  DEPARTMENT_MANAGE: "department:manage",

  PATIENT_READ: "patient:read",
  PATIENT_READ_LIMITED: "patient:read-limited",
  PATIENT_MANAGE: "patient:manage",
  PATIENT_BILLING_READ: "patient:billing-read",

  CLINICAL_NOTE_READ: "clinical-note:read",
  CLINICAL_NOTE_WRITE: "clinical-note:write",
  DIAGNOSIS_READ: "diagnosis:read",
  DIAGNOSIS_WRITE: "diagnosis:write",

  APPOINTMENT_READ: "appointment:read",
  APPOINTMENT_MANAGE: "appointment:manage",
  ENCOUNTER_READ: "encounter:read",
  ENCOUNTER_MANAGE: "encounter:manage",

  ORDER_READ: "order:read",
  ORDER_CREATE: "order:create",
  ORDER_REVIEW: "order:review",

  LAB_QUEUE: "lab:queue",
  LAB_PROCESS: "lab:process",
  LAB_VERIFY: "lab:verify",
  LAB_RESULT_READ: "lab:result-read",

  PHARMACY_QUEUE: "pharmacy:queue",
  PHARMACY_DISPENSE: "pharmacy:dispense",
  PHARMACY_INVENTORY: "pharmacy:inventory",

  NURSING_QUEUE: "nursing:queue",
  NURSING_PROCESS: "nursing:process",
  VITALS_WRITE: "vitals:write",

  RADIOLOGY_QUEUE: "radiology:queue",
  RADIOLOGY_PROCESS: "radiology:process",

  REFERRAL_QUEUE: "referral:queue",
  REFERRAL_PROCESS: "referral:process",

  BILLING_READ: "billing:read",
  BILLING_MANAGE: "billing:manage",
  PAYMENT_MANAGE: "payment:manage",

  AUDIT_READ: "audit:read",
  REPORT_ORG: "report:org",
  REPORT_OWN: "report:own",
  REPORT_DEPT: "report:dept",
  REPORT_FINANCIAL: "report:financial",
  REPORT_FRONTDESK: "report:frontdesk",

  NOTIFICATION_READ: "notification:read",
} as const;

export type PermissionKey = (typeof PERMISSIONS)[keyof typeof PERMISSIONS];

export const ALL_PERMISSIONS = Object.values(PERMISSIONS);
