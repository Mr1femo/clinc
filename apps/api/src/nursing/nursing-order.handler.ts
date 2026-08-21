import { Injectable, OnModuleInit } from "@nestjs/common";
import { OrderType, Prisma } from "@prisma/client";
import { CreateOrderInput, OrderHandler } from "../clinical-orders/order-handler";
import { OrderHandlerRegistry } from "../clinical-orders/order-handler.registry";
import { OutboxService } from "../common/outbox/outbox.service";
import { AuthUser } from "../common/auth/auth-user";

@Injectable()
export class NursingOrderHandler implements OrderHandler, OnModuleInit {
  orderType: OrderType = "NURSING";
  departmentType = "NURSING" as const;
  prefix = "NUR";
  sequenceKind = "NUR";

  constructor(
    private readonly registry: OrderHandlerRegistry,
    private readonly outbox: OutboxService,
  ) {}

  onModuleInit() {
    this.registry.register(this);
  }

  async onCreated(tx: Prisma.TransactionClient, orderId: string, _input: CreateOrderInput, user: AuthUser) {
    const order = await tx.clinicalOrder.findUnique({ where: { id: orderId } });
    if (!order) return;
    await tx.nursingOrder.create({
      data: {
        organizationId: order.organizationId,
        clinicalOrderId: orderId,
        substate: "PENDING",
      },
    });
    await this.outbox.enqueue(
      user.organizationId!,
      "NursingOrderCreated",
      { orderId, orderNumber: order.orderNumber, patientId: order.patientId },
      tx,
    );
  }
}
