import { Injectable } from "@nestjs/common";
import { OrderType } from "@prisma/client";
import { OrderHandler } from "./order-handler";

@Injectable()
export class OrderHandlerRegistry {
  private handlers = new Map<OrderType, OrderHandler>();

  register(handler: OrderHandler) {
    this.handlers.set(handler.orderType, handler);
  }

  get(type: OrderType) {
    return this.handlers.get(type);
  }
}
