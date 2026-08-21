import { Controller, Get, Query } from "@nestjs/common";
import { PrismaService } from "../common/prisma/prisma.service";
import { CurrentUser } from "../common/decorators/current-user.decorator";
import { AuthUser } from "../common/auth/auth-user";
import { RequirePermissions } from "../common/decorators/permissions.decorator";
import { PERMISSIONS } from "@mcos/shared";

@Controller("audit-logs")
export class AuditController {
  constructor(private readonly prisma: PrismaService) {}

  @Get()
  @RequirePermissions(PERMISSIONS.AUDIT_READ)
  list(
    @CurrentUser() user: AuthUser,
    @Query("entity") entity?: string,
    @Query("entityId") entityId?: string,
  ) {
    return this.prisma.auditLog.findMany({
      where: {
        organizationId: user.organizationId!,
        ...(entity ? { entity } : {}),
        ...(entityId ? { entityId } : {}),
      },
      include: { user: true },
      orderBy: { occurredAt: "desc" },
      take: 200,
    });
  }
}
