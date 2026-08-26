import { PrismaClient } from "@prisma/client";

const prisma = new PrismaClient();

async function main() {
  await prisma.website.deleteMany({});
  await prisma.notification.deleteMany({});
  await prisma.auditLog.deleteMany({});
  await prisma.accountLoginEvent.deleteMany({});
  await prisma.invitation.deleteMany({});
  await prisma.emailVerificationToken.deleteMany({});
  await prisma.passwordResetToken.deleteMany({});

  const extra = await prisma.user.findUnique({
    where: { email: "qa-test@example.com" },
    include: { memberships: true },
  });
  if (extra) {
    for (const m of extra.memberships) {
      if (m.role === "OWNER") {
        await prisma.organization.delete({ where: { id: m.organizationId } }).catch(() => undefined);
      }
    }
    await prisma.user.delete({ where: { id: extra.id } }).catch(() => undefined);
  }

  const remaining = await prisma.website.count();
  console.info("Demo operational data removed. Websites remaining:", remaining);
}

main()
  .catch((e) => {
    console.error(e);
    process.exit(1);
  })
  .finally(async () => prisma.$disconnect());
