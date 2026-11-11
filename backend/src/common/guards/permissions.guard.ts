import { CanActivate, ExecutionContext, ForbiddenException, Injectable } from "@nestjs/common";
import { Reflector } from "@nestjs/core";
import { PERMISSION_KEY, REQUIRE_ANY_PERMISSION_KEY } from "../decorators/require-permission.decorator";
import { isSuperAdminUser } from "../auth/effective-permissions";

@Injectable()
export class PermissionsGuard implements CanActivate {
  constructor(private readonly reflector: Reflector) {}

  canActivate(context: ExecutionContext): boolean {
    const requiredPermissions = this.reflector.getAllAndOverride<string[]>(
      PERMISSION_KEY,
      [context.getHandler(), context.getClass()],
    );

    const anyPermissions = this.reflector.getAllAndOverride<string[]>(
      REQUIRE_ANY_PERMISSION_KEY,
      [context.getHandler(), context.getClass()],
    );

    if (
      (!requiredPermissions || requiredPermissions.length === 0) &&
      (!anyPermissions || anyPermissions.length === 0)
    ) {
      return true;
    }

    const { user } = context.switchToHttp().getRequest();

    if (!user) {
      throw new ForbiddenException("Access denied. Authentication required.");
    }

    // Privileged Super Admin identities bypass ordinary permission checks.
    if (user.role === "Super Admin" || isSuperAdminUser(user)) {
      return true;
    }

    const userPermissions: string[] = user.permissions || [];

    // All required permissions must be satisfied
    if (requiredPermissions && requiredPermissions.length > 0) {
      const hasAll = requiredPermissions.every((perm) => userPermissions.includes(perm));
      if (!hasAll) {
        throw new ForbiddenException(
          `Access denied. Required permission: ${requiredPermissions.join(", ")}`,
        );
      }
    }

    // At least one of the anyPermissions must be satisfied
    if (anyPermissions && anyPermissions.length > 0) {
      const hasAny = anyPermissions.some((perm) => userPermissions.includes(perm));
      if (!hasAny) {
        throw new ForbiddenException(
          `Access denied. Requires one of: ${anyPermissions.join(", ")}`,
        );
      }
    }

    return true;
  }
}
