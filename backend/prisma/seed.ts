import { PrismaClient } from "@prisma/client";
import * as argon2 from "argon2";

const prisma = new PrismaClient();
const EVENT_PERMISSIONS = [
  "events.view", "events.manage", "events.forms.manage", "events.submissions.review",
  "events.invitations.manage", "events.invitations.send", "events.checkin", "events.end",
  "events.reports.view", "events.emails.manage", "events.venues.view", "events.venues.manage", "settings.manage",
  "events.seating.manage", "events.identity.review", "data.export",
];

async function main() {
  const email = String(process.env.ADMIN_EMAIL || "").trim().toLowerCase();
  const password = String(process.env.ADMIN_PASSWORD || "");
  if (!email || password.length < 12) {
    throw new Error("Set ADMIN_EMAIL and ADMIN_PASSWORD (at least 12 characters) before running the seed.");
  }
  const username = String(process.env.ADMIN_USERNAME || "iceadmin").trim();
  const name = String(process.env.ADMIN_NAME || "ICE Administrator").trim();

  for (const permissionName of EVENT_PERMISSIONS) {
    await prisma.permission.upsert({
      where: { name: permissionName },
      update: {},
      create: { name: permissionName, description: "ICE event-management permission" },
    });
  }

  const role = await prisma.role.upsert({
    where: { name: "ICE Administrator" },
    update: {},
    create: { name: "ICE Administrator", description: "Administrator for the ICE Event Management platform" },
  });

  const permissions = await prisma.permission.findMany({ where: { name: { in: EVENT_PERMISSIONS } }, select: { id: true } });
  for (const permission of permissions) {
    await prisma.rolePermission.upsert({
      where: { roleId_permissionId: { roleId: role.id, permissionId: permission.id } },
      update: {},
      create: { roleId: role.id, permissionId: permission.id },
    });
  }

  const passwordHash = await argon2.hash(password);
  await prisma.user.upsert({
    where: { email },
    update: { name, username, passwordHash, emailVerifiedAt: new Date(), status: "Active", roleId: role.id },
    create: { name, username, email, passwordHash, emailVerifiedAt: new Date(), status: "Active", roleId: role.id },
  });

  console.log("ICE administrator account is ready.");
}

main().catch((error) => {
  console.error(error);
  process.exitCode = 1;
}).finally(async () => {
  await prisma.$disconnect();
});
