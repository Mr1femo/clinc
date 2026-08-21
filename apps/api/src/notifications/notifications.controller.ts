import { Controller, Get, Param, Post } from "@nestjs/common";
import { NotificationsService } from "./notifications.service";
import { CurrentUser } from "../common/decorators/current-user.decorator";
import { AuthUser } from "../common/auth/auth-user";
import { RequirePermissions } from "../common/decorators/permissions.decorator";
import { PERMISSIONS } from "@mcos/shared";

@Controller("notifications")
export class NotificationsController {
  constructor(private readonly notifications: NotificationsService) {}

  @Get()
  @RequirePermissions(PERMISSIONS.NOTIFICATION_READ)
  list(@CurrentUser() user: AuthUser) {
    return this.notifications.list(user);
  }

  @Get("unread-count")
  @RequirePermissions(PERMISSIONS.NOTIFICATION_READ)
  unread(@CurrentUser() user: AuthUser) {
    return this.notifications.unreadCount(user).then((count) => ({ count }));
  }

  @Post(":id/read")
  @RequirePermissions(PERMISSIONS.NOTIFICATION_READ)
  read(@CurrentUser() user: AuthUser, @Param("id") id: string) {
    return this.notifications.markRead(user, id);
  }
}
