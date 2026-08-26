-- AlterEnum
ALTER TYPE "DataSource" ADD VALUE IF NOT EXISTS 'HOSTINGER_API';
ALTER TYPE "DataSource" ADD VALUE IF NOT EXISTS 'RDAP';
ALTER TYPE "DataSource" ADD VALUE IF NOT EXISTS 'UNKNOWN';

-- AlterTable DomainRecord
ALTER TABLE "public"."DomainRecord" ADD COLUMN IF NOT EXISTS "lastKnownExpiresAt" TIMESTAMP(3),
ADD COLUMN IF NOT EXISTS "renewalExpiresAt" TIMESTAMP(3),
ADD COLUMN IF NOT EXISTS "expiryDiscrepancy" BOOLEAN NOT NULL DEFAULT false,
ADD COLUMN IF NOT EXISTS "hostingerDomainId" TEXT,
ADD COLUMN IF NOT EXISTS "lastVerifiedAt" TIMESTAMP(3);

-- AlterTable HostingAccount
ALTER TABLE "public"."HostingAccount" ADD COLUMN IF NOT EXISTS "serviceName" TEXT,
ADD COLUMN IF NOT EXISTS "subscriptionId" TEXT,
ADD COLUMN IF NOT EXISTS "lastKnownExpiresAt" TIMESTAMP(3),
ADD COLUMN IF NOT EXISTS "nextBillingAt" TIMESTAMP(3),
ADD COLUMN IF NOT EXISTS "lastError" TEXT;

-- CreateTable HostingerSubscription
CREATE TABLE IF NOT EXISTS "public"."HostingerSubscription" (
    "id" TEXT NOT NULL,
    "organizationId" TEXT NOT NULL,
    "subscriptionId" TEXT NOT NULL,
    "name" TEXT NOT NULL,
    "status" TEXT NOT NULL,
    "createdAtApi" TIMESTAMP(3),
    "expiresAt" TIMESTAMP(3),
    "nextBillingAt" TIMESTAMP(3),
    "autoRenew" BOOLEAN NOT NULL DEFAULT false,
    "lastVerifiedAt" TIMESTAMP(3) NOT NULL,
    "lastError" TEXT,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "HostingerSubscription_pkey" PRIMARY KEY ("id")
);

-- CreateTable HostingerDomain
CREATE TABLE IF NOT EXISTS "public"."HostingerDomain" (
    "id" TEXT NOT NULL,
    "organizationId" TEXT NOT NULL,
    "hostingerId" TEXT,
    "domain" TEXT NOT NULL,
    "status" TEXT,
    "createdAtApi" TIMESTAMP(3),
    "expiresAt" TIMESTAMP(3),
    "renewalExpiresAt" TIMESTAMP(3),
    "discrepancy" BOOLEAN NOT NULL DEFAULT false,
    "lastVerifiedAt" TIMESTAMP(3) NOT NULL,
    "lastError" TEXT,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "HostingerDomain_pkey" PRIMARY KEY ("id")
);

CREATE UNIQUE INDEX IF NOT EXISTS "HostingerSubscription_organizationId_subscriptionId_key" ON "public"."HostingerSubscription"("organizationId", "subscriptionId");
CREATE INDEX IF NOT EXISTS "HostingerSubscription_organizationId_expiresAt_idx" ON "public"."HostingerSubscription"("organizationId", "expiresAt");
CREATE UNIQUE INDEX IF NOT EXISTS "HostingerDomain_organizationId_domain_key" ON "public"."HostingerDomain"("organizationId", "domain");
CREATE INDEX IF NOT EXISTS "HostingerDomain_organizationId_expiresAt_idx" ON "public"."HostingerDomain"("organizationId", "expiresAt");

ALTER TABLE "public"."HostingerSubscription" DROP CONSTRAINT IF EXISTS "HostingerSubscription_organizationId_fkey";
ALTER TABLE "public"."HostingerSubscription" ADD CONSTRAINT "HostingerSubscription_organizationId_fkey" FOREIGN KEY ("organizationId") REFERENCES "public"."Organization"("id") ON DELETE CASCADE ON UPDATE CASCADE;

ALTER TABLE "public"."HostingerDomain" DROP CONSTRAINT IF EXISTS "HostingerDomain_organizationId_fkey";
ALTER TABLE "public"."HostingerDomain" ADD CONSTRAINT "HostingerDomain_organizationId_fkey" FOREIGN KEY ("organizationId") REFERENCES "public"."Organization"("id") ON DELETE CASCADE ON UPDATE CASCADE;
