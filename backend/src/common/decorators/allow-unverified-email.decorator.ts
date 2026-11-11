import { SetMetadata } from "@nestjs/common";

export const ALLOW_UNVERIFIED_EMAIL_KEY = "allowUnverifiedEmail";

/**
 * Decorator to allow unverified authenticated users to access specific endpoints
 * (e.g. GET /auth/me, POST /auth/verify-email, POST /auth/resend-verification, POST /auth/logout).
 */
export const AllowUnverifiedEmail = () => SetMetadata(ALLOW_UNVERIFIED_EMAIL_KEY, true);
