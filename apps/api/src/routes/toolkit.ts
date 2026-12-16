import { Router } from "express";
import { ChannelType } from "discord.js";
import { prisma, type Prisma } from "@spartacus/db";
import { cleanTool, isToolKey } from "@spartacus/shared";
import { requireAuth, type AuthedRequest } from "../middleware/requireAuth";
import { requireGuildPermission } from "../middleware/requireGuildPermission";
import { getBotClient } from "../lib/botClient";

// Settings for the "100 server tools": one GET/PUT for every tool, plus the
// few buttons that need the bot (archive, channel layout…).
const router = Router();
const restarting = { error: "The bot is restarting. Try again in a minute." };

router.get("/guilds/:guildId/tools/:key", requireAuth, requireGuildPermission, async (req: AuthedRequest, res) => {
  const { guildId, key } = req.params;
  if (!isToolKey(key)) return res.status(404).json({ error: "Unknown tool." });
  const row = await prisma.toolSetting.findUnique({ where: { guildId_key: { guildId, key } } });
  res.json(cleanTool(key, row?.value));
});

router.put("/guilds/:guildId/tools/:key", requireAuth, requireGuildPermission, async (req: AuthedRequest, res) => {
  const { guildId, key } = req.params;
  if (!isToolKey(key)) return res.status(404).json({ error: "Unknown tool." });
  const value = cleanTool(key, req.body) as unknown as Prisma.InputJsonValue;
  await prisma.toolSetting.upsert({ where: { guildId_key: { guildId, key } }, create: { guildId, key, value }, update: { value } });
  const bot = await import("@spartacus/bot").catch(() => null);
  bot?.forgetTool(guildId, key);
  res.json(value);
});

// ---- Channel Tools page ----

router.get("/guilds/:guildId/channel-tools", requireAuth, requireGuildPermission, async (req: AuthedRequest, res) => {
  const guildId = req.params.guildId;
  const guild = getBotClient()?.guilds.cache.get(guildId);
  if (!guild) return res.status(503).json(restarting);
  const bot = await import("@spartacus/bot");
  const archive = await bot.readTool(guildId, "autoArchive");
  const archived = await bot.archivedChannels(guildId);
  const archiveId = archive.categoryId ?? guild.channels.cache.find((c) => c.type === ChannelType.GuildCategory && /archive/i.test(c.name))?.id ?? null;
  const quiet = bot.quietChannels(guild, archive.days, archive.skipIds, archiveId).filter((c) => !archived[c.id]);
  const layout = await bot.savedLayout(guildId);
  res.json({
    archived: Object.values(archived)
      .filter((a) => guild.channels.cache.has(a.channelId))
      .map((a) => ({ channelId: a.channelId, name: guild.channels.cache.get(a.channelId)?.name ?? a.name, at: new Date(a.at).toISOString(), lastMessageAt: new Date(a.lastMessageAt).toISOString() })),
    wouldArchive: quiet.slice(0, 50).map((c) => ({ channelId: c.id, name: c.name, lastMessageAt: new Date(c.lastMessageId ? Number(BigInt(c.lastMessageId) >> 22n) + 1420070400000 : c.createdTimestamp).toISOString() })),
    layoutSavedAt: layout ? new Date(layout.at).toISOString() : null,
    layoutCount: layout ? Object.keys(layout.layout).length : 0,
  });
});

router.post("/guilds/:guildId/channel-tools/unarchive/:channelId", requireAuth, requireGuildPermission, async (req: AuthedRequest, res) => {
  const guild = getBotClient()?.guilds.cache.get(req.params.guildId);
  if (!guild) return res.status(503).json(restarting);
  const bot = await import("@spartacus/bot");
  const r = await bot.unarchiveChannel(guild, req.params.channelId);
  if (!r.ok) return res.status(400).json({ error: r.message.replace(/<#\d+>/g, "it") });
  res.json({ ok: true });
});

router.post("/guilds/:guildId/channel-tools/archive/:channelId", requireAuth, requireGuildPermission, async (req: AuthedRequest, res) => {
  const guild = getBotClient()?.guilds.cache.get(req.params.guildId);
  if (!guild) return res.status(503).json(restarting);
  const ch = guild.channels.cache.get(req.params.channelId);
  if (!ch || ch.type !== ChannelType.GuildText) return res.status(400).json({ error: "Only text channels can be archived." });
  const bot = await import("@spartacus/bot");
  const archive = await bot.readTool(guild.id, "autoArchive");
  const ok = await bot.archiveChannel(guild, ch, archive.categoryId, "Archived from the dashboard.");
  if (!ok) return res.status(400).json({ error: "Spartacus couldn't archive it. It needs Manage Channels and Manage Roles." });
  res.json({ ok: true });
});

router.post("/guilds/:guildId/channel-tools/layout/save", requireAuth, requireGuildPermission, async (req: AuthedRequest, res) => {
  const guild = getBotClient()?.guilds.cache.get(req.params.guildId);
  if (!guild) return res.status(503).json(restarting);
  const bot = await import("@spartacus/bot");
  const count = await bot.saveLayout(guild);
  res.json({ ok: true, count, at: new Date().toISOString() });
});

// ---- Voice Tools page: the soundboard ----

const soundView = (s: { soundId: string; name: string; volume: number; emoji: { id: string | null; name: string | null } | null; url: string; user: { username: string } | null; available: boolean }) => ({
  id: s.soundId,
  name: s.name,
  volume: s.volume,
  emoji: s.emoji?.id ? null : s.emoji?.name ?? null,
  url: s.url,
  by: s.user?.username ?? null,
  available: s.available,
});

router.get("/guilds/:guildId/voice-tools/sounds", requireAuth, requireGuildPermission, async (req: AuthedRequest, res) => {
  const guild = getBotClient()?.guilds.cache.get(req.params.guildId);
  if (!guild) return res.status(503).json(restarting);
  const sounds = await guild.soundboardSounds.fetch().catch(() => null);
  if (!sounds) return res.status(400).json({ error: "Spartacus can't see the soundboard. It needs the Manage Expressions permission (Create Expressions to add)." });
  // Servers get 8 slots, more with boosts.
  const slots = ({ 0: 8, 1: 24, 2: 36, 3: 48 } as Record<number, number>)[guild.premiumTier] ?? 8;
  res.json({ sounds: [...sounds.values()].map(soundView), slots });
});

router.post("/guilds/:guildId/voice-tools/sounds", requireAuth, requireGuildPermission, async (req: AuthedRequest, res) => {
  const guild = getBotClient()?.guilds.cache.get(req.params.guildId);
  if (!guild) return res.status(503).json(restarting);
  const b = (req.body ?? {}) as { name?: unknown; data?: unknown; contentType?: unknown; volume?: unknown; emoji?: unknown };
  const name = typeof b.name === "string" ? b.name.trim().slice(0, 32) : "";
  const type = b.contentType === "audio/ogg" ? "audio/ogg" : "audio/mpeg";
  const file = typeof b.data === "string" ? Buffer.from(b.data, "base64") : null;
  if (name.length < 2) return res.status(400).json({ error: "Give the sound a name (2-32 letters)." });
  if (!file?.length) return res.status(400).json({ error: "Pick an MP3 or OGG file." });
  if (file.length > 512 * 1024) return res.status(400).json({ error: "Sounds can be up to 512 KB. Trim it shorter." });
  const volume = Math.max(0, Math.min(1, Number(b.volume) || 1));
  const emojiName = typeof b.emoji === "string" && b.emoji.trim() ? b.emoji.trim().slice(0, 8) : undefined;
  try {
    const s = await guild.soundboardSounds.create({ file, name, contentType: type, volume, emojiName, reason: "Added from the Spartacus dashboard" });
    res.json(soundView(s));
  } catch (e) {
    res.status(400).json({ error: `Discord said no: ${(e as Error).message}. Sounds must be 5.2 seconds or shorter, and Spartacus needs Create Expressions.` });
  }
});

router.patch("/guilds/:guildId/voice-tools/sounds/:soundId", requireAuth, requireGuildPermission, async (req: AuthedRequest, res) => {
  const guild = getBotClient()?.guilds.cache.get(req.params.guildId);
  if (!guild) return res.status(503).json(restarting);
  const b = (req.body ?? {}) as { name?: unknown; volume?: unknown; emoji?: unknown };
  try {
    const s = await guild.soundboardSounds.edit(req.params.soundId, {
      name: typeof b.name === "string" && b.name.trim().length >= 2 ? b.name.trim().slice(0, 32) : undefined,
      volume: b.volume === undefined ? undefined : Math.max(0, Math.min(1, Number(b.volume) || 0)),
      emojiName: typeof b.emoji === "string" ? b.emoji.trim().slice(0, 8) || null : undefined,
      reason: "Edited from the Spartacus dashboard",
    });
    res.json(soundView(s));
  } catch (e) {
    res.status(400).json({ error: `Couldn't save it: ${(e as Error).message}` });
  }
});

router.delete("/guilds/:guildId/voice-tools/sounds/:soundId", requireAuth, requireGuildPermission, async (req: AuthedRequest, res) => {
  const guild = getBotClient()?.guilds.cache.get(req.params.guildId);
  if (!guild) return res.status(503).json(restarting);
  const ok = await guild.soundboardSounds.delete(req.params.soundId).then(() => true).catch(() => false);
  if (!ok) return res.status(400).json({ error: "Couldn't remove it. Spartacus needs Manage Expressions." });
  res.json({ ok: true });
});

export default router;
