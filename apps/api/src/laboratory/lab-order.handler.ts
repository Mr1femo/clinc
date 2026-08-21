import { Injectable, OnModuleInit } from "@nestjs/common";
import { OrderType, Prisma } from "@prisma/client";
import { CreateOrderInput, OrderHandler } from "../clinical-orders/order-handler";
import { OrderHandlerRegistry } from "../clinical-orders/order-handler.registry";
import { OutboxService } from "../common/outbox/outbox.service";
import { AuthUser } from "../common/auth/auth-user";

@Injectable()
export class LabOrderHandler implements OrderHandler, OnModuleInit {
  orderType: OrderType = "LAB";
  departmentType = "LABORATORY" as const;
  prefix = "LAB";
  sequenceKind = "LAB";

  constructor(
    private readonly registry: OrderHandlerRegistry,
    private readonly outbox: OutboxService,
  ) {}

  onModuleInit() {
    this.registry.register(this);
  }

  async onCreated(tx: Prisma.TransactionClient, orderId: string, _input: CreateOrderInput, user: AuthUser) {
    await tx.labOrder.create({
      data: { organizationId: user.organizationId!, clinicalOrderId: orderId, substate: "NEW" },
    });
    const order = await tx.clinicalOrder.findUnique({ where: { id: orderId } });
    await this.outbox.enqueue(
      user.organizationId!,
      "LabOrderCreated",
      { orderId, orderNumber: order?.orderNumber, patientId: order?.patientId },
      tx,
    );
  }
}
