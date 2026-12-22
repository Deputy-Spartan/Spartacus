import { Router } from "express";
import { prisma, Prisma } from "@spartacus/db";
import { LOG_GROUPS, LOG_HISTORY_DAYS } from "@spartacus/shared";
import { getBotClient } from "../lib/botClient";
import { requireAuth } from "../middleware/requireAuth";
import { requireGuildPermission } from "../middleware/requireGuildPermission";

const router = Router();

const DEFAULT_CONFIG = {
  logChannelId: null as string | null,

  // Moderation Events
  logMemberMuted: true,
  logMemberUnmuted: true,
  logModerationBan: true,
  logModerationUnban: true,

  // Message Events
  logEdits: true,
  logDeletes: true,
  logInvitePosted: false,

  // Member Events
  logNicknameChanged: false,
  logMemberBanned: true,
  logJoinsLeaves: true,
  logMemberUnbanned: true,
  logUserUpdated: false,

  // Role Events
  logRoleCreated: false,
  logRoleUpdated: false,
  logRoleDeleted: false,
  logMemberRolesChanged: false,

  // Voice Events
  logVoice: false,

  // Server Events
  logServerEdited: false,
  logEmojisUpdated: false,

  // Channel Events
  logChannelCreated: false,
  logChannelUpdated: false,
  logChannelDeleted: false,

  // From the audit log
  logKicks: true,
  logBulkDeletes: true,
  logPins: true,
  logThreads: true,
  logWebhooks: true,
  logIntegrations: true,
  logScheduledEvents: true,
  logAutoMod: true,
  logDashboardChanges: true,
  logCommands: true,
  logPolls: true,
  logReactions: false,
  logVoiceDetails: false,
  saveDeletedFiles: true,
  logGhostPings: true,
  logReviews: true,
  logMassMentions: true,
  logJoinFlags: true,
  logTimeoutEnds: true,
  logJoinInvite: true,
  logOnboarding: true,
  logServerProfiles: true,
  logVoiceTime: true,
  logSoundboard: false,
  logVoiceStatus: true,
  logPollVotes: false,
  logEventInterest: true,
  logThreadActivity: true,
  logAnnouncePublish: true,
  weeklyModReport: false,
  reportDay: 1,
  reportHour: 9,
  reportTimeZone: "America/New_York",
  logChannels: {} as Record<string, string>,

  // Ignored / Additional settings
  ignoredChannelIds: [] as string[],
  ignoreBots: true,
  hideThumbnails: false,
};

const CONFIG_KEYS = Object.keys(DEFAULT_CONFIG) as (keyof typeof DEFAULT_CONFIG)[];

router.get("/guilds/:guildId/logging", requireAuth, requireGuildPermission, async (req, res) => {
  const config = await prisma.loggingConfig.findUnique({ where: { guildId: req.params.guildId } });
  res.json(config ?? { guildId: req.params.guildId, ...DEFAULT_CONFIG });
});

router.put("/guilds/:guildId/logging", requireAuth, requireGuildPermission, async (req, res) => {
  const data: Record<string, unknown> = {};
  for (const key of CONFIG_KEYS) {
    if (req.body[key] !== undefined) data[key] = req.body[key];
  }
  if (data.reportDay !== undefined) data.reportDay = Math.min(6, Math.max(0, Math.floor(Number(data.reportDay)) || 0));
  if (data.reportHour !== undefined) data.reportHour = Math.min(23, Math.max(0, Math.floor(Number(data.reportHour)) || 0));
  if (data.reportTimeZone !== undefined) {
    const tz = String(data.reportTimeZone);
    try {
      new Intl.DateTimeFormat("en-US", { timeZone: tz });
      data.reportTimeZone = tz;
    } catch {
      delete data.reportTimeZone;
    }
  }
  for (const k of Object.keys(data)) if (typeof DEFAULT_CONFIG[k as keyof typeof DEFAULT_CONFIG] === "boolean") data[k] = data[k] === true;
  if (data.logChannels !== undefined) {
    const raw = (data.logChannels && typeof data.logChannels === "object" ? data.logChannels : {}) as Record<string, unknown>;
    const groups = new Set<string>(LOG_GROUPS.map((g) => g.id));
    data.logChannels = Object.fromEntries(Object.entries(raw).filter(([k, v]) => groups.has(k) && typeof v === "string" && /^\d{15,21}$/.test(v)));
  }

  const config = await prisma.loggingConfig.upsert({
    where: { guildId: req.params.guildId },
    create: { guildId: req.params.guildId, ...DEFAULT_CONFIG, ...data },
    update: data,
  });
  // The bot keeps settings for a few seconds; make it read the new ones now.
  void import("@spartacus/bot").then((m) => m.forgetLoggingConfig(req.params.guildId)).catch(() => null);
  res.json(config);
});

// ---- Log history ----

const PAGE = 50;

// Mentions become names so the history reads like the log channel.
function renderText(text: string, guildId: string) {
  const guild = getBotClient()?.guilds.cache.get(guildId);
  return text
    .replace(/<@!?(\d{15,21})>/g, (_, id) => {
      const m = guild?.members.cache.get(id);
      const u = m?.user ?? getBotClient()?.users.cache.get(id);
      return `@${m?.displayName ?? u?.username ?? id}`;
    })
    .replace(/<@&(\d{15,21})>/g, (_, id) => `@${guild?.roles.cache.get(id)?.name ?? "deleted role"}`)
    .replace(/<#(\d{15,21})>/g, (_, id) => `#${guild?.channels.cache.get(id)?.name ?? "deleted channel"}`)
    .replace(/<t:(\d+)(?::\w)?>/g, (_, s) => new Date(Number(s) * 1000).toISOString())
    .replace(/\[([^\]]+)\]\((https?:[^)]+)\)/g, "$1 ($2)");
}

// Names typed in the search box also find the people, roles and channels with that name.
function idsNamed(q: string, guildId: string) {
  const guild = getBotClient()?.guilds.cache.get(guildId);
  if (!guild || q.length < 2) return { users: [], roles: [], channels: [] };
  const s = q.toLowerCase().replace(/^[@#]/, "");
  return {
    users: [...guild.members.cache.values()].filter((m) => m.displayName.toLowerCase().includes(s) || m.user.username.toLowerCase().includes(s)).slice(0, 30).map((m) => m.id),
    roles: [...guild.roles.cache.values()].filter((r) => r.name.toLowerCase().includes(s)).slice(0, 10).map((r) => r.id),
    channels: [...guild.channels.cache.values()].filter((c) => c.name.toLowerCase().includes(s)).slice(0, 20).map((c) => c.id),
  };
}

router.get("/guilds/:guildId/logging/history", requireAuth, requireGuildPermission, async (req, res) => {
  const guildId = req.params.guildId;
  const q = String(req.query.q ?? "").trim().slice(0, 100);
  const group = String(req.query.group ?? "");
  const cursor = typeof req.query.cursor === "string" ? req.query.cursor : undefined;

  const where: Prisma.LogEntryWhereInput = { guildId };
  if (LOG_GROUPS.some((g) => g.id === group)) where.group = group;
  if (q) {
    const or: Prisma.LogEntryWhereInput[] = [{ text: { contains: q, mode: "insensitive" } }];
    const id = q.match(/\d{15,21}/)?.[0];
    if (id) or.push({ userIds: { has: id } }, { channelIds: { has: id } }, { text: { contains: id } });
    const named = idsNamed(q, guildId);
    if (named.users.length) or.push({ userIds: { hasSome: named.users } });
    if (named.channels.length) or.push({ channelIds: { hasSome: named.channels } });
    for (const r of named.roles) or.push({ text: { contains: `<@&${r}>` } });
    where.OR = or;
  }

  const rows = await prisma.logEntry.findMany({
    where,
    orderBy: [{ createdAt: "desc" }, { id: "desc" }],
    take: PAGE + 1,
    ...(cursor ? { cursor: { id: cursor }, skip: 1 } : {}),
  });
  const more = rows.length > PAGE;
  const page = rows.slice(0, PAGE);
  res.json({
    entries: page.map((r) => ({ id: r.id, group: r.group, kind: r.kind, createdAt: r.createdAt, text: renderText(r.text, guildId) })),
    nextCursor: more ? page[page.length - 1].id : null,
    keptDays: LOG_HISTORY_DAYS,
  });
});

export default router;
