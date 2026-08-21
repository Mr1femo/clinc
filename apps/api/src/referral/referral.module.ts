import { Module } from "@nestjs/common";
import { ClinicalOrdersModule } from "../clinical-orders/clinical-orders.module";
import { ReferralOrderHandler } from "./referral-order.handler";
import { ReferralController } from "./referral.controller";
import { ReferralService } from "./referral.service";

@Module({
  imports: [ClinicalOrdersModule],
  controllers: [ReferralController],
  providers: [ReferralOrderHandler, ReferralService],
})
export class ReferralModule {}
