-- Servers that had Stream Extras on keep their schedule running under the new Stream Schedule module.
-- (A separate migration: a new enum value can't be used in the migration that adds it.)
INSERT INTO "ModuleToggle" ("id", "guildId", "key", "enabled")
SELECT 'ss' || md5(random()::text || "guildId"), "guildId", 'STREAM_SCHEDULE', "enabled"
FROM "ModuleToggle"
WHERE "key" = 'STREAM_EXTRAS'
ON CONFLICT ("guildId", "key") DO NOTHING;
