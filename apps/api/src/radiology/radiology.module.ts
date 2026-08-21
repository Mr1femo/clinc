import { Module } from "@nestjs/common";
import { ClinicalOrdersModule } from "../clinical-orders/clinical-orders.module";
import { RadiologyOrderHandler } from "./radiology-order.handler";
import { RadiologyController } from "./radiology.controller";
import { RadiologyService } from "./radiology.service";

@Module({
  imports: [ClinicalOrdersModule],
  controllers: [RadiologyController],
  providers: [RadiologyOrderHandler, RadiologyService],
})
export class RadiologyModule {}
