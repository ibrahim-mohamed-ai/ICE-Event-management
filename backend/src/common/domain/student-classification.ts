import { RoleCategory } from "@prisma/client";

export type RoleWithCategory = {
  role?: { category?: RoleCategory | null } | null;
  registrationAccountType?: string | null;
};

/**
 * Single authoritative runtime rule for student-only domain behavior.
 * A missing role/category is never guessed to be a student.
 */
export function isStudentUser(user: RoleWithCategory | null | undefined): boolean {
  return user?.role?.category === RoleCategory.STUDENT;
}

/** Prisma relation filter for student-only queries. */
export function studentUserWhere() {
  return { role: { category: RoleCategory.STUDENT } } as const;
}

/**
 * Student account classification used before a newly registered account receives a role.
 * Once an account has a role, the role category remains the authoritative runtime classification.
 */
export function isStudentAccount(user: RoleWithCategory | null | undefined): boolean {
  // Once an official role exists, its existing category remains authoritative.
  if (user?.role?.category) {
    return user.role.category === RoleCategory.STUDENT;
  }

  // During pending registration, roleId is intentionally null. Preserve the
  // requested account class only for application-flow gating until approval.
  if (user?.registrationAccountType) {
    return user.registrationAccountType === "Student";
  }

  return isStudentUser(user);
}
