import { Injectable, Logger, OnModuleDestroy, OnModuleInit } from "@nestjs/common";
import { PrismaService } from "../common/prisma/prisma.service";
import { AuthUser } from "../common/auth/auth-user";

/** Soft retry ceiling using existing OutboxEvent.attempts — no schema change. */
const MAX_ATTEMPTS = 5;

@Injectable()
export class NotificationsService implements OnModuleInit, OnModuleDestroy {
  private readonly log = new Logger(NotificationsService.name);
  private timer?: NodeJS.Timeout;
  private draining = false;

  constructor(private readonly prisma: PrismaService) {}

  onModuleInit() {
    // Tests drain the outbox explicitly; skip the poller so Jest can exit without forceExit.
    if (process.env.NODE_ENV === "test" || process.env.DISABLE_OUTBOX_POLLER === "true") {
      return;
    }
    this.timer = setInterval(() => {
      this.processOutbox().catch((err) => this.log.error(err));
    }, 2000);
  }

  onModuleDestroy() {
    if (this.timer) {
      clearInterval(this.timer);
      this.timer = undefined;
    }
  }

  list(user: AuthUser) {
    return this.prisma.notification.findMany({
      where: { userId: user.id, organizationId: user.organizationId! },
      orderBy: { createdAt: "desc" },
      take: 50,
    });
  }

  unreadCount(user: AuthUser) {
    return this.prisma.notification.count({
      where: { userId: user.id, organizationId: user.organizationId!, readAt: null },
    });
  }

  async markRead(user: AuthUser, id: string) {
    return this.prisma.notification.updateMany({
      where: { id, userId: user.id, organizationId: user.organizationId! },
      data: { readAt: new Date() },
    });
  }

  /**
   * Drain PENDING outbox rows and retry FAILED rows under the attempt ceiling.
   * Exhausted failures remain FAILED (auditable) — never deleted silently.
   * Serialized so interval + manual drains cannot double-create notifications.
   */
  async processOutbox() {
    if (this.draining) return;
    this.draining = true;
    try {
      const events = await this.prisma.outboxEvent.findMany({
        where: {
          OR: [{ status: "PENDING" }, { status: "FAILED", attempts: { lt: MAX_ATTEMPTS } }],
        },
        take: 20,
        orderBy: { createdAt: "asc" },
      });
      for (const event of events) {
        try {
          await this.dispatch(event.eventType, event.payload as Record<string, unknown>, event.organizationId);
          await this.prisma.outboxEvent.update({
            where: { id: event.id },
            data: { status: "PROCESSED", processedAt: new Date() },
          });
        } catch (err) {
          const nextAttempts = event.attempts + 1;
          await this.prisma.outboxEvent.update({
            where: { id: event.id },
            data: { status: "FAILED", attempts: nextAttempts },
          });
          this.log.error(
            { eventId: event.id, eventType: event.eventType, attempts: nextAttempts, err: String(err) },
            nextAttempts >= MAX_ATTEMPTS
              ? "Outbox event exhausted retries — left FAILED for inspection"
              : "Outbox event failed — will retry",
          );
        }
      }
    } finally {
      this.draining = false;
    }
  }

  private async dispatch(type: string, payload: Record<string, unknown>, orgId: string) {
    const roleTargets: Record<string, string[]> = {
      LabOrderCreated: ["LAB_TECH"],
      PharmacyOrderCreated: ["PHARMACIST"],
      NursingOrderCreated: ["NURSE"],
      RadiologyOrderCreated: ["RADIOLOGY_TECH"],
      ReferralCreated: ["REFERRAL_COORDINATOR"],
    };
    if (roleTargets[type]) {
      await this.notifyRoles(orgId, roleTargets[type], type, payload);
    }
    if (type === "ReferralCreated") {
      const targetDoctorId = payload.targetDoctorId as string | undefined;
      if (targetDoctorId) {
        await this.notifyUser(orgId, targetDoctorId, "ReferralReceived", payload);
      }
    }
    if (type === "ReferralStatusUpdated") {
      const orderingDoctorId = payload.orderingDoctorId as string | undefined;
      if (orderingDoctorId) {
        await this.notifyUser(orgId, orderingDoctorId, type, payload);
      }
    }
    if (
      [
        "LabResultVerified",
        "CriticalResultAvailable",
        "PrescriptionDispensed",
        "PrescriptionPartiallyDispensed",
        "NursingProcedureCompleted",
        "RadiologyOrderCompleted",
      ].includes(type)
    ) {
      const doctorId = payload.doctorId as string | undefined;
      if (doctorId) {
        await this.notifyUser(orgId, doctorId, type, payload);
      }
    }
    if (
      ["AppointmentCreated", "AppointmentArrived", "AppointmentCancelled", "AppointmentNoShow"].includes(type)
    ) {
      const doctorId = payload.doctorId as string | undefined;
      if (doctorId) {
        await this.notifyUser(orgId, doctorId, type, payload);
      }
    }
  }

  private copy(type: string) {
    const map: Record<string, { titleAr: string; titleEn: string; bodyAr: string; bodyEn: string }> = {
      LabOrderCreated: {
        titleAr: "طلب مختبر جديد",
        titleEn: "New laboratory order",
        bodyAr: "يوجد طلب مختبر بانتظار المعالجة",
        bodyEn: "A laboratory order is waiting in the queue",
      },
      PharmacyOrderCreated: {
        titleAr: "وصفة جديدة",
        titleEn: "New prescription",
        bodyAr: "وصفة بانتظار الصرف",
        bodyEn: "A prescription is waiting in pharmacy",
      },
      NursingOrderCreated: {
        titleAr: "طلب تمريض جديد",
        titleEn: "New nursing order",
        bodyAr: "إجراء تمريضي بانتظار التنفيذ",
        bodyEn: "A nursing procedure is waiting",
      },
      LabResultVerified: {
        titleAr: "نتيجة مختبر جاهزة",
        titleEn: "Lab result verified",
        bodyAr: "تم اعتماد نتيجة المختبر وهي متاحة في الملف",
        bodyEn: "A lab result is verified and available on the chart",
      },
      CriticalResultAvailable: {
        titleAr: "نتيجة حرجة",
        titleEn: "Critical result available",
        bodyAr: "نتيجة مختبر حرجة تحتاج مراجعة فورية",
        bodyEn: "A critical laboratory result requires immediate review",
      },
      PrescriptionDispensed: {
        titleAr: "تم صرف الوصفة",
        titleEn: "Prescription dispensed",
        bodyAr: "تم صرف الوصفة من الصيدلية",
        bodyEn: "The prescription has been dispensed",
      },
      PrescriptionPartiallyDispensed: {
        titleAr: "صرف جزئي للوصفة",
        titleEn: "Prescription partially dispensed",
        bodyAr: "تم صرف جزء من الوصفة من الصيدلية",
        bodyEn: "Part of the prescription has been dispensed",
      },
      NursingProcedureCompleted: {
        titleAr: "اكتمل إجراء التمريض",
        titleEn: "Nursing procedure completed",
        bodyAr: "تم تنفيذ الطلب التمريضي",
        bodyEn: "The nursing order has been completed",
      },
      RadiologyOrderCompleted: {
        titleAr: "اكتمل طلب الأشعة",
        titleEn: "Radiology order completed",
        bodyAr: "تم إكمال طلب الأشعة وهو متاح في الملف",
        bodyEn: "The radiology order has been completed and is available on the chart",
      },
      RadiologyOrderCreated: {
        titleAr: "طلب أشعة جديد",
        titleEn: "New radiology order",
        bodyAr: "طلب أشعة بانتظار المعالجة",
        bodyEn: "A radiology order is waiting",
      },
      ReferralCreated: {
        titleAr: "إحالة جديدة",
        titleEn: "New referral",
        bodyAr: "إحالة سريرية بانتظار المراجعة",
        bodyEn: "A clinical referral is waiting for review",
      },
      ReferralReceived: {
        titleAr: "إحالة واردة",
        titleEn: "Incoming referral",
        bodyAr: "تمت إحالة مريض إليك",
        bodyEn: "A patient has been referred to you",
      },
      ReferralStatusUpdated: {
        titleAr: "تحديث الإحالة",
        titleEn: "Referral status updated",
        bodyAr: "تم تحديث حالة الإحالة",
        bodyEn: "Referral status has been updated",
      },
      AppointmentCreated: {
        titleAr: "موعد جديد",
        titleEn: "New appointment",
        bodyAr: "تم حجز موعد في جدولك",
        bodyEn: "An appointment was booked on your schedule",
      },
      AppointmentArrived: {
        titleAr: "وصول مريض",
        titleEn: "Patient arrived",
        bodyAr: "وصل مريض لموعده وهو بانتظار الكشف",
        bodyEn: "A patient has arrived and is waiting",
      },
      AppointmentCancelled: {
        titleAr: "إلغاء موعد",
        titleEn: "Appointment cancelled",
        bodyAr: "تم إلغاء أحد مواعيدك",
        bodyEn: "One of your appointments was cancelled",
      },
      AppointmentNoShow: {
        titleAr: "عدم حضور",
        titleEn: "Appointment no-show",
        bodyAr: "تم تسجيل عدم حضور لموعد",
        bodyEn: "An appointment was marked as no-show",
      },
    };
    return (
      map[type] ?? {
        titleAr: "تنبيه",
        titleEn: "Notification",
        bodyAr: type,
        bodyEn: type,
      }
    );
  }

  private entityMeta(type: string, payload: Record<string, unknown>) {
    if (typeof payload.appointmentId === "string") {
      return { entityType: "Appointment", entityId: payload.appointmentId };
    }
    if (typeof payload.orderId === "string") {
      return { entityType: "ClinicalOrder", entityId: payload.orderId };
    }
    return { entityType: "ClinicalOrder" as string | undefined, entityId: undefined as string | undefined };
  }

  private async notifyRoles(orgId: string, roleKeys: string[], type: string, payload: Record<string, unknown>) {
    const users = await this.prisma.user.findMany({
      where: { organizationId: orgId, isActive: true, userRoles: { some: { role: { key: { in: roleKeys } } } } },
      select: { id: true },
    });
    if (!users.length) return;
    const c = this.copy(type);
    const meta = this.entityMeta(type, payload);
    for (const u of users) {
      await this.createOnce(orgId, u.id, type, meta, c);
    }
  }

  private async notifyUser(orgId: string, userId: string, type: string, payload: Record<string, unknown>) {
    const belongs = await this.prisma.user.findFirst({
      where: { id: userId, organizationId: orgId, isActive: true },
      select: { id: true },
    });
    if (!belongs) return;
    const c = this.copy(type);
    const meta = this.entityMeta(type, payload);
    await this.createOnce(orgId, userId, type, meta, c);
  }

  /** Notification-level dedupe on (user, eventType, entityId) when entityId is present. */
  private async createOnce(
    orgId: string,
    userId: string,
    type: string,
    meta: { entityType?: string; entityId?: string },
    c: { titleAr: string; titleEn: string; bodyAr: string; bodyEn: string },
  ) {
    if (meta.entityId) {
      const existing = await this.prisma.notification.findFirst({
        where: {
          organizationId: orgId,
          userId,
          eventType: type,
          entityId: meta.entityId,
        },
        select: { id: true },
      });
      if (existing) return;
    }
    await this.prisma.notification.create({
      data: {
        organizationId: orgId,
        userId,
        eventType: type,
        entityType: meta.entityType,
        entityId: meta.entityId,
        ...c,
      },
    });
  }
}
