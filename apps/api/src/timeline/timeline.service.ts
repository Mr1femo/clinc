import { Injectable } from "@nestjs/common";
import { Prisma } from "@prisma/client";
import { PrismaService } from "../common/prisma/prisma.service";

@Injectable()
export class TimelineService {
  constructor(private readonly prisma: PrismaService) {}

  async append(
    params: {
      organizationId: string;
      patientId: string;
      encounterId?: string | null;
      eventType: string;
      titleAr: string;
      titleEn: string;
      payload?: Prisma.InputJsonValue;
      actorId?: string | null;
      occurredAt?: Date;
    },
    db: Prisma.TransactionClient | PrismaService = this.prisma,
  ) {
    return db.patientTimelineEvent.create({
      data: {
        organizationId: params.organizationId,
        patientId: params.patientId,
        encounterId: params.encounterId ?? undefined,
        eventType: params.eventType,
        titleAr: params.titleAr,
        titleEn: params.titleEn,
        payload: params.payload ?? undefined,
        actorId: params.actorId ?? undefined,
        occurredAt: params.occurredAt ?? new Date(),
      },
    });
  }
}
