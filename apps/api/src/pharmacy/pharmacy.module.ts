import { Module } from "@nestjs/common";
import { ClinicalOrdersModule } from "../clinical-orders/clinical-orders.module";
import { PharmacyOrderHandler } from "./pharmacy-order.handler";
import { PharmacyController } from "./pharmacy.controller";
import { PharmacyService } from "./pharmacy.service";

@Module({
  imports: [ClinicalOrdersModule],
  controllers: [PharmacyController],
  providers: [PharmacyOrderHandler, PharmacyService],
})
export class PharmacyModule {}
