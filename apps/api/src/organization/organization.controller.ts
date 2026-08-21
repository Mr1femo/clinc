import { Body, Controller, Get, NotFoundException, Param, Patch, Post } from "@nestjs/common";
import { PrismaService } from "../common/prisma/prisma.service";
import { CurrentUser } from "../common/decorators/current-user.decorator";
import { AuthUser } from "../common/auth/auth-user";
import { RequirePermissions } from "../common/decorators/permissions.decorator";
import { PERMISSIONS } from "@mcos/shared";
import { CreateDepartmentDto, UpdateDepartmentDto } from "./organization.dto";
import { AuditService } from "../common/outbox/audit.service";

@Controller()
export class OrganizationController {
  constructor(
    private readonly prisma: PrismaService,
    private readonly audit: AuditService,
  ) {}

  @Get("organizations/me")
  me(@CurrentUser() user: AuthUser) {
    return this.prisma.organization.findUnique({ where: { id: user.organizationId! } });
  }

  @Get("departments")
  @RequirePermissions(PERMISSIONS.DEPARTMENT_READ)
  departments(@CurrentUser() user: AuthUser) {
    return this.prisma.department.findMany({
      where: { organizationId: user.organizationId! },
      include: { userDepartments: { include: { user: { omit: { passwordHash: true } } } } },
      orderBy: { nameEn: "asc" },
    });
  }

  @Get("doctors")
  @RequirePermissions(PERMISSIONS.DEPARTMENT_READ, PERMISSIONS.APPOINTMENT_READ)
  doctors(@CurrentUser() user: AuthUser) {
    return this.prisma.user.findMany({
      where: {
        organizationId: user.organizationId!,
        isActive: true,
        userRoles: { some: { role: { key: "DOCTOR" } } },
      },
      omit: { passwordHash: true },
      include: { homeClinic: true, userDepartments: { include: { department: true } } },
      orderBy: { fullNameEn: "asc" },
    });
  }

  @Post("departments")
  @RequirePermissions(PERMISSIONS.DEPARTMENT_MANAGE)
  async create(@CurrentUser() user: AuthUser, @Body() dto: CreateDepartmentDto) {
    const dept = await this.prisma.department.create({
      data: { ...dto, organizationId: user.organizationId! },
    });
    await this.audit.log({
      organizationId: user.organizationId!,
      userId: user.id,
      action: "department.created",
      entity: "Department",
      entityId: dept.id,
      newJson: dto as object,
    });
    return dept;
  }

  @Patch("departments/:id")
  @RequirePermissions(PERMISSIONS.DEPARTMENT_MANAGE)
  async update(
    @CurrentUser() user: AuthUser,
    @Param("id") id: string,
    @Body() dto: UpdateDepartmentDto,
  ) {
    const existing = await this.prisma.department.findFirst({
      where: { id, organizationId: user.organizationId! },
    });
    if (!existing) throw new NotFoundException();
    const dept = await this.prisma.department.update({ where: { id }, data: dto });
    await this.audit.log({
      organizationId: user.organizationId!,
      userId: user.id,
      action: "department.updated",
      entity: "Department",
      entityId: id,
      newJson: dto as object,
    });
    return dept;
  }
}
