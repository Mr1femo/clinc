import { Module } from "@nestjs/common";
import { ReportsController } from "./reports.controller";
import { ReportsService } from "./reports.service";
import { ReportsAggregateController } from "./reports-aggregate.controller";
import { ReportsAggregateService } from "./reports-aggregate.service";

@Module({
  controllers: [ReportsController, ReportsAggregateController],
  providers: [ReportsService, ReportsAggregateService],
})
export class ReportsModule {}
