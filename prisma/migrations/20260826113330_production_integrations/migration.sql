-- CreateEnum
CREATE TYPE "public"."EmailDeliveryStatus" AS ENUM ('QUEUED', 'SENDING', 'SENT', 'FAILED', 'BOUNCED');

-- CreateEnum
CREATE TYPE "public"."FindingSeverity" AS ENUM ('LOW', 'MEDIUM', 'HIGH', 'CRITICAL');

-- AlterTable
ALTER TABLE "public"."BackupRecord" ADD COLUMN     "provider" TEXT,
ADD COLUMN     "restoreTested" BOOLEAN NOT NULL DEFAULT false,
ADD COLUMN     "sizeBytes" INTEGER;

-- AlterTable
ALTER TABLE "public"."HostingAccount" ADD COLUMN     "lastVerifiedAt" TIMESTAMP(3),
ADD COLUMN     "startsAt" TIMESTAMP(3);

-- AlterTable
ALTER TABLE "public"."Integration" ADD COLUMN     "configJson" JSONB,
ADD COLUMN     "lastVerifiedAt" TIMESTAMP(3),
ADD COLUMN     "selectedResource" TEXT,
ALTER COLUMN "status" SET DEFAULT 'not_configured';

-- AlterTable
ALTER TABLE "public"."MalwareScan" ADD COLUMN     "organizationId" TEXT,
ADD COLUMN     "scannerVersion" TEXT NOT NULL DEFAULT 'ws-heuristic-2',
ADD COLUMN     "suspiciousCount" INTEGER NOT NULL DEFAULT 0;

-- AlterTable
ALTER TABLE "public"."OrgMonitorConfig" ADD COLUMN     "analyticsDropPct" INTEGER NOT NULL DEFAULT 50,
ADD COLUMN     "analyticsSpikePct" INTEGER NOT NULL DEFAULT 300,
ADD COLUMN     "backupCritHours" INTEGER NOT NULL DEFAULT 72,
ADD COLUMN     "backupWarnHours" INTEGER NOT NULL DEFAULT 24;

-- CreateTable
CREATE TABLE "public"."MalwareFinding" (
    "id" TEXT NOT NULL,
    "scanId" TEXT NOT NULL,
    "websiteId" TEXT NOT NULL,
    "filePath" TEXT NOT NULL,
    "findingType" TEXT NOT NULL,
    "severity" "public"."FindingSeverity" NOT NULL DEFAULT 'MEDIUM',
    "confidence" TEXT NOT NULL,
    "signature" TEXT,
    "evidence" TEXT,
    "status" TEXT NOT NULL DEFAULT 'open',
    "detectedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "MalwareFinding_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "public"."PerformanceHistory" (
    "id" TEXT NOT NULL,
    "websiteId" TEXT NOT NULL,
    "strategy" TEXT NOT NULL DEFAULT 'mobile',
    "url" TEXT,
    "performance" INTEGER,
    "accessibility" INTEGER,
    "bestPractices" INTEGER,
    "seo" INTEGER,
    "lcpMs" INTEGER,
    "inpMs" INTEGER,
    "cls" DOUBLE PRECISION,
    "fcpMs" INTEGER,
    "ttfbMs" INTEGER,
    "capturedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "PerformanceHistory_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "public"."EmailLog" (
    "id" TEXT NOT NULL,
    "organizationId" TEXT,
    "websiteId" TEXT,
    "messageId" TEXT,
    "recipient" TEXT NOT NULL,
    "type" TEXT NOT NULL,
    "status" "public"."EmailDeliveryStatus" NOT NULL DEFAULT 'QUEUED',
    "sentAt" TIMESTAMP(3),
    "provider" TEXT,
    "error" TEXT,
    "retryCount" INTEGER NOT NULL DEFAULT 0,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "EmailLog_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "public"."CloudflareSnapshot" (
    "id" TEXT NOT NULL,
    "organizationId" TEXT NOT NULL,
    "zoneId" TEXT NOT NULL,
    "zoneName" TEXT NOT NULL,
    "status" TEXT,
    "sslMode" TEXT,
    "payload" JSONB,
    "syncedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "CloudflareSnapshot_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "public"."WorkerHeartbeat" (
    "id" TEXT NOT NULL,
    "kind" TEXT NOT NULL,
    "lastBeatAt" TIMESTAMP(3) NOT NULL,
    "meta" JSONB,

    CONSTRAINT "WorkerHeartbeat_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "MalwareFinding_websiteId_detectedAt_idx" ON "public"."MalwareFinding"("websiteId", "detectedAt");

-- CreateIndex
CREATE INDEX "PerformanceHistory_websiteId_capturedAt_idx" ON "public"."PerformanceHistory"("websiteId", "capturedAt");

-- CreateIndex
CREATE INDEX "EmailLog_organizationId_createdAt_idx" ON "public"."EmailLog"("organizationId", "createdAt");

-- CreateIndex
CREATE INDEX "EmailLog_status_createdAt_idx" ON "public"."EmailLog"("status", "createdAt");

-- CreateIndex
CREATE INDEX "CloudflareSnapshot_organizationId_syncedAt_idx" ON "public"."CloudflareSnapshot"("organizationId", "syncedAt");

-- CreateIndex
CREATE UNIQUE INDEX "WorkerHeartbeat_kind_key" ON "public"."WorkerHeartbeat"("kind");

-- AddForeignKey
ALTER TABLE "public"."MalwareFinding" ADD CONSTRAINT "MalwareFinding_scanId_fkey" FOREIGN KEY ("scanId") REFERENCES "public"."MalwareScan"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "public"."MalwareFinding" ADD CONSTRAINT "MalwareFinding_websiteId_fkey" FOREIGN KEY ("websiteId") REFERENCES "public"."Website"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "public"."PerformanceHistory" ADD CONSTRAINT "PerformanceHistory_websiteId_fkey" FOREIGN KEY ("websiteId") REFERENCES "public"."Website"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "public"."EmailLog" ADD CONSTRAINT "EmailLog_organizationId_fkey" FOREIGN KEY ("organizationId") REFERENCES "public"."Organization"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "public"."EmailLog" ADD CONSTRAINT "EmailLog_websiteId_fkey" FOREIGN KEY ("websiteId") REFERENCES "public"."Website"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "public"."CloudflareSnapshot" ADD CONSTRAINT "CloudflareSnapshot_organizationId_fkey" FOREIGN KEY ("organizationId") REFERENCES "public"."Organization"("id") ON DELETE CASCADE ON UPDATE CASCADE;
