import { Router } from "express";
import { Prisma, prisma } from "@spartacus/db";
import { requireAuth } from "../middleware/requireAuth";
import { requireGuildPermission } from "../middleware/requireGuildPermission";
import { LOCK_AUTOMOD_NOTE_MAX, LOCK_NOTICE_SECONDS, cleanLockImageRule, cleanLockImageSources, cleanLockTextRule } from "@spartacus/shared";
import { getBotClient } from "../lib/botClient";

// Prisma wants DbNull, not null, to clear a JSON column.
const textRuleData = (v: unknown) => (cleanLockTextRule(v) as unknown as Prisma.InputJsonObject | null) ?? Prisma.DbNull;
// The rule and the dashboard's copies of its pictures (only for pictures still in the rule).
function imageData(rule: unknown, sources: unknown) {
  const r = cleanLockImageRule(rule);
  return {
    imageRule: (r as unknown as Prisma.InputJsonObject | null) ?? Prisma.DbNull,
    imageSources: (cleanLockImageSources(sources, r) as Prisma.InputJsonObject | null) ?? Prisma.DbNull,
  };
}

// How the member is told: auto-removing notice, or Discord AutoMod.
function noticeData(b: Record<string, unknown>) {
  const secs = Number(b.noticeSeconds);
  return {
    noticeSeconds: (LOCK_NOTICE_SECONDS as readonly number[]).includes(secs) ? secs : 0,
    useAutomod: b.useAutomod === true,
    automodNote: typeof b.automodNote === "string" ? b.automodNote.trim().slice(0, LOCK_AUTOMOD_NOTE_MAX) : "",
  };
}

// After a save, the bot makes, updates or removes the AutoMod rule. The row
// that comes back carries automodError when AutoMod could not be used.
async function afterSave(id: string) {
  const client = getBotClient();
  if (client) {
    const { syncLockAutomod } = await import("@spartacus/bot");
    await syncLockAutomod(client, id).catch(() => null);
  }
  return prisma.channelLock.findUnique({ where: { id } });
}

const router = Router();

function sanitizeStringList(input: unknown): Prisma.InputJsonValue {
  if (!Array.isArray(input)) return [];
  return input.filter((s): s is string => typeof s === "string" && s.length > 0).slice(0, 25);
}

// Command names are matched against interaction.commandName, which Discord
// never includes a leading slash in — strip one off here in case someone
// types "/ticket" instead of "ticket", so the allowlist actually matches.
function sanitizeCommandList(input: unknown): Prisma.InputJsonValue {
  if (!Array.isArray(input)) return [];
  return input
    .filter((s): s is string => typeof s === "string" && s.length > 0)
    .map((s) => s.trim().replace(/^\//, "").toLowerCase())
    .filter((s) => s.length > 0)
    .slice(0, 25);
}

router.get("/guilds/:guildId/channel-locks", requireAuth, requireGuildPermission, async (req, res) => {
  const rows = await prisma.channelLock.findMany({ where: { guildId: req.params.guildId } });
  res.json(rows);
});

router.post("/guilds/:guildId/channel-locks", requireAuth, requireGuildPermission, async (req, res) => {
  const {
    channelId,
    allowImages,
    allowLinks,
    allowFiles,
    allowMessages,
    slashCommandsOnly,
    allowedCommands,
    requiredPrefixes,
    bannedWords,
    allowedUserIds,
    allowedRoleIds,
    notifyEnabled,
    notifyContent,
    savedEmbedId,
    textRule,
    imageRule,
  } = req.body;

  const data = {
    guildId: req.params.guildId,
    channelId,
    allowImages: Boolean(allowImages),
    allowLinks: Boolean(allowLinks),
    allowFiles: Boolean(allowFiles),
    allowMessages: Boolean(allowMessages),
    slashCommandsOnly: Boolean(slashCommandsOnly),
    allowedCommands: sanitizeCommandList(allowedCommands),
    requiredPrefixes: sanitizeStringList(requiredPrefixes),
    bannedWords: sanitizeStringList(bannedWords),
    textRule: textRuleData(textRule),
    ...imageData(imageRule, req.body?.imageSources),
    ...noticeData(req.body ?? {}),
    allowedUserIds: sanitizeStringList(allowedUserIds),
    allowedRoleIds: sanitizeStringList(allowedRoleIds),
    notifyEnabled: Boolean(notifyEnabled),
    notifyContent: typeof notifyContent === "string" ? notifyContent : undefined,
      savedEmbedId: typeof savedEmbedId === "string" && savedEmbedId ? savedEmbedId : null,
  };

  const row = await prisma.channelLock.upsert({
    where: { channelId },
    create: data,
    update: data,
  });
  res.status(201).json(await afterSave(row.id));
});

router.put("/guilds/:guildId/channel-locks/:id", requireAuth, requireGuildPermission, async (req, res) => {
  const existing = await prisma.channelLock.findUnique({ where: { id: req.params.id } });
  if (!existing || existing.guildId !== req.params.guildId) {
    return res.status(404).json({ error: "Channel lock not found" });
  }

  const {
    allowImages,
    allowLinks,
    allowFiles,
    allowMessages,
    slashCommandsOnly,
    allowedCommands,
    requiredPrefixes,
    bannedWords,
    allowedUserIds,
    allowedRoleIds,
    notifyEnabled,
    notifyContent,
    savedEmbedId,
    textRule,
    imageRule,
  } = req.body;
  const row = await prisma.channelLock.update({
    where: { id: req.params.id },
    data: {
      allowImages: Boolean(allowImages),
      allowLinks: Boolean(allowLinks),
      allowFiles: Boolean(allowFiles),
      allowMessages: Boolean(allowMessages),
      slashCommandsOnly: Boolean(slashCommandsOnly),
      allowedCommands: sanitizeCommandList(allowedCommands),
      requiredPrefixes: sanitizeStringList(requiredPrefixes),
      bannedWords: sanitizeStringList(bannedWords),
      textRule: textRuleData(textRule),
      ...imageData(imageRule, req.body?.imageSources),
      ...noticeData(req.body ?? {}),
      allowedUserIds: sanitizeStringList(allowedUserIds),
      allowedRoleIds: sanitizeStringList(allowedRoleIds),
      notifyEnabled: Boolean(notifyEnabled),
      notifyContent: typeof notifyContent === "string" ? notifyContent : undefined,
      savedEmbedId: typeof savedEmbedId === "string" && savedEmbedId ? savedEmbedId : null,
    },
  });
  res.json(await afterSave(row.id));
});

router.delete("/guilds/:guildId/channel-locks/:id", requireAuth, requireGuildPermission, async (req, res) => {
  const existing = await prisma.channelLock.findUnique({ where: { id: req.params.id } });
  if (!existing || existing.guildId !== req.params.guildId) {
    return res.status(404).json({ error: "Channel lock not found" });
  }

  const client = getBotClient();
  if (client && existing.automodRuleId) {
    const { removeLockAutomod } = await import("@spartacus/bot");
    await removeLockAutomod(client, existing.guildId, existing.automodRuleId);
  }
  await prisma.channelLock.delete({ where: { id: req.params.id } });
  res.status(204).send();
});

export default router;
