-- ROB RUN new server pings (Game Intel)
ALTER TABLE "GameIntelConfig" ADD COLUMN "serverPings" JSONB NOT NULL DEFAULT '{}';
ALTER TABLE "GameIntelConfig" ADD COLUMN "serverPingState" JSONB NOT NULL DEFAULT '{}';
