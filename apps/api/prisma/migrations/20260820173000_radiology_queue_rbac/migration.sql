-- Remove org-wide radiology queue access from DOCTOR and MANAGER.
-- RADIOLOGY_TECH retains full queue/process; CENTER_ADMIN keeps break-glass; SUPER_ADMIN retains all.

DELETE FROM "RolePermission" rp
USING "Role" r, "Permission" p
WHERE rp."roleId" = r.id
  AND rp."permissionId" = p.id
  AND r.key IN ('DOCTOR', 'MANAGER')
  AND p.key = 'radiology:queue';
