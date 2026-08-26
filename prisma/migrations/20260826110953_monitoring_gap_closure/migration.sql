-- CreateEnum
CREATE TYPE "public"."AgentConnectionStatus" AS ENUM ('NEVER_CONNECTED', 'CONNECTED', 'DEGRADED', 'DISCONNECTED', 'AUTH_FAILED', 'OUTDATED', 'STALE');

-- CreateEnum
CREATE TYPE "public"."JobStatus" AS ENUM ('QUEUED', 'RUNNING', 'COMPLETED', 'FAILED', 'RETRYING');

-- AlterTable
ALTER TABLE "public"."CertificateRecord" ADD COLUMN     "tlsVersion" TEXT,
ADD COLUMN     "validFrom" TIMESTAMP(3);

-- AlterTable
ALTER TABLE "public"."DomainRecord" ADD COLUMN     "lastError" TEXT;

-- AlterTable
ALTER TABLE "public"."FileBaseline" ADD COLUMN     "size" INTEGER;

-- AlterTable
ALTER TABLE "public"."FileChange" ADD COLUMN     "classification" TEXT,
ADD COLUMN     "newSize" INTEGER,
ADD COLUMN     "prevSize" INTEGER;

-- AlterTable
ALTER TABLE "public"."LoginEvent" ADD COLUMN     "role" TEXT,
ADD COLUMN     "userAgent" TEXT,
ADD COLUMN     "wpUserId" TEXT;

-- AlterTable
ALTER TABLE "public"."PerformanceCheck" ADD COLUMN     "lastError" TEXT,
ADD COLUMN     "psiAccessibility" INTEGER,
ADD COLUMN     "psiBestPractices" INTEGER,
ADD COLUMN     "psiCapturedAt" TIMESTAMP(3),
ADD COLUMN     "psiPerformance" INTEGER,
ADD COLUMN     "psiSeo" INTEGER,
ADD COLUMN     "source" TEXT NOT NULL DEFAULT 'http';

-- AlterTable
ALTER TABLE "public"."SmtpCheck" ADD COLUMN     "credentialsConfigured" BOOLEAN NOT NULL DEFAULT false,
ADD COLUMN     "lastConnectAt" TIMESTAMP(3),
ADD COLUMN     "lastDeliveryAt" TIMESTAMP(3),
ADD COLUMN     "mxHealthy" BOOLEAN NOT NULL DEFAULT false,
ADD COLUMN     "smtpConnectOk" BOOLEAN;

-- AlterTable
ALTER TABLE "public"."Website" ADD COLUMN     "consecutiveFail" INTEGER NOT NULL DEFAULT 0,
ADD COLUMN     "consecutiveOk" INTEGER NOT NULL DEFAULT 0,
ADD COLUMN     "expectedHost" TEXT,
ADD COLUMN     "maintenanceUntil" TIMESTAMP(3);

-- AlterTable
ALTER TABLE "public"."WebsiteConnection" ADD COLUMN     "agentStatus" "public"."AgentConnectionStatus" NOT NULL DEFAULT 'NEVER_CONNECTED',
ADD COLUMN     "handshakeAt" TIMESTAMP(3),
ADD COLUMN     "lastError" TEXT,
ADD COLUMN     "phpVersion" TEXT,
ADD COLUMN     "pluginsJson" JSONB,
ADD COLUMN     "themeName" TEXT,
ADD COLUMN     "usersBaselinedAt" TIMESTAMP(3),
ADD COLUMN     "wpVersion" TEXT;

-- CreateTable
CREATE TABLE "public"."OrgMonitorConfig" (
    "id" TEXT NOT NULL,
    "organizationId" TEXT NOT NULL,
    "failThreshold" INTEGER NOT NULL DEFAULT 3,
    "recoverThreshold" INTEGER NOT NULL DEFAULT 3,
    "sslWarnDays" INTEGER NOT NULL DEFAULT 30,
    "sslCritDays" INTEGER NOT NULL DEFAULT 7,
    "domainWarnDays" INTEGER NOT NULL DEFAULT 30,
    "domainCritDays" INTEGER NOT NULL DEFAULT 7,
    "hostingWarnDays" INTEGER NOT NULL DEFAULT 30,
    "hostingCritDays" INTEGER NOT NULL DEFAULT 7,
    "agentStaleMinutes" INTEGER NOT NULL DEFAULT 15,
    "pagespeedIntervalHours" INTEGER NOT NULL DEFAULT 24,
    "smtpIntervalMinutes" INTEGER NOT NULL DEFAULT 30,

    CONSTRAINT "OrgMonitorConfig_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "public"."MonitorJob" (
    "id" TEXT NOT NULL,
    "websiteId" TEXT,
    "kind" TEXT NOT NULL,
    "status" "public"."JobStatus" NOT NULL DEFAULT 'QUEUED',
    "startedAt" TIMESTAMP(3),
    "completedAt" TIMESTAMP(3),
    "durationMs" INTEGER,
    "error" TEXT,
    "retryCount" INTEGER NOT NULL DEFAULT 0,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "MonitorJob_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "public"."DnsSnapshot" (
    "id" TEXT NOT NULL,
    "websiteId" TEXT NOT NULL,
    "records" JSONB NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "DnsSnapshot_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "public"."RedirectObservation" (
    "id" TEXT NOT NULL,
    "websiteId" TEXT NOT NULL,
    "originalUrl" TEXT NOT NULL,
    "finalUrl" TEXT NOT NULL,
    "chain" JSONB NOT NULL,
    "hopCount" INTEGER NOT NULL,
    "loop" BOOLEAN NOT NULL DEFAULT false,
    "external" BOOLEAN NOT NULL DEFAULT false,
    "lastCheckedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "RedirectObservation_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "public"."MalwareScan" (
    "id" TEXT NOT NULL,
    "websiteId" TEXT NOT NULL,
    "status" TEXT NOT NULL,
    "filesScanned" INTEGER NOT NULL DEFAULT 0,
    "threats" INTEGER NOT NULL DEFAULT 0,
    "startedAt" TIMESTAMP(3),
    "completedAt" TIMESTAMP(3),
    "evidence" JSONB,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "MalwareScan_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "OrgMonitorConfig_organizationId_key" ON "public"."OrgMonitorConfig"("organizationId");

-- CreateIndex
CREATE INDEX "MonitorJob_kind_createdAt_idx" ON "public"."MonitorJob"("kind", "createdAt");

-- CreateIndex
CREATE INDEX "MonitorJob_websiteId_createdAt_idx" ON "public"."MonitorJob"("websiteId", "createdAt");

-- CreateIndex
CREATE INDEX "DnsSnapshot_websiteId_createdAt_idx" ON "public"."DnsSnapshot"("websiteId", "createdAt");

-- CreateIndex
CREATE UNIQUE INDEX "RedirectObservation_websiteId_key" ON "public"."RedirectObservation"("websiteId");

-- CreateIndex
CREATE INDEX "MalwareScan_websiteId_createdAt_idx" ON "public"."MalwareScan"("websiteId", "createdAt");

-- AddForeignKey
ALTER TABLE "public"."OrgMonitorConfig" ADD CONSTRAINT "OrgMonitorConfig_organizationId_fkey" FOREIGN KEY ("organizationId") REFERENCES "public"."Organization"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "public"."MonitorJob" ADD CONSTRAINT "MonitorJob_websiteId_fkey" FOREIGN KEY ("websiteId") REFERENCES "public"."Website"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "public"."DnsSnapshot" ADD CONSTRAINT "DnsSnapshot_websiteId_fkey" FOREIGN KEY ("websiteId") REFERENCES "public"."Website"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "public"."RedirectObservation" ADD CONSTRAINT "RedirectObservation_websiteId_fkey" FOREIGN KEY ("websiteId") REFERENCES "public"."Website"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "public"."MalwareScan" ADD CONSTRAINT "MalwareScan_websiteId_fkey" FOREIGN KEY ("websiteId") REFERENCES "public"."Website"("id") ON DELETE CASCADE ON UPDATE CASCADE;
