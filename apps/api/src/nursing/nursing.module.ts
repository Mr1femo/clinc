import { Module } from "@nestjs/common";
import { ClinicalOrdersModule } from "../clinical-orders/clinical-orders.module";
import { NursingOrderHandler } from "./nursing-order.handler";
import { NursingController } from "./nursing.controller";
import { NursingService } from "./nursing.service";

@Module({
  imports: [ClinicalOrdersModule],
  controllers: [NursingController],
  providers: [NursingOrderHandler, NursingService],
})
export class NursingModule {}
