-- AlterTable
ALTER TABLE "public"."DomainRecord" ADD COLUMN "requestedHostname" TEXT,
ADD COLUMN "registrableDomain" TEXT;

-- AlterTable
ALTER TABLE "public"."SearchConsoleSnapshot" ADD COLUMN "ctr" DOUBLE PRECISION,
ADD COLUMN "position" DOUBLE PRECISION;

-- AlterTable
ALTER TABLE "public"."AnalyticsSnapshot" ADD COLUMN "engagement" DOUBLE PRECISION;
