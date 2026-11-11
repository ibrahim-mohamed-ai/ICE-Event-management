import { PrismaService } from "../../database/prisma.service";

const DEFAULT_SEEDED_ACCOUNT_EMAIL = "ibramoha156@gmail.com";

export interface PermissionBearingUser {
  id?: string;
  name?: string;
  username?: string;
  email: string;
  roleId?: string | null;
  role?: {
    name?: string;
    permissions?: Array<{
      permission: { name: string };
    }>;
  } | null;
}

/**
 * Identify if an account is a Super Admin through role, display name, username, or seed email.
 */
export function isSuperAdminUser(user: any): boolean {
  if (!user) return false;
  const roleName = typeof user.role === "string" ? user.role : user.role?.name;
  if (roleName === "Super Admin" || roleName === "Admin") return true;

  const name = (user.name || "").trim().toLowerCase();
  if (name.includes("super admin") || name === "admin") return true;

  const username = (user.username || "").trim().toLowerCase();
  if (username === "superadmin" || username === "admin") return true;

  const email = (user.email || "").trim().toLowerCase();
  const configuredEmail = (
    process.env.SEED_ADMIN_EMAIL?.trim().toLowerCase() || DEFAULT_SEEDED_ACCOUNT_EMAIL
  ).toLowerCase();
  if (email && email === configuredEmail) return true;

  return false;
}

/**
 * The seed bootstrap account is privileged independently of its assigned role.
 * The server-side seed identity is the same email used by prisma/seed.ts.
 */
export function isSeededAccount(user: Pick<PermissionBearingUser, "email">): boolean {
  const configuredEmail =
    process.env.SEED_ADMIN_EMAIL?.trim().toLowerCase() || DEFAULT_SEEDED_ACCOUNT_EMAIL;
  return Boolean(configuredEmail) && user.email.trim().toLowerCase() === configuredEmail;
}

/**
 * Resolve effective permissions from the authoritative database source.
 * Super Admin and Seeded bootstrap accounts receive every currently defined permission.
 * All other accounts receive strictly the permissions configured on their assigned role,
 * guaranteeing complete permission independence without unintended inheritance.
 */
export async function resolveEffectivePermissions(
  prisma: Pick<PrismaService, "permission">,
  user: PermissionBearingUser,
): Promise<string[]> {
  if (isSuperAdminUser(user) || isSeededAccount(user)) {
    const permissions = await prisma.permission.findMany({
      select: { name: true },
      orderBy: { name: "asc" },
    });
    return permissions.map((permission) => permission.name);
  }

  const rolePerms = user.role?.permissions?.map((rolePermission) => rolePermission.permission.name) ?? [];
  return rolePerms;
}
