import { Module } from "@nestjs/common";
import { ClinicalOrdersModule } from "../clinical-orders/clinical-orders.module";
import { LabOrderHandler } from "./lab-order.handler";
import { LaboratoryController } from "./laboratory.controller";
import { LaboratoryService } from "./laboratory.service";

@Module({
  imports: [ClinicalOrdersModule],
  controllers: [LaboratoryController],
  providers: [LabOrderHandler, LaboratoryService],
})
export class LaboratoryModule {}
