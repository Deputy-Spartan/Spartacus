import { Router } from "express";
import { ChannelType } from "discord.js";
import { prisma, type Prisma } from "@spartacus/db";
import { cleanTool, compareSnapshots, deadRefs, isToolKey, toolNeeds, type Snapshot } from "@spartacus/shared";
import { requireAuth, type AuthedRequest } from "../middleware/requireAuth";
import { requireGuildPermission } from "../middleware/requireGuildPermission";
import { getBotClient } from "../lib/botClient";

// Settings for the "100 server tools": one GET/PUT for every tool, plus the
// few buttons that need the bot (archive, channel layout…).
const router = Router();
const restarting = { error: "The bot is restarting. Try again in a minute." };
const ID = /^\d{15,21}$/;

// Which tools are switched on, and what each switched-on tool still needs
// (empty settings, or channels and roles that were deleted), for the Server
// Tools tabs.
router.get("/guilds/:guildId/tools-status", requireAuth, requireGuildPermission, async (req: AuthedRequest, res) => {
  const guildId = req.params.guildId;
  const rows = await prisma.toolSetting.findMany({ where: { guildId, key: { not: { startsWith: "state:" } } }, select: { key: true, value: true } });
  const guild = getBotClient()?.guilds.cache.get(guildId);
  const channels = guild ? new Set(guild.channels.cache.keys()) : null;
  const roles = guild ? new Set(guild.roles.cache.keys()) : null;
  const on: Record<string, boolean> = {};
  const needs: Record<string, string[]> = {};
  for (const r of rows) {
    if (!isToolKey(r.key)) continue;
    const value = cleanTool(r.key, r.value) as { enabled?: unknown };
    on[r.key] = value.enabled === true;
    if (value.enabled !== true) continue;
    const list = toolNeeds(r.key, value, guild ? { afkChannelId: guild.afkChannelId } : undefined);
    if (channels && roles) {
      const dead = deadRefs(value, channels, roles);
      if (dead.some((d) => d.kind === "channel")) list.push("A channel it uses was deleted: pick a new one");
      if (dead.some((d) => d.kind === "role")) list.push("A role it uses was deleted: pick a new one");
    }
    if (list.length) needs[r.key] = list;
  }
  res.json({ on, needs });
});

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

// ---- Announcement Tools page ----

router.get("/guilds/:guildId/announce-tools/archive", requireAuth, requireGuildPermission, async (req: AuthedRequest, res) => {
  const guildId = req.params.guildId;
  const q = typeof req.query.q === "string" ? req.query.q.trim().slice(0, 100) : "";
  const before = typeof req.query.before === "string" && !Number.isNaN(Date.parse(req.query.before)) ? new Date(req.query.before) : undefined;
  const rows = await prisma.announcementArchive.findMany({
    where: {
      guildId,
      ...(before ? { createdAt: { lt: before } } : {}),
      ...(q ? { OR: [{ content: { contains: q, mode: "insensitive" as const } }, { authorName: { contains: q, mode: "insensitive" as const } }] } : {}),
    },
    orderBy: { createdAt: "desc" },
    take: 50,
  });
  const guild = getBotClient()?.guilds.cache.get(guildId);
  res.json(
    rows.map((r) => ({
      id: r.id,
      channelId: r.channelId,
      channelName: guild?.channels.cache.get(r.channelId)?.name ?? null,
      messageId: r.messageId,
      authorName: r.authorName,
      content: r.content,
      embeds: r.embeds,
      createdAt: r.createdAt.toISOString(),
      editedAt: r.editedAt?.toISOString() ?? null,
      deletedAt: r.deletedAt?.toISOString() ?? null,
    })),
  );
});

// ---- Edit any message Spartacus posted ----

const LINK = /channels\/(\d{15,21})\/(\d{15,21})\/(\d{15,21})/;

async function botMessage(guildId: string, link: string) {
  const m = link.match(LINK);
  if (!m || m[1] !== guildId) return { error: "Paste a message link from this server (right-click the message → Copy Message Link)." };
  const guild = getBotClient()?.guilds.cache.get(guildId);
  if (!guild) return { error: restarting.error };
  const ch = guild.channels.cache.get(m[2]) ?? (await guild.channels.fetch(m[2]).catch(() => null));
  if (!ch || !("messages" in ch)) return { error: "Spartacus can't see that channel." };
  const msg = await ch.messages.fetch(m[3]).catch(() => null);
  if (!msg) return { error: "That message is gone, or Spartacus can't read it." };
  if (msg.author.id !== guild.client.user.id) return { error: "Only messages Spartacus posted can be edited here. Discord doesn't let bots edit other people's messages." };
  return { msg, guild, channelName: ch.name };
}

router.get("/guilds/:guildId/bot-message", requireAuth, requireGuildPermission, async (req: AuthedRequest, res) => {
  const r = await botMessage(req.params.guildId, String(req.query.link ?? ""));
  if ("error" in r) return res.status(400).json({ error: r.error });
  const bot = await import("@spartacus/bot");
  const copies = await bot.broadcastCopies(r.guild.id, r.msg.id);
  const e = r.msg.embeds[0];
  res.json({
    channelId: r.msg.channelId,
    channelName: r.channelName,
    messageId: r.msg.id,
    content: r.msg.content,
    embed: e
      ? { title: e.title ?? "", description: e.description ?? "", color: e.hexColor ?? "#f97316", footer: e.footer?.text ?? "", image: e.image?.url ?? "", url: e.url ?? "" }
      : null,
    moreEmbeds: Math.max(0, r.msg.embeds.length - 1),
    copies: copies.filter((c) => c.messageId !== r.msg.id).length,
  });
});

router.put("/guilds/:guildId/bot-message", requireAuth, requireGuildPermission, async (req: AuthedRequest, res) => {
  const b = (req.body ?? {}) as { link?: unknown; content?: unknown; embed?: { title?: unknown; description?: unknown; color?: unknown; footer?: unknown; image?: unknown; url?: unknown } | null; markEdited?: unknown; allCopies?: unknown };
  const r = await botMessage(req.params.guildId, String(b.link ?? ""));
  if ("error" in r) return res.status(400).json({ error: r.error });
  const s = (v: unknown, max: number) => (typeof v === "string" ? v.slice(0, max) : "");
  let content = s(b.content, 2000).replace(/\n-# ✏️ edited .*$/u, "");
  if (b.markEdited === true) content = `${content}\n-# ✏️ edited ${new Date().toLocaleDateString("en-US", { month: "short", day: "numeric" })}`.slice(0, 2000);
  const { EmbedBuilder } = await import("discord.js");
  const embeds = [...r.msg.embeds.map((x) => EmbedBuilder.from(x))];
  if (b.embed && typeof b.embed === "object") {
    const e = new EmbedBuilder();
    const title = s(b.embed.title, 256).trim();
    const desc = s(b.embed.description, 4000).trim();
    if (title) e.setTitle(title);
    if (desc) e.setDescription(desc);
    const color = s(b.embed.color, 7);
    if (/^#[0-9a-f]{6}$/i.test(color)) e.setColor(parseInt(color.slice(1), 16));
    const footer = s(b.embed.footer, 2048).trim();
    if (footer) e.setFooter({ text: footer });
    const image = s(b.embed.image, 500).trim();
    if (/^https:\/\//.test(image)) e.setImage(image);
    const url = s(b.embed.url, 500).trim();
    if (/^https?:\/\//.test(url) && title) e.setURL(url);
    // Keep the old fields, author and thumbnail.
    const old = r.msg.embeds[0];
    if (old?.fields.length) e.setFields(old.fields);
    if (old?.author) e.setAuthor({ name: old.author.name, iconURL: old.author.iconURL ?? undefined, url: old.author.url ?? undefined });
    if (old?.thumbnail) e.setThumbnail(old.thumbnail.url);
    if (title || desc || image) embeds[0] = e;
    else embeds.shift();
  }
  if (!content.trim() && !embeds.length && !r.msg.attachments.size) return res.status(400).json({ error: "A message needs some text or an embed." });
  const targets = [r.msg];
  if (b.allCopies === true) {
    const bot = await import("@spartacus/bot");
    for (const c of await bot.broadcastCopies(r.guild.id, r.msg.id)) {
      if (c.messageId === r.msg.id) continue;
      const ch = r.guild.channels.cache.get(c.channelId);
      const m = ch && "messages" in ch ? await ch.messages.fetch(c.messageId).catch(() => null) : null;
      if (m) targets.push(m);
    }
  }
  let saved = 0;
  for (const m of targets) if (await m.edit({ content: content.trim() ? content : null, embeds, allowedMentions: { parse: [] } }).then(() => true).catch(() => false)) saved++;
  if (!saved) return res.status(400).json({ error: "Discord didn't accept that edit." });
  res.json({ ok: true, saved });
});

// ---- Forum Tools page ----

router.get("/guilds/:guildId/forum-tools/forums", requireAuth, requireGuildPermission, async (req: AuthedRequest, res) => {
  const client = getBotClient();
  if (!client) return res.status(503).json(restarting);
  const bot = await import("@spartacus/bot");
  const list = bot.forumList(client, req.params.guildId);
  if (!list) return res.status(503).json(restarting);
  res.json(list);
});

router.put("/guilds/:guildId/forum-tools/forums/:forumId/tags", requireAuth, requireGuildPermission, async (req: AuthedRequest, res) => {
  const client = getBotClient();
  if (!client) return res.status(503).json(restarting);
  const raw = Array.isArray((req.body ?? {}).tags) ? ((req.body as { tags: unknown[] }).tags as Record<string, unknown>[]) : [];
  const tags = raw
    .filter((t) => t && typeof t === "object")
    .map((t) => ({ id: typeof t.id === "string" && ID.test(t.id) ? t.id : undefined, name: typeof t.name === "string" ? t.name : "", emoji: typeof t.emoji === "string" && t.emoji.trim() ? t.emoji.trim().slice(0, 8) : null, moderated: t.moderated === true }));
  const bot = await import("@spartacus/bot");
  const r = await bot.saveForumTags(client, req.params.guildId, req.params.forumId, tags);
  if (!r.ok) return res.status(400).json({ error: r.error });
  res.json(bot.forumList(client, req.params.guildId));
});

router.post("/guilds/:guildId/forum-tools/digest/now", requireAuth, requireGuildPermission, async (req: AuthedRequest, res) => {
  const client = getBotClient();
  if (!client) return res.status(503).json(restarting);
  const bot = await import("@spartacus/bot");
  await bot.runForumDigest(client, req.params.guildId);
  res.json({ ok: true });
});

// ---- Role Tools page: drag to order ----

router.get("/guilds/:guildId/role-tools/order", requireAuth, requireGuildPermission, async (req: AuthedRequest, res) => {
  const client = getBotClient();
  if (!client) return res.status(503).json(restarting);
  const bot = await import("@spartacus/bot");
  const list = bot.roleOrder(client, req.params.guildId);
  if (!list) return res.status(503).json(restarting);
  res.json(list);
});

router.put("/guilds/:guildId/role-tools/order", requireAuth, requireGuildPermission, async (req: AuthedRequest, res) => {
  const client = getBotClient();
  if (!client) return res.status(503).json(restarting);
  const ids = Array.isArray((req.body ?? {}).ids) ? ((req.body as { ids: unknown[] }).ids.filter((x) => typeof x === "string" && ID.test(x)) as string[]) : [];
  const bot = await import("@spartacus/bot");
  const r = await bot.saveRoleOrder(client, req.params.guildId, ids);
  if (!r.ok) return res.status(400).json({ error: r.error });
  res.json(bot.roleOrder(client, req.params.guildId));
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

// ---- Poll Tools: every poll and its results (button polls and reaction polls) ----

router.get("/guilds/:guildId/poll-tools/history", requireAuth, requireGuildPermission, async (req, res) => {
  const guildId = req.params.guildId;
  const [buttons, reactions] = await Promise.all([
    prisma.buttonPoll.findMany({ where: { guildId }, orderBy: { createdAt: "desc" }, take: 200, include: { votes: { select: { choices: true } } } }),
    prisma.poll.findMany({ where: { guildId }, orderBy: { createdAt: "desc" }, take: 200, include: { votes: { select: { emoji: true, userId: true } } } }),
  ]);
  const guild = getBotClient()?.guilds.cache.get(guildId);
  const chan = (id: string) => guild?.channels.cache.get(id)?.name ?? null;
  const rows = [
    ...buttons.map((p) => {
      const counts = p.options.map((_, n) => p.votes.filter((v) => (p.kind === "ranked" ? v.choices[0] === n : v.choices.includes(n))).length);
      return { id: p.id, kind: p.kind === "ranked" ? "Ranked" : p.kind === "multi" ? "Pick several" : "Buttons", question: p.question, channelName: chan(p.channelId), createdAt: p.createdAt, closed: p.closed, anonymous: p.anonymous, voters: p.votes.length, options: p.options.map((o, n) => ({ label: o, votes: counts[n] })), outcome: p.outcome };
    }),
    ...reactions.map((p) => ({
      id: p.id,
      kind: "Reactions",
      question: p.question,
      channelName: chan(p.channelId),
      createdAt: p.createdAt,
      closed: p.closed,
      anonymous: false,
      voters: new Set(p.votes.map((v) => v.userId)).size,
      options: p.options.map((o, n) => ({ label: o, votes: p.votes.filter((v) => v.emoji === p.emojis[n]).length })),
      outcome: null,
    })),
  ].sort((a, b) => +new Date(b.createdAt) - +new Date(a.createdAt));
  res.json(rows);
});

router.post("/guilds/:guildId/poll-tools/repeat/:id/post", requireAuth, requireGuildPermission, async (req, res) => {
  const guild = getBotClient()?.guilds.cache.get(req.params.guildId);
  if (!guild) return res.status(503).json(restarting);
  const bot = await import("@spartacus/bot");
  bot.forgetTool(guild.id, "pollTools");
  const cfg = await bot.readTool(guild.id, "pollTools");
  const r = cfg.repeat.find((x) => x.id === req.params.id);
  if (!r) return res.status(404).json({ error: "Save this poll first." });
  const out = await bot.postRepeatPoll(guild, r, cfg.games);
  if ("error" in out) return res.status(400).json(out);
  res.json(out);
});

// ---- Command Rules page ----

router.get("/guilds/:guildId/cmd-rules/commands", requireAuth, requireGuildPermission, async (_req, res) => {
  const bot = await import("@spartacus/bot");
  res.json({ commands: bot.commandCatalog(), sections: bot.COMMAND_SECTIONS.map((s) => s.name) });
});

router.get("/guilds/:guildId/cmd-rules/usage", requireAuth, requireGuildPermission, async (req, res) => {
  const days = Math.max(1, Math.min(90, Number(req.query.days) || 30));
  const bot = await import("@spartacus/bot");
  const report = await bot.usageReport(req.params.guildId, days);
  const guild = getBotClient()?.guilds.cache.get(req.params.guildId);
  const name = (id: string) => guild?.members.cache.get(id)?.displayName ?? "someone";
  res.json({ ...report, used: report.used.map((u) => ({ ...u, top: u.top.map((t) => ({ name: name(t.userId), n: t.n })) })) });
});

router.post("/guilds/:guildId/cmd-rules/aliases/sync", requireAuth, requireGuildPermission, async (req, res) => {
  const guild = getBotClient()?.guilds.cache.get(req.params.guildId);
  if (!guild) return res.status(503).json(restarting);
  const bot = await import("@spartacus/bot");
  bot.forgetTool(guild.id, "cmdAliases");
  res.json({ problems: await bot.syncAliases(guild) });
});

// ---- Upkeep page ----

const upkeepGuild = (req: { params: Record<string, string> }) => getBotClient()?.guilds.cache.get(req.params.guildId);

router.get("/guilds/:guildId/upkeep/health", requireAuth, requireGuildPermission, async (req, res) => {
  const guild = upkeepGuild(req);
  if (!guild) return res.status(503).json(restarting);
  const bot = await import("@spartacus/bot");
  res.json(await bot.healthCheck(guild));
});

router.post("/guilds/:guildId/upkeep/health/fix", requireAuth, requireGuildPermission, async (req, res) => {
  const guild = upkeepGuild(req);
  if (!guild) return res.status(503).json(restarting);
  const bot = await import("@spartacus/bot");
  res.json({ fixed: await bot.fixHealth(guild) });
});

router.post("/guilds/:guildId/upkeep/kits/:id/make", requireAuth, requireGuildPermission, async (req, res) => {
  const guild = upkeepGuild(req);
  if (!guild) return res.status(503).json(restarting);
  const bot = await import("@spartacus/bot");
  bot.forgetTool(guild.id, "categoryKits");
  const out = await bot.makeKit(guild, req.params.id, String((req.body as { name?: string }).name ?? ""));
  if ("error" in out) return res.status(400).json(out);
  res.json(out);
});

router.get("/guilds/:guildId/upkeep/emojis", requireAuth, requireGuildPermission, async (req, res) => {
  const guild = upkeepGuild(req);
  if (!guild) return res.status(503).json(restarting);
  const bot = await import("@spartacus/bot");
  res.json(await bot.emojiReport(guild));
});

router.post("/guilds/:guildId/upkeep/emojis", requireAuth, requireGuildPermission, async (req, res) => {
  const guild = upkeepGuild(req);
  if (!guild) return res.status(503).json(restarting);
  const { name, image, mediaType } = req.body as { name?: string; image?: string; mediaType?: string };
  const clean = String(name ?? "").replace(/[^\w]/g, "_").slice(0, 32);
  if (clean.length < 2 || !image || !/^image\/(png|jpeg|gif|webp)$/.test(String(mediaType))) return res.status(400).json({ error: "Give a name (2+ letters) and a PNG, JPG, GIF or WEBP under 256 KB." });
  const buf = Buffer.from(image, "base64");
  if (buf.length > 256 * 1024) return res.status(400).json({ error: "Emojis must be under 256 KB." });
  const e = await guild.emojis.create({ attachment: buf, name: clean }).catch((err: Error) => err);
  if (e instanceof Error) return res.status(400).json({ error: `Discord said: ${e.message}` });
  res.json({ id: e.id });
});

router.patch("/guilds/:guildId/upkeep/emojis/:id", requireAuth, requireGuildPermission, async (req, res) => {
  const e = upkeepGuild(req)?.emojis.cache.get(req.params.id);
  if (!e) return res.status(404).json({ error: "That emoji is gone." });
  const name = String((req.body as { name?: string }).name ?? "").replace(/[^\w]/g, "_").slice(0, 32);
  if (name.length < 2) return res.status(400).json({ error: "Names need 2+ letters." });
  const ok = await e.edit({ name }).then(() => true, () => false);
  if (!ok) return res.status(400).json({ error: "Couldn't rename it. Spartacus needs Manage Expressions." });
  res.json({ ok: true });
});

router.post("/guilds/:guildId/upkeep/emojis/delete", requireAuth, requireGuildPermission, async (req, res) => {
  const guild = upkeepGuild(req);
  if (!guild) return res.status(503).json(restarting);
  const ids = ((req.body as { ids?: string[] }).ids ?? []).filter((x) => ID.test(x)).slice(0, 100);
  const stickers = ((req.body as { stickerIds?: string[] }).stickerIds ?? []).filter((x) => ID.test(x)).slice(0, 100);
  let n = 0;
  for (const id of ids) if (await guild.emojis.delete(id, "Emoji manager").then(() => true, () => false)) n++;
  for (const id of stickers) if (await guild.stickers.delete(id, "Emoji manager").then(() => true, () => false)) n++;
  res.json({ deleted: n });
});

router.get("/guilds/:guildId/upkeep/invites", requireAuth, requireGuildPermission, async (req, res) => {
  const guild = upkeepGuild(req);
  if (!guild) return res.status(503).json(restarting);
  const invites = await guild.invites.fetch().catch(() => null);
  if (!invites) return res.status(400).json({ error: "Couldn't read invites. Spartacus needs Manage Server." });
  res.json(
    [...invites.values()]
      .map((v) => ({ code: v.code, channelName: v.channel?.name ?? null, inviter: v.inviter?.username ?? null, uses: v.uses ?? 0, maxUses: v.maxUses ?? 0, createdAt: v.createdAt?.toISOString() ?? null, expiresAt: v.expiresAt?.toISOString() ?? null }))
      .sort((a, b) => b.uses - a.uses),
  );
});

router.post("/guilds/:guildId/upkeep/invites/delete", requireAuth, requireGuildPermission, async (req, res) => {
  const guild = upkeepGuild(req);
  if (!guild) return res.status(503).json(restarting);
  const codes = ((req.body as { codes?: string[] }).codes ?? []).filter((c) => /^[\w-]{2,32}$/.test(c)).slice(0, 200);
  let n = 0;
  for (const code of codes) if (await guild.invites.delete(code, "Invite manager").then(() => true, () => false)) n++;
  res.json({ deleted: n });
});

router.get("/guilds/:guildId/upkeep/compare", requireAuth, requireGuildPermission, async (req, res) => {
  const guildId = req.params.guildId;
  const load = async (id: string): Promise<Snapshot | null> => {
    if (id === "now") {
      const guild = getBotClient()?.guilds.cache.get(guildId);
      if (!guild) return null;
      return {
        roles: [...guild.roles.cache.values()].filter((r) => r.id !== guild.id).map((r) => ({ id: r.id, name: r.name, permissions: r.permissions.bitfield.toString(), color: r.color })),
        channels: [...guild.channels.cache.values()]
          .filter((c) => !c.isThread())
          .map((c) => ({
            id: c.id,
            name: c.name,
            type: c.type,
            parent_id: c.parentId,
            permission_overwrites: "permissionOverwrites" in c ? [...c.permissionOverwrites.cache.values()].map((o) => ({ id: o.id, type: o.type, allow: o.allow.bitfield.toString(), deny: o.deny.bitfield.toString() })) : [],
          })),
      };
    }
    const b = await prisma.serverBackup.findUnique({ where: { id } });
    return b && b.guildId === guildId ? (b.data as unknown as Snapshot) : null;
  };
  const [a, b] = await Promise.all([load(String(req.query.a)), load(String(req.query.b || "now"))]);
  if (!a || !b) return res.status(404).json({ error: "Pick two backups (or a backup and Now)." });
  res.json(compareSnapshots(a, b));
});

router.post("/guilds/:guildId/upkeep/bulk-role", requireAuth, requireGuildPermission, async (req, res) => {
  const guild = upkeepGuild(req);
  if (!guild) return res.status(503).json(restarting);
  const { text, roleId, give } = req.body as { text?: string; roleId?: string; give?: boolean };
  if (!text || !roleId || !ID.test(roleId)) return res.status(400).json({ error: "Paste some names and pick a role." });
  const bot = await import("@spartacus/bot");
  const out = await bot.bulkRole(guild, text, roleId, give !== false);
  if ("error" in out) return res.status(400).json(out);
  res.json(out);
});

router.get("/guilds/:guildId/upkeep/onboarding", requireAuth, requireGuildPermission, async (req, res) => {
  const guild = upkeepGuild(req);
  if (!guild) return res.status(503).json(restarting);
  const bot = await import("@spartacus/bot");
  const o = await bot.getOnboarding(guild);
  if (!o) return res.status(400).json({ error: "Couldn't read onboarding. It needs a Community server, and Spartacus needs Manage Server and Manage Roles." });
  res.json(o);
});

router.put("/guilds/:guildId/upkeep/onboarding", requireAuth, requireGuildPermission, async (req, res) => {
  const guild = upkeepGuild(req);
  if (!guild) return res.status(503).json(restarting);
  const bot = await import("@spartacus/bot");
  const err = await bot.saveOnboarding(guild, req.body as Parameters<typeof bot.saveOnboarding>[1]);
  if (err) return res.status(400).json({ error: err });
  res.json(await bot.getOnboarding(guild));
});

router.get("/guilds/:guildId/upkeep/names", requireAuth, requireGuildPermission, async (req, res) => {
  const guild = upkeepGuild(req);
  if (!guild) return res.status(503).json(restarting);
  const bot = await import("@spartacus/bot");
  bot.forgetTool(guild.id, "namingRules");
  res.json(await bot.namingCheck(guild));
});

router.post("/guilds/:guildId/upkeep/names/fix", requireAuth, requireGuildPermission, async (req, res) => {
  const guild = upkeepGuild(req);
  if (!guild) return res.status(503).json(restarting);
  const bot = await import("@spartacus/bot");
  res.json({ fixed: await bot.namingFix(guild) });
});

router.post("/guilds/:guildId/upkeep/nightly/run", requireAuth, requireGuildPermission, async (req, res) => {
  const guild = upkeepGuild(req);
  if (!guild) return res.status(503).json(restarting);
  const bot = await import("@spartacus/bot");
  bot.forgetTool(guild.id, "nightlyCleanup");
  res.json({ done: await bot.runNightly(guild) });
});

router.post("/guilds/:guildId/upkeep/report/send", requireAuth, requireGuildPermission, async (req, res) => {
  const guild = upkeepGuild(req);
  if (!guild) return res.status(503).json(restarting);
  const bot = await import("@spartacus/bot");
  bot.forgetTool(guild.id, "ownerReport");
  const err = await bot.sendOwnerReport(guild);
  if (err) return res.status(400).json({ error: err });
  res.json({ ok: true });
});

export default router;
