import { Injectable, Logger, OnModuleDestroy, OnModuleInit } from "@nestjs/common";
import { PrismaService } from "../common/prisma/prisma.service";
import { AuthUser } from "../common/auth/auth-user";

@Injectable()
export class NotificationsService implements OnModuleInit, OnModuleDestroy {
  private readonly log = new Logger(NotificationsService.name);
  private timer?: NodeJS.Timeout;

  constructor(private readonly prisma: PrismaService) {}

  onModuleInit() {
    this.timer = setInterval(() => {
      this.processOutbox().catch((err) => this.log.error(err));
    }, 2000);
  }

  onModuleDestroy() {
    if (this.timer) clearInterval(this.timer);
  }

  list(user: AuthUser) {
    return this.prisma.notification.findMany({
      where: { userId: user.id },
      orderBy: { createdAt: "desc" },
      take: 50,
    });
  }

  unreadCount(user: AuthUser) {
    return this.prisma.notification.count({ where: { userId: user.id, readAt: null } });
  }

  async markRead(user: AuthUser, id: string) {
    return this.prisma.notification.updateMany({
      where: { id, userId: user.id },
      data: { readAt: new Date() },
    });
  }

  async processOutbox() {
    const events = await this.prisma.outboxEvent.findMany({
      where: { status: "PENDING" },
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
        await this.prisma.outboxEvent.update({
          where: { id: event.id },
          data: { status: "FAILED", attempts: { increment: 1 } },
        });
        this.log.error(err);
      }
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
        "NursingProcedureCompleted",
        "RadiologyOrderCompleted",
      ].includes(type)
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
    };
    return map[type] ?? {
      titleAr: "تنبيه",
      titleEn: "Notification",
      bodyAr: type,
      bodyEn: type,
    };
  }

  private async notifyRoles(orgId: string, roleKeys: string[], type: string, payload: Record<string, unknown>) {
    const users = await this.prisma.user.findMany({
      where: { organizationId: orgId, isActive: true, userRoles: { some: { role: { key: { in: roleKeys } } } } },
    });
    const c = this.copy(type);
    if (!users.length) return;
    await this.prisma.notification.createMany({
      data: users.map((u) => ({
        organizationId: orgId,
        userId: u.id,
        eventType: type,
        entityType: "ClinicalOrder",
        entityId: (payload.orderId as string) ?? undefined,
        ...c,
      })),
    });
  }

  private async notifyUser(orgId: string, userId: string, type: string, payload: Record<string, unknown>) {
    const c = this.copy(type);
    await this.prisma.notification.create({
      data: {
        organizationId: orgId,
        userId,
        eventType: type,
        entityType: "ClinicalOrder",
        entityId: (payload.orderId as string) ?? undefined,
        ...c,
      },
    });
  }
}
