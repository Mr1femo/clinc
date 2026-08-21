import { Module } from "@nestjs/common";
import { JwtModule } from "@nestjs/jwt";
import { AuthService } from "./auth.service";
import { AuthController } from "./auth.controller";
import { UsersService } from "./users.service";
import { UsersController } from "./users.controller";
import { RolesController } from "./roles.controller";

@Module({
  imports: [
    JwtModule.register({
      secret: process.env.JWT_ACCESS_SECRET ?? "change-me-access-secret",
      signOptions: { expiresIn: "15m" },
    }),
  ],
  controllers: [AuthController, UsersController, RolesController],
  providers: [AuthService, UsersService],
  exports: [AuthService, JwtModule],
})
export class IdentityModule {}
