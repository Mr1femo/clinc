import { Injectable } from "@nestjs/common";
import { Prisma } from "@prisma/client";
import { PrismaService } from "../prisma/prisma.service";

export type DomainEventType =
  | "LabOrderCreated"
  | "PharmacyOrderCreated"
  | "NursingOrderCreated"
  | "RadiologyOrderCreated"
  | "ReferralCreated"
  | "ReferralStatusUpdated"
  | "LabResultVerified"
  | "PrescriptionDispensed"
  | "NursingProcedureCompleted"
  | "RadiologyOrderCompleted"
  | "CriticalResultAvailable";

@Injectable()
export class OutboxService {
  constructor(private readonly prisma: PrismaService) {}

  async enqueue(
    organizationId: string,
    eventType: DomainEventType,
    payload: Prisma.InputJsonValue,
    db: Prisma.TransactionClient | PrismaService = this.prisma,
  ) {
    await db.outboxEvent.create({
      data: { organizationId, eventType, payload },
    });
  }
}
