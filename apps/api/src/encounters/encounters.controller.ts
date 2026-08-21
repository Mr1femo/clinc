import { Body, Controller, Get, Param, Patch, Post, Query } from "@nestjs/common";
import { EncountersService } from "./encounters.service";
import { RequirePermissions } from "../common/decorators/permissions.decorator";
import { PERMISSIONS } from "@mcos/shared";
import { CurrentUser } from "../common/decorators/current-user.decorator";
import { AuthUser } from "../common/auth/auth-user";
import {
  CreateEncounterDto,
  DiagnosisDto,
  ListEncountersQueryDto,
  NoteDto,
  PlanDto,
  RecordVitalsDto,
  SymptomDto,
  UpdateDiagnosisDto,
  UpdateEncounterDto,
  UpdateNoteDto,
  UpdatePlanDto,
  UpdateSymptomDto,
} from "./encounters.dto";

@Controller("encounters")
export class EncountersController {
  constructor(private readonly encounters: EncountersService) {}

  @Get()
  @RequirePermissions(PERMISSIONS.ENCOUNTER_READ)
  list(@CurrentUser() user: AuthUser, @Query() query: ListEncountersQueryDto) {
    return this.encounters.list(user, query);
  }

  @Post()
  @RequirePermissions(PERMISSIONS.ENCOUNTER_MANAGE)
  create(@CurrentUser() user: AuthUser, @Body() dto: CreateEncounterDto) {
    return this.encounters.create(user, dto);
  }

  @Get(":id")
  @RequirePermissions(PERMISSIONS.ENCOUNTER_READ)
  get(@CurrentUser() user: AuthUser, @Param("id") id: string) {
    return this.encounters.get(user, id);
  }

  @Patch(":id")
  @RequirePermissions(PERMISSIONS.ENCOUNTER_MANAGE)
  update(@CurrentUser() user: AuthUser, @Param("id") id: string, @Body() dto: UpdateEncounterDto) {
    return this.encounters.update(user, id, dto);
  }

  @Post(":id/notes")
  @RequirePermissions(PERMISSIONS.CLINICAL_NOTE_WRITE)
  addNote(@CurrentUser() user: AuthUser, @Param("id") id: string, @Body() dto: NoteDto) {
    return this.encounters.addNote(user, id, dto);
  }

  @Patch(":id/notes/:noteId")
  @RequirePermissions(PERMISSIONS.CLINICAL_NOTE_WRITE)
  updateNote(
    @CurrentUser() user: AuthUser,
    @Param("id") id: string,
    @Param("noteId") noteId: string,
    @Body() dto: UpdateNoteDto,
  ) {
    return this.encounters.updateNote(user, id, noteId, dto);
  }

  @Post(":id/diagnoses")
  @RequirePermissions(PERMISSIONS.DIAGNOSIS_WRITE)
  addDiagnosis(@CurrentUser() user: AuthUser, @Param("id") id: string, @Body() dto: DiagnosisDto) {
    return this.encounters.addDiagnosis(user, id, dto);
  }

  @Patch(":id/diagnoses/:diagnosisId")
  @RequirePermissions(PERMISSIONS.DIAGNOSIS_WRITE)
  updateDiagnosis(
    @CurrentUser() user: AuthUser,
    @Param("id") id: string,
    @Param("diagnosisId") diagnosisId: string,
    @Body() dto: UpdateDiagnosisDto,
  ) {
    return this.encounters.updateDiagnosis(user, id, diagnosisId, dto);
  }

  @Post(":id/symptoms")
  @RequirePermissions(PERMISSIONS.CLINICAL_NOTE_WRITE)
  addSymptom(@CurrentUser() user: AuthUser, @Param("id") id: string, @Body() dto: SymptomDto) {
    return this.encounters.addSymptom(user, id, dto);
  }

  @Patch(":id/symptoms/:symptomId")
  @RequirePermissions(PERMISSIONS.CLINICAL_NOTE_WRITE)
  updateSymptom(
    @CurrentUser() user: AuthUser,
    @Param("id") id: string,
    @Param("symptomId") symptomId: string,
    @Body() dto: UpdateSymptomDto,
  ) {
    return this.encounters.updateSymptom(user, id, symptomId, dto);
  }

  @Post(":id/treatment-plans")
  @RequirePermissions(PERMISSIONS.CLINICAL_NOTE_WRITE)
  addPlan(@CurrentUser() user: AuthUser, @Param("id") id: string, @Body() dto: PlanDto) {
    return this.encounters.addPlan(user, id, dto);
  }

  @Patch(":id/treatment-plans/:planId")
  @RequirePermissions(PERMISSIONS.CLINICAL_NOTE_WRITE)
  updatePlan(
    @CurrentUser() user: AuthUser,
    @Param("id") id: string,
    @Param("planId") planId: string,
    @Body() dto: UpdatePlanDto,
  ) {
    return this.encounters.updatePlan(user, id, planId, dto);
  }

  @Post(":id/vitals")
  @RequirePermissions(PERMISSIONS.VITALS_WRITE)
  recordVitals(@CurrentUser() user: AuthUser, @Param("id") id: string, @Body() dto: RecordVitalsDto) {
    return this.encounters.recordVitals(user, id, dto);
  }

  @Post(":id/close")
  @RequirePermissions(PERMISSIONS.ENCOUNTER_MANAGE)
  close(@CurrentUser() user: AuthUser, @Param("id") id: string) {
    return this.encounters.close(user, id);
  }

  @Post(":id/cancel")
  @RequirePermissions(PERMISSIONS.ENCOUNTER_MANAGE)
  cancel(@CurrentUser() user: AuthUser, @Param("id") id: string) {
    return this.encounters.cancel(user, id);
  }
}
