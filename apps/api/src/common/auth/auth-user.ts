export type AuthUser = {
  id: string;
  email: string;
  organizationId: string | null;
  fullNameAr: string;
  fullNameEn: string;
  roles: string[];
  permissions: string[];
  departmentIds: string[];
  homeClinicId: string | null;
};

export function hasPermission(user: AuthUser, permission: string) {
  if (user.roles.includes("SUPER_ADMIN")) return true;
  return user.permissions.includes(permission);
}

export function isClinicalStaff(user: AuthUser) {
  return user.roles.some((r) =>
    ["SUPER_ADMIN", "CENTER_ADMIN", "DOCTOR", "NURSE"].includes(r),
  );
}
