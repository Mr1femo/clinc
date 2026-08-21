import { Module } from "@nestjs/common";
import { EncountersController } from "./encounters.controller";
import { EncountersService } from "./encounters.service";
import { SchedulingModule } from "../scheduling/scheduling.module";

@Module({
  imports: [SchedulingModule],
  controllers: [EncountersController],
  providers: [EncountersService],
})
export class EncountersModule {}
