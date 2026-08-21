import { Injectable, OnModuleInit } from "@nestjs/common";
import { OrderType, Prisma } from "@prisma/client";
import { CreateOrderInput, OrderHandler } from "../clinical-orders/order-handler";
import { OrderHandlerRegistry } from "../clinical-orders/order-handler.registry";
import { AuthUser } from "../common/auth/auth-user";

@Injectable()
export class OtherOrderHandler implements OrderHandler, OnModuleInit {
  orderType: OrderType = "OTHER";
  departmentType = "ADMIN" as const;
  prefix = "ORD";
  sequenceKind = "ORD";

  constructor(private readonly registry: OrderHandlerRegistry) {}

  onModuleInit() {
    this.registry.register(this);
  }

  async onCreated(_tx: Prisma.TransactionClient, _orderId: string, _input: CreateOrderInput, _user: AuthUser) {}
}
