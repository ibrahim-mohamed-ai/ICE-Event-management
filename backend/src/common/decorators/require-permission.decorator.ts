import { SetMetadata } from "@nestjs/common";

export const PERMISSION_KEY = "permissions";
export const RequirePermission = (...permissions: string[]) => SetMetadata(PERMISSION_KEY, permissions);

export const REQUIRE_ANY_PERMISSION_KEY = "any_permissions";
export const RequireAnyPermission = (...permissions: string[]) => SetMetadata(REQUIRE_ANY_PERMISSION_KEY, permissions);
