import { Body, Controller, ForbiddenException, Get, HttpCode, HttpStatus, Post, Req, UnauthorizedException } from "@nestjs/common";
import { Public } from "../common/decorators/public.decorator";
import { PrismaService } from "../database/prisma.service";
import * as argon2 from "argon2";

@Controller("auth")
export class AuthController {
  constructor(private readonly prisma: PrismaService) {}

  @Public()
  @Post("login")
  @HttpCode(HttpStatus.OK)
  async login(@Body() body: { email?: string; password?: string }, @Req() request: any) {
    const email = String(body?.email || "").trim().toLowerCase();
    const password = String(body?.password || "");
    if (!email || !password) throw new UnauthorizedException("Email and password are required.");

    const user = await this.prisma.user.findFirst({
      where: { email, deletedAt: null },
      select: { id: true, name: true, username: true, email: true, passwordHash: true, emailVerifiedAt: true, sessionVersion: true, status: true, role: { select: { name: true } } },
    });
    if (!user || !(await argon2.verify(user.passwordHash, password))) {
      throw new UnauthorizedException("Invalid email or password.");
    }
    if (user.status !== "Active") throw new ForbiddenException("This account is inactive.");
    if (!user.emailVerifiedAt) throw new ForbiddenException("Verify this account's email before signing in.");

    await new Promise<void>((resolve, reject) => request.session.regenerate((error: Error | null) => error ? reject(error) : resolve()));
    request.session.userId = user.id;
    request.session.sessionVersion = user.sessionVersion;
    await new Promise<void>((resolve, reject) => request.session.save((error: Error | null) => error ? reject(error) : resolve()));

    return { data: { id: user.id, name: user.name, username: user.username, email: user.email, role: user.role?.name || null } };
  }

  @Get("me")
  async me(@Req() request: any) {
    return { data: request.user || null };
  }

  @Post("logout")
  @HttpCode(HttpStatus.OK)
  async logout(@Req() request: any) {
    await new Promise<void>((resolve, reject) => request.session.destroy((error: Error | null) => error ? reject(error) : resolve()));
    return { message: "Signed out successfully." };
  }
}
