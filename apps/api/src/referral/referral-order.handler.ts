import { Injectable, OnModuleInit } from "@nestjs/common";
import { OrderType, Prisma } from "@prisma/client";
import { CreateOrderInput, OrderHandler } from "../clinical-orders/order-handler";
import { OrderHandlerRegistry } from "../clinical-orders/order-handler.registry";
import { OutboxService } from "../common/outbox/outbox.service";
import { AuthUser } from "../common/auth/auth-user";
import { parseReferralMetadata, validateReferralDestination } from "./referral.destination";

@Injectable()
export class ReferralOrderHandler implements OrderHandler, OnModuleInit {
  orderType: OrderType = "REFERRAL";
  departmentType = "ADMIN" as const;
  prefix = "REF";
  sequenceKind = "REF";

  constructor(
    private readonly registry: OrderHandlerRegistry,
    private readonly outbox: OutboxService,
  ) {}

  onModuleInit() {
    this.registry.register(this);
  }

  async onCreated(tx: Prisma.TransactionClient, orderId: string, input: CreateOrderInput, user: AuthUser) {
    const orgId = user.organizationId!;
    const order = await tx.clinicalOrder.findUnique({ where: { id: orderId } });
    if (!order) return;
    const payload = parseReferralMetadata(input);
    await validateReferralDestination(tx, orgId, payload);
    await tx.referralOrder.create({
      data: {
        organizationId: order.organizationId,
        clinicalOrderId: orderId,
        substate: "PENDING",
        destinationKind: payload.destinationKind,
        targetDepartmentId: payload.targetDepartmentId,
        targetDoctorId: payload.targetDoctorId,
        externalName: payload.externalName,
        externalSpecialty: payload.externalSpecialty,
        externalFacility: payload.externalFacility,
        reason: payload.reason,
        clinicalSummary: payload.clinicalSummary,
        requestedService: payload.requestedService,
      },
    });
    await this.outbox.enqueue(
      orgId,
      "ReferralCreated",
      {
        orderId,
        orderNumber: order.orderNumber,
        patientId: order.patientId,
        orderingDoctorId: order.orderingDoctorId,
        targetDoctorId: payload.targetDoctorId,
        destinationKind: payload.destinationKind,
      },
      tx,
    );
  }
}
