import { BadRequestException, Injectable, NotFoundException } from "@nestjs/common";
import * as bcrypt from "bcryptjs";
import { PrismaService } from "../common/prisma/prisma.service";
import { CreateUserDto, UpdateUserDto } from "./dto/identity.dto";
import { AuthUser } from "../common/auth/auth-user";
import { AuditService } from "../common/outbox/audit.service";

@Injectable()
export class UsersService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly audit: AuditService,
  ) {}

  list(orgId: string) {
    return this.prisma.user.findMany({
      where: { organizationId: orgId },
      omit: { passwordHash: true },
      include: {
        userRoles: { include: { role: true } },
        userDepartments: { include: { department: true } },
        homeClinic: true,
      },
      orderBy: { fullNameEn: "asc" },
    });
  }

  async create(actor: AuthUser, dto: CreateUserDto) {
    const orgId = actor.organizationId;
    if (!orgId) throw new BadRequestException("Organization required");
    const role = await this.prisma.role.findFirst({
      where: { key: dto.roleKey, organizationId: orgId },
    });
    if (!role) throw new BadRequestException("Unknown role");
    const passwordHash = await bcrypt.hash(dto.password, 10);
    const user = await this.prisma.user.create({
      data: {
        organizationId: orgId,
        email: dto.email.toLowerCase(),
        passwordHash,
        fullNameAr: dto.fullNameAr,
        fullNameEn: dto.fullNameEn,
        phone: dto.phone,
        homeClinicId: dto.homeClinicId ?? (dto.roleKey === "DOCTOR" ? dto.departmentId : undefined),
        userRoles: {
          create: { roleId: role.id, organizationId: orgId, departmentId: dto.departmentId },
        },
        userDepartments: dto.departmentId
          ? { create: { departmentId: dto.departmentId } }
          : undefined,
      },
      omit: { passwordHash: true },
      include: { userRoles: { include: { role: true } }, userDepartments: true },
    });
    await this.audit.log({
      organizationId: orgId,
      userId: actor.id,
      action: "user.created",
      entity: "User",
      entityId: user.id,
      newJson: { email: user.email, role: dto.roleKey },
    });
    return user;
  }

  async update(actor: AuthUser, id: string, dto: UpdateUserDto) {
    const orgId = actor.organizationId!;
    const existing = await this.prisma.user.findFirst({ where: { id, organizationId: orgId } });
    if (!existing) throw new NotFoundException();
    const user = await this.prisma.user.update({
      where: { id },
      data: {
        fullNameAr: dto.fullNameAr,
        fullNameEn: dto.fullNameEn,
        phone: dto.phone,
        isActive: dto.isActive,
        homeClinicId: dto.homeClinicId,
      },
      omit: { passwordHash: true },
    });
    if (dto.departmentIds) {
      await this.prisma.userDepartment.deleteMany({ where: { userId: id } });
      if (dto.departmentIds.length) {
        await this.prisma.userDepartment.createMany({
          data: dto.departmentIds.map((departmentId) => ({ userId: id, departmentId })),
        });
      }
    }
    if (dto.roleKey) {
      const role = await this.prisma.role.findFirst({ where: { key: dto.roleKey, organizationId: orgId } });
      if (!role) throw new BadRequestException("Unknown role");
      await this.prisma.userRole.deleteMany({ where: { userId: id } });
      await this.prisma.userRole.create({
        data: { userId: id, roleId: role.id, organizationId: orgId },
      });
    }
    await this.audit.log({
      organizationId: orgId,
      userId: actor.id,
      action: "user.updated",
      entity: "User",
      entityId: id,
      previousJson: { email: existing.email, isActive: existing.isActive },
      newJson: dto as object,
    });
    return user;
  }
}
