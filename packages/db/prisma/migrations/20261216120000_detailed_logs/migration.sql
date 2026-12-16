-- New log switches for things that come from Discord's audit log.
ALTER TABLE "LoggingConfig" ADD COLUMN "logKicks" BOOLEAN NOT NULL DEFAULT true;
ALTER TABLE "LoggingConfig" ADD COLUMN "logBulkDeletes" BOOLEAN NOT NULL DEFAULT true;
ALTER TABLE "LoggingConfig" ADD COLUMN "logPins" BOOLEAN NOT NULL DEFAULT true;
ALTER TABLE "LoggingConfig" ADD COLUMN "logThreads" BOOLEAN NOT NULL DEFAULT true;
ALTER TABLE "LoggingConfig" ADD COLUMN "logWebhooks" BOOLEAN NOT NULL DEFAULT true;
ALTER TABLE "LoggingConfig" ADD COLUMN "logIntegrations" BOOLEAN NOT NULL DEFAULT true;
ALTER TABLE "LoggingConfig" ADD COLUMN "logScheduledEvents" BOOLEAN NOT NULL DEFAULT true;
ALTER TABLE "LoggingConfig" ADD COLUMN "logAutoMod" BOOLEAN NOT NULL DEFAULT true;
