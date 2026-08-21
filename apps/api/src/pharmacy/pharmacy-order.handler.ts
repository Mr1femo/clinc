import { Injectable, OnModuleInit } from "@nestjs/common";
import { OrderType, Prisma } from "@prisma/client";
import { CreateOrderInput, OrderHandler } from "../clinical-orders/order-handler";
import { OrderHandlerRegistry } from "../clinical-orders/order-handler.registry";
import { OutboxService } from "../common/outbox/outbox.service";
import { AuthUser } from "../common/auth/auth-user";

@Injectable()
export class PharmacyOrderHandler implements OrderHandler, OnModuleInit {
  orderType: OrderType = "PHARMACY";
  departmentType = "PHARMACY" as const;
  prefix = "RX";
  sequenceKind = "RX";

  constructor(
    private readonly registry: OrderHandlerRegistry,
    private readonly outbox: OutboxService,
  ) {}

  onModuleInit() {
    this.registry.register(this);
  }

  async onCreated(tx: Prisma.TransactionClient, orderId: string, _input: CreateOrderInput, user: AuthUser) {
    const order = await tx.clinicalOrder.findUnique({
      where: { id: orderId },
      include: { items: true },
    });
    if (!order) return;
    await tx.pharmacyOrder.create({
      data: {
        organizationId: order.organizationId,
        clinicalOrderId: orderId,
        substate: "PENDING_PHARMACY",
        items: {
          create: order.items.map((item) => {
            const metadata = (item.metadata ?? {}) as Record<string, unknown>;
            return {
              orderItemId: item.id,
              medicationId: item.medicationId,
              medicationName: item.nameEn,
              dosage: String(metadata.dosage ?? ""),
              frequency: String(metadata.frequency ?? ""),
              duration: String(metadata.duration ?? ""),
              quantity: Math.max(1, Math.round(Number(item.quantity) || 1)),
              instructions: item.instructions ?? undefined,
            };
          }),
        },
      },
    });
    await this.outbox.enqueue(
      user.organizationId!,
      "PharmacyOrderCreated",
      { orderId, orderNumber: order.orderNumber, patientId: order.patientId },
      tx,
    );
  }
}
