import { MembershipStatus, PrismaClient, Role } from "@prisma/client";
import bcrypt from "bcryptjs";

const prisma = new PrismaClient();

async function main() {
  const plans = [
    { key: "free", name: "Free", priceCents: 0, websiteLimit: 1, memberLimit: 2 },
    { key: "starter", name: "Starter", priceCents: 1900, websiteLimit: 10, memberLimit: 5 },
    { key: "professional", name: "Professional", priceCents: 3900, websiteLimit: 25, memberLimit: 10 },
    { key: "agency", name: "Agency", priceCents: 7900, websiteLimit: 100, memberLimit: 20 },
    { key: "enterprise", name: "Enterprise", priceCents: 0, websiteLimit: 9999, memberLimit: 9999, custom: true },
  ];
  for (const p of plans) {
    await prisma.plan.upsert({ where: { key: p.key }, create: { ...p, custom: "custom" in p && Boolean(p.custom) }, update: p });
  }

  const passwordHash = await bcrypt.hash("ChangeMe!123", 12);
  const user = await prisma.user.upsert({
    where: { email: "you@webagency.com" },
    update: {},
    create: {
      email: "you@webagency.com",
      name: "Mostafij Emon",
      displayName: "Mostafij",
      jobTitle: "WordPress Website Designer & Developer",
      bio: "Website development and digital platform specialist.",
      phone: "+880 1710-000000",
      country: "Bangladesh",
      timezone: "Asia/Dhaka",
      personalWebsite: "https://mostafij.dev",
      passwordHash,
      emailVerifiedAt: new Date(),
      lastPasswordChangeAt: new Date(),
    },
  });

  const org = await prisma.organization.upsert({
    where: { slug: "mostafij-web-agency" },
    update: {},
    create: {
      name: "Mostafij Web Agency",
      slug: "mostafij-web-agency",
      country: "Bangladesh",
      timezone: "Asia/Dhaka",
    },
  });
  await prisma.membership.upsert({
    where: { organizationId_userId: { organizationId: org.id, userId: user.id } },
    create: { organizationId: org.id, userId: user.id, role: Role.OWNER, status: MembershipStatus.ACTIVE },
    update: {},
  });
  const agency = await prisma.plan.findUnique({ where: { key: "agency" } });
  if (agency) {
    await prisma.subscription.upsert({
      where: { organizationId: org.id },
      create: { organizationId: org.id, planId: agency.id, status: "ACTIVE", currentPeriodEnd: new Date("2026-09-01") },
      update: {},
    });
  }
  await prisma.healthWeightConfig.upsert({ where: { organizationId: org.id }, create: { organizationId: org.id }, update: {} });
  await prisma.bruteForceConfig.upsert({ where: { organizationId: org.id }, create: { organizationId: org.id }, update: {} });

  console.info("Seed complete. Login: you@webagency.com / ChangeMe!123 (no demo websites).");
}

main()
  .catch((e) => {
    console.error(e);
    process.exit(1);
  })
  .finally(async () => prisma.$disconnect());
