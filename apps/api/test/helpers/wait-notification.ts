import { INestApplication } from "@nestjs/common";
import { PrismaClient } from "@prisma/client";
import { NotificationsService } from "../../src/notifications/notifications.service";

/** Drain the outbox until a matching notification appears (or attempts exhausted). */
export async function waitForNotification(
  app: INestApplication,
  prisma: PrismaClient,
  where: {
    userId?: string;
    eventType: string;
    entityId?: string;
  },
  attempts = 15,
) {
  const notifications = app.get(NotificationsService);
  for (let i = 0; i < attempts; i++) {
    await notifications.processOutbox();
    const rows = await prisma.notification.findMany({
      where: {
        eventType: where.eventType,
        ...(where.userId ? { userId: where.userId } : {}),
        ...(where.entityId ? { entityId: where.entityId } : {}),
      },
      orderBy: { createdAt: "desc" },
    });
    if (rows.length) return rows;
  }
  return [] as Awaited<ReturnType<typeof prisma.notification.findMany>>;
}
