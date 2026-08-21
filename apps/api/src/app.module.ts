import { Module } from "@nestjs/common";
import { APP_GUARD } from "@nestjs/core";
import { ConfigModule } from "@nestjs/config";
import { PrismaModule } from "./common/prisma/prisma.module";
import { CoreModule } from "./common/core.module";
import { AuthGuard } from "./common/guards/auth.guard";
import { PermissionsGuard } from "./common/guards/permissions.guard";
import { IdentityModule } from "./identity/identity.module";
import { OrganizationModule } from "./organization/organization.module";
import { PatientsModule } from "./patients/patients.module";
import { SchedulingModule } from "./scheduling/scheduling.module";
import { EncountersModule } from "./encounters/encounters.module";
import { ClinicalOrdersModule } from "./clinical-orders/clinical-orders.module";
import { LaboratoryModule } from "./laboratory/laboratory.module";
import { PharmacyModule } from "./pharmacy/pharmacy.module";
import { NursingModule } from "./nursing/nursing.module";
import { RadiologyModule } from "./radiology/radiology.module";
import { ReferralModule } from "./referral/referral.module";
import { NotificationsModule } from "./notifications/notifications.module";
import { AuditModule } from "./audit/audit.module";
import { BillingModule } from "./billing/billing.module";
import { ReportsModule } from "./reports/reports.module";

@Module({
  imports: [
    ConfigModule.forRoot({ isGlobal: true, envFilePath: [".env", "../../.env"] }),
    PrismaModule,
    CoreModule,
    IdentityModule,
    OrganizationModule,
    PatientsModule,
    SchedulingModule,
    EncountersModule,
    ClinicalOrdersModule,
    LaboratoryModule,
    PharmacyModule,
    NursingModule,
    RadiologyModule,
    ReferralModule,
    NotificationsModule,
    AuditModule,
    BillingModule,
    ReportsModule,
  ],
  providers: [
    { provide: APP_GUARD, useClass: AuthGuard },
    { provide: APP_GUARD, useClass: PermissionsGuard },
  ],
})
export class AppModule {}
