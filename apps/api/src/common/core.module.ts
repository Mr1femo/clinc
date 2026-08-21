import { Global, Module } from "@nestjs/common";
import { JwtModule } from "@nestjs/jwt";
import { NumberingService } from "./numbering/numbering.service";
import { AuditService } from "./outbox/audit.service";
import { OutboxService } from "./outbox/outbox.service";
import { TimelineService } from "../timeline/timeline.service";
import { PatientAccessPolicy } from "../access/patient-access.policy";
import { AuthGuard } from "./guards/auth.guard";
import { PermissionsGuard } from "./guards/permissions.guard";

@Global()
@Module({
  imports: [
    JwtModule.register({
      secret: process.env.JWT_ACCESS_SECRET ?? "change-me-access-secret",
    }),
  ],
  providers: [
    NumberingService,
    AuditService,
    OutboxService,
    TimelineService,
    PatientAccessPolicy,
    AuthGuard,
    PermissionsGuard,
  ],
  exports: [
    JwtModule,
    NumberingService,
    AuditService,
    OutboxService,
    TimelineService,
    PatientAccessPolicy,
    AuthGuard,
    PermissionsGuard,
  ],
})
export class CoreModule {}
