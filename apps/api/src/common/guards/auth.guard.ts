import { CanActivate, ExecutionContext, Injectable, UnauthorizedException } from "@nestjs/common";
import { Reflector } from "@nestjs/core";
import { JwtService } from "@nestjs/jwt";
import { PrismaService } from "../prisma/prisma.service";
import { IS_PUBLIC_KEY } from "../decorators/permissions.decorator";
import { AuthUser } from "../auth/auth-user";

@Injectable()
export class AuthGuard implements CanActivate {
  constructor(
    private readonly jwt: JwtService,
    private readonly prisma: PrismaService,
    private readonly reflector: Reflector,
  ) {}

  async canActivate(context: ExecutionContext) {
    const isPublic = this.reflector.getAllAndOverride<boolean>(IS_PUBLIC_KEY, [
      context.getHandler(),
      context.getClass(),
    ]);
    if (isPublic) return true;

    const request = context.switchToHttp().getRequest();
    const header = request.headers.authorization as string | undefined;
    const token = header?.startsWith("Bearer ") ? header.slice(7) : undefined;
    if (!token) throw new UnauthorizedException("Missing access token");

    try {
      const payload = await this.jwt.verifyAsync(token, {
        secret: process.env.JWT_ACCESS_SECRET ?? "change-me-access-secret",
      });
      const user = await this.prisma.user.findUnique({
        where: { id: payload.sub },
        include: {
          userRoles: { include: { role: { include: { permissions: { include: { permission: true } } } } } },
          userDepartments: true,
        },
      });
      if (!user || !user.isActive) throw new UnauthorizedException();

      const roles = [...new Set(user.userRoles.map((ur) => ur.role.key))];
      const permissions = [
        ...new Set(
          user.userRoles.flatMap((ur) => ur.role.permissions.map((rp) => rp.permission.key)),
        ),
      ];
      const authUser: AuthUser = {
        id: user.id,
        email: user.email,
        organizationId: user.organizationId,
        fullNameAr: user.fullNameAr,
        fullNameEn: user.fullNameEn,
        roles,
        permissions,
        departmentIds: user.userDepartments.map((d) => d.departmentId),
        homeClinicId: user.homeClinicId,
      };
      request.user = authUser;
      return true;
    } catch {
      throw new UnauthorizedException("Invalid or expired token");
    }
  }
}
