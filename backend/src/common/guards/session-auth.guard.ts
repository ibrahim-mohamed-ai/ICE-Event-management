import { CanActivate, ExecutionContext, ForbiddenException, Injectable, UnauthorizedException } from "@nestjs/common";
import { Reflector } from "@nestjs/core";
import { IS_PUBLIC_KEY } from "../decorators/public.decorator";
import { ALLOW_UNVERIFIED_EMAIL_KEY } from "../decorators/allow-unverified-email.decorator";
import { PrismaService } from "../../database/prisma.service";
import { resolveEffectivePermissions, isSuperAdminUser } from "../auth/effective-permissions";

@Injectable()
export class SessionAuthGuard implements CanActivate {
  constructor(
    private readonly reflector: Reflector,
    private readonly prisma: PrismaService,
  ) {}

  async canActivate(context: ExecutionContext): Promise<boolean> {
    const isPublic = this.reflector.getAllAndOverride<boolean>(IS_PUBLIC_KEY, [
      context.getHandler(),
      context.getClass(),
    ]);

    const request = context.switchToHttp().getRequest();
    const userId = request.session?.userId;

    if (isPublic) {
      if (userId) {
        try {
          const user = await this.prisma.user.findUnique({
            where: { id: userId, deletedAt: null },
            include: {
              level: true,
              role: {
                include: {
                  permissions: {
                    include: {
                      permission: true,
                    },
                  },
                },
              },
            },
          });
          const sessionVersion = request.session?.sessionVersion;
          const hasValidSessionVersion =
            typeof sessionVersion === "number" &&
            Number.isInteger(sessionVersion) &&
            sessionVersion === user.sessionVersion;

          if (
            user &&
            user.status !== "Suspended" &&
            user.status !== "Inactive" &&
            user.emailVerifiedAt &&
            hasValidSessionVersion
          ) {
            const permissionNames = await resolveEffectivePermissions(this.prisma, user);
            request.user = {
              id: user.id,
              name: user.name,
              username: user.username,
              email: user.email,
              pendingEmail: (user as any).pendingEmail ?? null,
              emailVerifiedAt: user.emailVerifiedAt,
              studentCode: user.studentCode,
              phone: user.phone,
              avatar: user.avatar,
              levelId: user.levelId,
              level: user.level?.name || null,
              role: user.role?.name || (isSuperAdminUser(user) ? "Super Admin" : null),
              roleId: user.roleId,
              communityMembershipStatus: user.communityMembershipStatus,
              status: user.status,
              permissions: permissionNames,
            };
          }
        } catch {
          // Ignore error for public routes
        }
      }
      return true;
    }

    if (!userId) {
      throw new UnauthorizedException("Authentication required. Please log in.");
    }

    const sessionVersion = request.session?.sessionVersion;

    const user = await this.prisma.user.findUnique({
      where: { id: userId, deletedAt: null },
      include: {
        level: true,
        role: {
          include: {
            permissions: {
              include: {
                permission: true,
              },
            },
          },
        },
      },
    });

    if (!user || user.status === "Suspended" || user.status === "Inactive") {
      request.session.destroy?.(() => {});
      throw new UnauthorizedException("User account is inactive or suspended.");
    }

    const hasValidSessionVersion =
      typeof sessionVersion === "number" &&
      Number.isInteger(sessionVersion) &&
      sessionVersion === user.sessionVersion;

    if (!hasValidSessionVersion) {
      request.session?.destroy?.(() => {});
      throw new UnauthorizedException("Your session is no longer valid. Please sign in again.");
    }

    const permissionNames = await resolveEffectivePermissions(this.prisma, user);
    const isSuper = isSuperAdminUser(user);
    const effectiveRole = user.role?.name || (isSuper ? "Super Admin" : null);

    if (isSuper && !user.roleId) {
      try {
        const saRole = await this.prisma.role.findFirst({ where: { name: "Super Admin" } });
        if (saRole) {
          await this.prisma.user.update({
            where: { id: user.id },
            data: { roleId: saRole.id },
          });
        }
      } catch {}
    }

    request.user = {
      id: user.id,
      name: user.name,
      username: user.username,
      email: user.email,
      pendingEmail: (user as any).pendingEmail ?? null,
      emailVerifiedAt: user.emailVerifiedAt,
      studentCode: user.studentCode,
      phone: user.phone,
      avatar: user.avatar,
      levelId: user.levelId,
      level: user.level?.name || null,
      role: effectiveRole,
      roleId: user.roleId,
      communityMembershipStatus: user.communityMembershipStatus,
      status: user.status,
      permissions: permissionNames,
    };

    const allowUnverified = this.reflector.getAllAndOverride<boolean>(ALLOW_UNVERIFIED_EMAIL_KEY, [
      context.getHandler(),
      context.getClass(),
    ]);

    if (!allowUnverified && !user.emailVerifiedAt) {
      throw new ForbiddenException("Email verification required. Please verify your email to access this resource.");
    }

    return true;
  }
}
