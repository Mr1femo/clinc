import { Injectable, UnauthorizedException } from "@nestjs/common";
import { JwtService } from "@nestjs/jwt";
import * as bcrypt from "bcryptjs";
import { createHash, randomBytes } from "crypto";
import { Response } from "express";
import { PrismaService } from "../common/prisma/prisma.service";
import { LoginDto } from "./dto/identity.dto";
import { AuditService } from "../common/outbox/audit.service";

const REFRESH_COOKIE = "mcos_refresh";

@Injectable()
export class AuthService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly jwt: JwtService,
    private readonly audit: AuditService,
  ) {}

  async login(dto: LoginDto, res: Response, ip?: string, userAgent?: string) {
    const user = await this.prisma.user.findUnique({
      where: { email: dto.email.toLowerCase() },
      include: {
        userRoles: { include: { role: { include: { permissions: { include: { permission: true } } } } } },
        userDepartments: { include: { department: true } },
        homeClinic: true,
      },
    });
    if (!user || !user.isActive) throw new UnauthorizedException("Invalid credentials");
    const ok = await bcrypt.compare(dto.password, user.passwordHash);
    if (!ok) throw new UnauthorizedException("Invalid credentials");

    const accessToken = await this.signAccess(user.id, user.organizationId);
    const refresh = randomBytes(48).toString("hex");
    const refreshHash = createHash("sha256").update(refresh).digest("hex");
    await this.prisma.session.create({
      data: {
        userId: user.id,
        refreshTokenHash: refreshHash,
        expiresAt: new Date(Date.now() + 7 * 24 * 60 * 60 * 1000),
        ip,
        userAgent,
      },
    });
    this.setRefreshCookie(res, refresh);
    if (user.organizationId) {
      await this.audit.log({
        organizationId: user.organizationId,
        userId: user.id,
        action: "auth.login",
        entity: "User",
        entityId: user.id,
        ip,
      });
    }
    return { accessToken, user: this.publicUser(user) };
  }

  async refresh(refreshToken: string | undefined, res: Response) {
    if (!refreshToken) throw new UnauthorizedException("Missing refresh token");
    const hash = createHash("sha256").update(refreshToken).digest("hex");
    const session = await this.prisma.session.findFirst({
      where: { refreshTokenHash: hash, revokedAt: null, expiresAt: { gt: new Date() } },
      include: { user: true },
    });
    if (!session || !session.user.isActive) throw new UnauthorizedException("Invalid session");
    const accessToken = await this.signAccess(session.user.id, session.user.organizationId);
    const next = randomBytes(48).toString("hex");
    await this.prisma.session.update({
      where: { id: session.id },
      data: { refreshTokenHash: createHash("sha256").update(next).digest("hex") },
    });
    this.setRefreshCookie(res, next);
    return { accessToken };
  }

  async logout(refreshToken: string | undefined, res: Response) {
    if (refreshToken) {
      const hash = createHash("sha256").update(refreshToken).digest("hex");
      await this.prisma.session.updateMany({
        where: { refreshTokenHash: hash, revokedAt: null },
        data: { revokedAt: new Date() },
      });
    }
    res.clearCookie(REFRESH_COOKIE, { path: "/" });
    return { ok: true };
  }

  async me(userId: string) {
    const user = await this.prisma.user.findUnique({
      where: { id: userId },
      include: {
        userRoles: { include: { role: { include: { permissions: { include: { permission: true } } } } } },
        userDepartments: { include: { department: true } },
        homeClinic: true,
        organization: true,
      },
    });
    if (!user) throw new UnauthorizedException();
    return this.publicUser(user);
  }

  private async signAccess(userId: string, organizationId: string | null) {
    return this.jwt.signAsync(
      { sub: userId, orgId: organizationId },
      {
        secret: process.env.JWT_ACCESS_SECRET ?? "change-me-access-secret",
        expiresIn: "15m",
      },
    );
  }

  private setRefreshCookie(res: Response, token: string) {
    res.cookie(REFRESH_COOKIE, token, {
      httpOnly: true,
      secure: process.env.COOKIE_SECURE === "true",
      sameSite: "lax",
      path: "/",
      maxAge: 7 * 24 * 60 * 60 * 1000,
    });
  }

  private publicUser(user: any) {
    const roles = [...new Set(user.userRoles.map((ur: any) => ur.role.key))];
    const permissions = [
      ...new Set(
        user.userRoles.flatMap((ur: any) => ur.role.permissions.map((rp: any) => rp.permission.key)),
      ),
    ];
    return {
      id: user.id,
      email: user.email,
      organizationId: user.organizationId,
      organization: user.organization
        ? { id: user.organization.id, nameAr: user.organization.nameAr, nameEn: user.organization.nameEn }
        : null,
      fullNameAr: user.fullNameAr,
      fullNameEn: user.fullNameEn,
      phone: user.phone,
      homeClinic: user.homeClinic,
      departments: user.userDepartments?.map((d: any) => d.department) ?? [],
      roles,
      permissions,
    };
  }
}
