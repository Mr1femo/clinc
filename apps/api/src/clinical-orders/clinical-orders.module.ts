import { Module } from "@nestjs/common";
import { ClinicalOrdersController } from "./clinical-orders.controller";
import { ClinicalOrdersService } from "./clinical-orders.service";
import { OrderHandlerRegistry } from "./order-handler.registry";
import { OtherOrderHandler } from "./generic-order.handler";

@Module({
  controllers: [ClinicalOrdersController],
  providers: [ClinicalOrdersService, OrderHandlerRegistry, OtherOrderHandler],
  exports: [ClinicalOrdersService, OrderHandlerRegistry],
})
export class ClinicalOrdersModule {}
