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
  | "PrescriptionPartiallyDispensed"
  | "NursingProcedureCompleted"
  | "RadiologyOrderCompleted"
  | "CriticalResultAvailable"
  | "AppointmentCreated"
  | "AppointmentArrived"
  | "AppointmentCancelled"
  | "AppointmentNoShow";

@Injectable()
export class OutboxService {
  constructor(private readonly prisma: PrismaService) {}

  /**
   * Enqueue a domain event. Idempotent when payload carries appointmentId or orderId:
   * a second enqueue with the same org + eventType + entity key is a no-op while a
   * PENDING or PROCESSED twin already exists (no schema change required).
   */
  async enqueue(
    organizationId: string,
    eventType: DomainEventType,
    payload: Prisma.InputJsonValue,
    db: Prisma.TransactionClient | PrismaService = this.prisma,
  ) {
    const data = payload as Record<string, unknown>;
    const pathKey =
      typeof data.appointmentId === "string"
        ? "appointmentId"
        : typeof data.orderId === "string"
          ? "orderId"
          : null;
    const pathVal = pathKey ? (data[pathKey] as string) : null;

    if (pathKey && pathVal) {
      const existing = await db.outboxEvent.findFirst({
        where: {
          organizationId,
          eventType,
          status: { in: ["PENDING", "PROCESSED"] },
          payload: { path: [pathKey], equals: pathVal },
        },
        select: { id: true },
      });
      if (existing) return existing;
    }

    return db.outboxEvent.create({
      data: { organizationId, eventType, payload },
    });
  }
}
