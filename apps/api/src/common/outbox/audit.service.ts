import { Injectable } from "@nestjs/common";
import { Prisma } from "@prisma/client";
import { PrismaService } from "../prisma/prisma.service";

@Injectable()
export class AuditService {
  constructor(private readonly prisma: PrismaService) {}

  async log(
    params: {
      organizationId: string;
      userId?: string | null;
      action: string;
      entity: string;
      entityId: string;
      previousJson?: any;
      newJson?: any;
      ip?: string | null;
    },
    db: Prisma.TransactionClient | PrismaService = this.prisma,
  ) {
    await db.auditLog.create({
      data: {
        organizationId: params.organizationId,
        userId: params.userId ?? undefined,
        action: params.action,
        entity: params.entity,
        entityId: params.entityId,
        previousJson: params.previousJson ?? undefined,
        newJson: params.newJson ?? undefined,
        ip: params.ip ?? undefined,
      },
    });
  }
}
