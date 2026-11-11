import { Request, Response, NextFunction } from "express";
import * as path from "path";
import { PrismaService } from "../../database/prisma.service";
import { resolveEffectivePermissions, isSuperAdminUser } from "../auth/effective-permissions";

export function normalizeSwaggerPath(rawUrl: string): string {
  let decoded = (rawUrl || "").split("?")[0];
  try {
    decoded = decodeURIComponent(decoded);
  } catch {}
  let norm = path.posix.normalize(decoded).toLowerCase().replace(/\/+$/, "") || "/";
  norm = norm.replace(/^\/api\/api\//, "/api/");
  return norm;
}

export function isSwaggerRoute(rawUrl: string): boolean {
  if (!rawUrl) return false;
  const normalized = normalizeSwaggerPath(rawUrl);
  return (
    normalized === "/api/docs" ||
    normalized.startsWith("/api/docs/") ||
    normalized === "/api/docs-json" ||
    normalized === "/api/docs-yaml" ||
    normalized.startsWith("/api/docs-json/") ||
    normalized.startsWith("/api/docs-yaml/")
  );
}

export function createSwaggerAuthMiddleware(prisma: PrismaService) {
  return async (req: Request, res: Response, next: NextFunction) => {
    const rawUrl = req.originalUrl || req.url;
    if (!isSwaggerRoute(rawUrl)) {
      return next();
    }

    const session = (req as any).session;
    const userId = session?.userId;
    const sessionVersion = session?.sessionVersion;

    if (!userId) {
      res.status(401).json({
        statusCode: 401,
        message: "Authentication required. Please log in.",
        error: "Unauthorized",
      });
      return;
    }

    try {
      const user = await prisma.user.findUnique({
        where: { id: userId, deletedAt: null },
        include: {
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
        session?.destroy?.(() => {});
        res.status(401).json({
          statusCode: 401,
          message: "User account is inactive or suspended.",
          error: "Unauthorized",
        });
        return;
      }

      const hasValidSessionVersion =
        typeof sessionVersion === "number" &&
        Number.isInteger(sessionVersion) &&
        sessionVersion === user.sessionVersion;

      if (!hasValidSessionVersion) {
        session?.destroy?.(() => {});
        res.status(401).json({
          statusCode: 401,
          message: "Your session is no longer valid. Please sign in again.",
          error: "Unauthorized",
        });
        return;
      }

      if (!user.emailVerifiedAt) {
        res.status(403).json({
          statusCode: 403,
          message: "Email verification required. Please verify your email to access this resource.",
          error: "Forbidden",
        });
        return;
      }

      const effectivePermissions = await resolveEffectivePermissions(prisma, user);
      const isSuper = isSuperAdminUser(user);

      const hasSwaggerPermission =
        isSuper ||
        effectivePermissions.includes("swagger.view") ||
        effectivePermissions.includes("*");

      if (!hasSwaggerPermission) {
        res.status(403).json({
          statusCode: 403,
          message: "Access denied. Required permission: swagger.view",
          error: "Forbidden",
        });
        return;
      }

      return next();
    } catch (err) {
      res.status(500).json({
        statusCode: 500,
        message: "Internal server error during authorization.",
        error: "Internal Server Error",
      });
      return;
    }
  };
}
