import {
  Body,
  Controller,
  Get,
  Param,
  Patch,
  Post,
  Query,
  UploadedFile,
  UseInterceptors,
} from "@nestjs/common";
import { FileInterceptor } from "@nestjs/platform-express";
import { DocumentCategory } from "@prisma/client";
import { PatientsService } from "./patients.service";
import { RequirePermissions } from "../common/decorators/permissions.decorator";
import { PERMISSIONS } from "@mcos/shared";
import { CurrentUser } from "../common/decorators/current-user.decorator";
import { AuthUser } from "../common/auth/auth-user";
import {
  AllergyDto,
  ConditionDto,
  CreatePatientDto,
  DuplicateCheckDto,
  HistoryDto,
  ListPatientsQueryDto,
  MedicationDto,
  PatientChartPageQueryDto,
  PreviousDoctorDto,
  UpdatePatientDto,
} from "./patients.dto";

@Controller("patients")
export class PatientsController {
  constructor(private readonly patients: PatientsService) {}

  @Get()
  @RequirePermissions(
    PERMISSIONS.PATIENT_READ,
    PERMISSIONS.PATIENT_READ_LIMITED,
    PERMISSIONS.PATIENT_MANAGE,
    PERMISSIONS.PATIENT_BILLING_READ,
  )
  list(@CurrentUser() user: AuthUser, @Query() query: ListPatientsQueryDto) {
    return this.patients.list(user, query);
  }

  @Post("duplicates")
  @RequirePermissions(PERMISSIONS.PATIENT_MANAGE, PERMISSIONS.PATIENT_READ)
  duplicates(@CurrentUser() user: AuthUser, @Body() dto: DuplicateCheckDto) {
    return this.patients.findDuplicates(user, dto);
  }

  @Post()
  @RequirePermissions(PERMISSIONS.PATIENT_MANAGE)
  create(@CurrentUser() user: AuthUser, @Body() dto: CreatePatientDto) {
    return this.patients.create(user, dto);
  }

  @Get(":id")
  @RequirePermissions(
    PERMISSIONS.PATIENT_READ,
    PERMISSIONS.PATIENT_READ_LIMITED,
    PERMISSIONS.PATIENT_MANAGE,
    PERMISSIONS.PATIENT_BILLING_READ,
  )
  get(@CurrentUser() user: AuthUser, @Param("id") id: string) {
    return this.patients.get(user, id);
  }

  @Patch(":id")
  @RequirePermissions(PERMISSIONS.PATIENT_MANAGE)
  update(@CurrentUser() user: AuthUser, @Param("id") id: string, @Body() dto: UpdatePatientDto) {
    return this.patients.update(user, id, dto);
  }

  @Post(":id/archive")
  @RequirePermissions(PERMISSIONS.PATIENT_MANAGE)
  archive(@CurrentUser() user: AuthUser, @Param("id") id: string) {
    return this.patients.archive(user, id);
  }

  @Post(":id/restore")
  @RequirePermissions(PERMISSIONS.PATIENT_MANAGE)
  restore(@CurrentUser() user: AuthUser, @Param("id") id: string) {
    return this.patients.restore(user, id);
  }

  @Get(":id/allergies")
  @RequirePermissions(PERMISSIONS.PATIENT_READ, PERMISSIONS.CLINICAL_NOTE_READ, PERMISSIONS.PATIENT_READ_LIMITED)
  listAllergies(@CurrentUser() user: AuthUser, @Param("id") id: string) {
    return this.patients.listAllergies(user, id);
  }

  @Post(":id/allergies")
  @RequirePermissions(PERMISSIONS.CLINICAL_NOTE_WRITE)
  addAllergy(@CurrentUser() user: AuthUser, @Param("id") id: string, @Body() dto: AllergyDto) {
    return this.patients.addAllergy(user, id, dto);
  }

  @Patch(":id/allergies/:allergyId")
  @RequirePermissions(PERMISSIONS.CLINICAL_NOTE_WRITE)
  updateAllergy(
    @CurrentUser() user: AuthUser,
    @Param("id") id: string,
    @Param("allergyId") allergyId: string,
    @Body() dto: AllergyDto,
  ) {
    return this.patients.updateAllergy(user, id, allergyId, dto);
  }

  @Post(":id/allergies/:allergyId/deactivate")
  @RequirePermissions(PERMISSIONS.CLINICAL_NOTE_WRITE)
  deactivateAllergy(
    @CurrentUser() user: AuthUser,
    @Param("id") id: string,
    @Param("allergyId") allergyId: string,
  ) {
    return this.patients.deactivateAllergy(user, id, allergyId);
  }

  @Get(":id/conditions")
  @RequirePermissions(PERMISSIONS.PATIENT_READ, PERMISSIONS.CLINICAL_NOTE_READ, PERMISSIONS.PATIENT_MANAGE)
  listConditions(@CurrentUser() user: AuthUser, @Param("id") id: string) {
    return this.patients.listConditions(user, id);
  }

  @Post(":id/conditions")
  @RequirePermissions(PERMISSIONS.CLINICAL_NOTE_WRITE, PERMISSIONS.PATIENT_MANAGE)
  addCondition(@CurrentUser() user: AuthUser, @Param("id") id: string, @Body() dto: ConditionDto) {
    return this.patients.addCondition(user, id, dto);
  }

  @Patch(":id/conditions/:conditionId")
  @RequirePermissions(PERMISSIONS.CLINICAL_NOTE_WRITE)
  updateCondition(
    @CurrentUser() user: AuthUser,
    @Param("id") id: string,
    @Param("conditionId") conditionId: string,
    @Body() dto: ConditionDto,
  ) {
    return this.patients.updateCondition(user, id, conditionId, dto);
  }

  @Post(":id/conditions/:conditionId/deactivate")
  @RequirePermissions(PERMISSIONS.CLINICAL_NOTE_WRITE)
  deactivateCondition(
    @CurrentUser() user: AuthUser,
    @Param("id") id: string,
    @Param("conditionId") conditionId: string,
  ) {
    return this.patients.deactivateCondition(user, id, conditionId);
  }

  @Get(":id/history")
  @RequirePermissions(PERMISSIONS.PATIENT_READ, PERMISSIONS.CLINICAL_NOTE_READ)
  listHistory(@CurrentUser() user: AuthUser, @Param("id") id: string) {
    return this.patients.listHistory(user, id);
  }

  @Post(":id/history")
  @RequirePermissions(PERMISSIONS.CLINICAL_NOTE_WRITE)
  addHistory(@CurrentUser() user: AuthUser, @Param("id") id: string, @Body() dto: HistoryDto) {
    return this.patients.addHistory(user, id, dto);
  }

  @Get(":id/timeline")
  @RequirePermissions(PERMISSIONS.PATIENT_READ, PERMISSIONS.CLINICAL_NOTE_READ, PERMISSIONS.PATIENT_MANAGE)
  timeline(
    @CurrentUser() user: AuthUser,
    @Param("id") id: string,
    @Query() query: PatientChartPageQueryDto,
  ) {
    return this.patients.getTimeline(user, id, query);
  }

  @Get(":id/chart/encounters")
  @RequirePermissions(
    PERMISSIONS.PATIENT_READ,
    PERMISSIONS.PATIENT_READ_LIMITED,
    PERMISSIONS.PATIENT_MANAGE,
    PERMISSIONS.CLINICAL_NOTE_READ,
  )
  chartEncounters(
    @CurrentUser() user: AuthUser,
    @Param("id") id: string,
    @Query() query: PatientChartPageQueryDto,
  ) {
    return this.patients.listChartEncounters(user, id, query);
  }

  @Get(":id/chart/orders")
  @RequirePermissions(PERMISSIONS.PATIENT_READ, PERMISSIONS.CLINICAL_NOTE_READ, PERMISSIONS.ORDER_READ)
  chartOrders(
    @CurrentUser() user: AuthUser,
    @Param("id") id: string,
    @Query() query: PatientChartPageQueryDto,
  ) {
    return this.patients.listChartOrders(user, id, query);
  }

  @Get(":id/chart/appointments")
  @RequirePermissions(
    PERMISSIONS.PATIENT_READ,
    PERMISSIONS.PATIENT_READ_LIMITED,
    PERMISSIONS.PATIENT_MANAGE,
    PERMISSIONS.APPOINTMENT_READ,
  )
  chartAppointments(
    @CurrentUser() user: AuthUser,
    @Param("id") id: string,
    @Query() query: PatientChartPageQueryDto,
  ) {
    return this.patients.listChartAppointments(user, id, query);
  }

  @Get(":id/chart/vitals")
  @RequirePermissions(PERMISSIONS.PATIENT_READ, PERMISSIONS.CLINICAL_NOTE_READ)
  chartVitals(
    @CurrentUser() user: AuthUser,
    @Param("id") id: string,
    @Query() query: PatientChartPageQueryDto,
  ) {
    return this.patients.listChartVitals(user, id, query);
  }

  @Get(":id/chart/lab-results")
  @RequirePermissions(PERMISSIONS.PATIENT_READ, PERMISSIONS.CLINICAL_NOTE_READ, PERMISSIONS.LAB_RESULT_READ)
  chartLabResults(
    @CurrentUser() user: AuthUser,
    @Param("id") id: string,
    @Query() query: PatientChartPageQueryDto,
  ) {
    return this.patients.listChartLabResults(user, id, query);
  }

  @Post(":id/previous-doctors")
  @RequirePermissions(PERMISSIONS.PATIENT_MANAGE)
  addPreviousDoctor(
    @CurrentUser() user: AuthUser,
    @Param("id") id: string,
    @Body() dto: PreviousDoctorDto,
  ) {
    return this.patients.addPreviousDoctor(user, id, dto);
  }

  @Post(":id/medications")
  @RequirePermissions(PERMISSIONS.CLINICAL_NOTE_WRITE)
  addMedication(@CurrentUser() user: AuthUser, @Param("id") id: string, @Body() dto: MedicationDto) {
    return this.patients.addMedication(user, id, dto);
  }

  @Post(":id/documents")
  @RequirePermissions(PERMISSIONS.CLINICAL_NOTE_WRITE, PERMISSIONS.PATIENT_MANAGE)
  @UseInterceptors(FileInterceptor("file", { limits: { fileSize: 10 * 1024 * 1024 } }))
  uploadDocument(
    @CurrentUser() user: AuthUser,
    @Param("id") id: string,
    @UploadedFile() file: { originalname: string; mimetype: string; buffer: Buffer; size: number },
    @Body("title") title?: string,
    @Body("category") category?: DocumentCategory,
  ) {
    return this.patients.uploadDocument(user, id, file, title, category);
  }

  @Get(":id/documents/:docId/file")
  @RequirePermissions(PERMISSIONS.PATIENT_READ, PERMISSIONS.CLINICAL_NOTE_READ)
  downloadDocument(@CurrentUser() user: AuthUser, @Param("id") id: string, @Param("docId") docId: string) {
    return this.patients.downloadDocument(user, id, docId);
  }
}
