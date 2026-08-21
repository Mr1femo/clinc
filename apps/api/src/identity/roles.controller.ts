import { Controller, Get } from "@nestjs/common";
import { PrismaService } from "../common/prisma/prisma.service";
import { CurrentUser } from "../common/decorators/current-user.decorator";
import { AuthUser } from "../common/auth/auth-user";
import { RequirePermissions } from "../common/decorators/permissions.decorator";
import { PERMISSIONS } from "@mcos/shared";

@Controller("roles")
export class RolesController {
  constructor(private readonly prisma: PrismaService) {}

  @Get()
  @RequirePermissions(PERMISSIONS.USER_READ, PERMISSIONS.ROLE_MANAGE)
  list(@CurrentUser() user: AuthUser) {
    return this.prisma.role.findMany({
      where: { organizationId: user.organizationId },
      include: { permissions: { include: { permission: true } } },
      orderBy: { key: "asc" },
    });
  }
}
