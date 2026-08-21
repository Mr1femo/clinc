export function normalizeName(value: string) {
  return value.trim().toLowerCase().replace(/\s+/g, " ");
}

export function normalizePhone(value: string) {
  return value.replace(/[\s()-]/g, "");
}

export function namesMatch(a: string, b: string) {
  return normalizeName(a) === normalizeName(b);
}

export type DuplicateCandidate = {
  id: string;
  mrn: string;
  fullNameAr: string;
  fullNameEn: string;
  dateOfBirth: Date;
  phone: string;
  email: string | null;
  status: string;
};

export type DuplicateInput = {
  fullNameAr: string;
  fullNameEn: string;
  dateOfBirth: Date | string;
  phone: string;
  email?: string | null;
  excludeId?: string;
};

export function isDuplicateMatch(input: DuplicateInput, existing: DuplicateCandidate) {
  if (input.excludeId && existing.id === input.excludeId) return false;
  const phone = normalizePhone(input.phone);
  if (phone && normalizePhone(existing.phone) === phone) return true;
  const email = input.email?.trim().toLowerCase();
  if (email && existing.email?.trim().toLowerCase() === email) return true;
  const dob = new Date(input.dateOfBirth).toISOString().slice(0, 10);
  const existingDob = new Date(existing.dateOfBirth).toISOString().slice(0, 10);
  if (dob === existingDob && (namesMatch(input.fullNameEn, existing.fullNameEn) || namesMatch(input.fullNameAr, existing.fullNameAr))) {
    return true;
  }
  return false;
}
