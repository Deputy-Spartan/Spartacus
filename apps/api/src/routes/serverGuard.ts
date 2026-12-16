import { Router } from "express";
import { prisma } from "@spartacus/db";
import { requireAuth, type AuthedRequest } from "../middleware/requireAuth";
import { requireGuildPermission } from "../middleware/requireGuildPermission";
import { getBotClient } from "../lib/botClient";
import { memberNames } from "../lib/memberNames";

// Server Guard page: alt alerts, scam links, name cleanup, shared bans,
// temp bans, staff activity board and inactive cleanup.
const router = Router();
const B = "/guilds/:guildId/server-guard";
const restarting = { error: "The bot is restarting. Try again in a minute." };
const ID = /^\d{15,21}$/;

const canManage = (perms: string) => {
  const p = BigInt(perms);
  return (p & 0x20n) !== 0n || (p & 0x8n) !== 0n;
};

const DEFAULTS = {
  staffChannelId: null as string | null,
  altAlerts: false,
  scamBlock: false,
  scamTimeoutMinutes: 60,
  nameCleanup: false,
  nameFixSymbols: true,
  nameFixFancy: true,
  nameBlockedWords: [] as string[],
  sharedBanGuildIds: [] as string[],
  shareUnbans: false,
  staffBoardChannelId: null as string | null,
  inactiveExemptRoleIds: [] as string[],
};
type Settings = typeof DEFAULTS;

async function view(req: AuthedRequest) {
  const guildId = req.params.guildId;
  const row = await prisma.serverGuardConfig.findUnique({ where: { guildId } });
  const settings: Settings = { ...DEFAULTS };
  if (row) for (const k of Object.keys(DEFAULTS) as (keyof Settings)[]) (settings as Record<string, unknown>)[k] = row[k];
  const client = getBotClient();
  // Other servers you manage that Spartacus is in: the ones bans can be shared with.
  const linkable = (req.session?.guilds ?? [])
    .filter((g) => g.id !== guildId && canManage(g.permissions) && client?.guilds.cache.has(g.id))
    .map((g) => ({ id: g.id, name: g.name, icon: g.icon, members: client?.guilds.cache.get(g.id)?.memberCount ?? null }));
  const temps = await prisma.tempBan.findMany({ where: { guildId }, orderBy: { until: "asc" }, take: 100 });
  const guild = client?.guilds.cache.get(guildId);
  const users = await Promise.all(temps.map((t) => client?.users.fetch(t.userId).catch(() => null) ?? null));
  const mods = await memberNames(guildId, temps.map((t) => t.moderatorId));
  return {
    settings,
    linkable,
    botMissing: !guild,
    tempBans: temps.map((t, i) => ({ id: t.id, userId: t.userId, name: users[i]?.username ?? t.userId, by: mods[t.moderatorId] ?? t.moderatorId, reason: t.reason, until: t.until.toISOString(), dmInvite: t.dmInvite })),
  };
}

router.get(B, requireAuth, requireGuildPermission, async (req: AuthedRequest, res) => {
  res.json(await view(req));
});

router.put(B, requireAuth, requireGuildPermission, async (req: AuthedRequest, res) => {
  const guildId = req.params.guildId;
  const b = (req.body ?? {}) as Partial<Record<keyof Settings, unknown>>;
  const id = (v: unknown) => (typeof v === "string" && ID.test(v) ? v : null);
  const ids = (v: unknown, max = 50) => (Array.isArray(v) ? [...new Set(v.filter((x): x is string => typeof x === "string" && ID.test(x)))].slice(0, max) : []);
  const allowedLinks = new Set((req.session?.guilds ?? []).filter((g) => canManage(g.permissions)).map((g) => g.id));
  const before = await prisma.serverGuardConfig.findUnique({ where: { guildId }, select: { sharedBanGuildIds: true } });
  const keptLinks = (before?.sharedBanGuildIds ?? []).filter((g) => !allowedLinks.has(g)); // linked by someone else
  const data = {
    staffChannelId: id(b.staffChannelId),
    altAlerts: b.altAlerts === true,
    scamBlock: b.scamBlock === true,
    scamTimeoutMinutes: Math.max(0, Math.min(40320, Math.round(Number(b.scamTimeoutMinutes) || 0))),
    nameCleanup: b.nameCleanup === true,
    nameFixSymbols: b.nameFixSymbols !== false,
    nameFixFancy: b.nameFixFancy !== false,
    nameBlockedWords: Array.isArray(b.nameBlockedWords)
      ? [...new Set(b.nameBlockedWords.filter((w): w is string => typeof w === "string").map((w) => w.trim().slice(0, 40)).filter((w) => w.length >= 3))].slice(0, 200)
      : [],
    // Only servers you manage too; ones you can't see any more are kept as they were.
    sharedBanGuildIds: [...new Set([...ids(b.sharedBanGuildIds, 20).filter((g) => g !== guildId && allowedLinks.has(g)), ...keptLinks])],
    shareUnbans: b.shareUnbans === true,
    staffBoardChannelId: id(b.staffBoardChannelId),
    inactiveExemptRoleIds: ids(b.inactiveExemptRoleIds),
  };
  await prisma.serverGuardConfig.upsert({ where: { guildId }, create: { guildId, ...data }, update: data });
  const { forgetGuardConfig } = await import("@spartacus/bot");
  forgetGuardConfig(guildId);
  res.json(await view(req));
});

router.post(`${B}/names/run`, requireAuth, requireGuildPermission, async (req, res) => {
  const guild = getBotClient()?.guilds.cache.get(req.params.guildId);
  if (!guild) return res.status(503).json(restarting);
  const { runNameCleanup } = await import("@spartacus/bot");
  res.json(await runNameCleanup(guild));
});

router.delete(`${B}/temp-bans/:id`, requireAuth, requireGuildPermission, async (req: AuthedRequest, res) => {
  const guildId = req.params.guildId;
  const guild = getBotClient()?.guilds.cache.get(guildId);
  if (!guild) return res.status(503).json(restarting);
  const t = await prisma.tempBan.findFirst({ where: { id: String(req.params.id), guildId } });
  if (t) {
    await prisma.tempBan.delete({ where: { id: t.id } }).catch(() => null);
    await guild.bans.remove(t.userId, `Temp ban lifted early by ${req.user!.username}`).catch(() => null);
  }
  res.json(await view(req));
});

router.get(`${B}/inactive`, requireAuth, requireGuildPermission, async (req, res) => {
  const guild = getBotClient()?.guilds.cache.get(req.params.guildId);
  if (!guild) return res.status(503).json(restarting);
  const days = [30, 60, 90, 180].includes(Number(req.query.days)) ? Number(req.query.days) : 60;
  const { inactiveList } = await import("@spartacus/bot");
  res.json(await inactiveList(guild, days));
});

router.post(`${B}/inactive`, requireAuth, requireGuildPermission, async (req: AuthedRequest, res) => {
  const guild = getBotClient()?.guilds.cache.get(req.params.guildId);
  if (!guild) return res.status(503).json(restarting);
  const days = [30, 60, 90, 180].includes(Number(req.body?.days)) ? Number(req.body.days) : 60;
  const { inactiveList, startInactiveCleanup } = await import("@spartacus/bot");
  // Only people who are really on the inactive list right now.
  const allowed = new Set((await inactiveList(guild, days)).members.map((m) => m.id));
  const userIds = (Array.isArray(req.body?.userIds) ? req.body.userIds : []).filter((x: unknown): x is string => typeof x === "string" && allowed.has(x));
  if (!userIds.length) return res.status(400).json({ error: "Nobody picked is on the inactive list." });
  res.json(await startInactiveCleanup(guild, userIds, days, req.body?.dmFirst !== false, req.user!.id));
});

router.get(`${B}/staff`, requireAuth, requireGuildPermission, async (req, res) => {
  const guild = getBotClient()?.guilds.cache.get(req.params.guildId);
  if (!guild) return res.status(503).json(restarting);
  const days = Number(req.query.days) === 30 ? 30 : 7;
  const { staffBoard } = await import("@spartacus/bot");
  res.json(await staffBoard(guild, days));
});

router.post(`${B}/staff/post`, requireAuth, requireGuildPermission, async (req, res) => {
  const guildId = req.params.guildId;
  const client = getBotClient();
  const guild = client?.guilds.cache.get(guildId);
  if (!guild) return res.status(503).json(restarting);
  const row = await prisma.serverGuardConfig.findUnique({ where: { guildId } });
  if (!row?.staffBoardChannelId) return res.status(400).json({ error: "Pick the channel for the weekly post first." });
  const ch = await client!.channels.fetch(row.staffBoardChannelId).catch(() => null);
  if (!ch?.isSendable()) return res.status(400).json({ error: "Spartacus can't post in that channel." });
  const { staffBoard, staffBoardEmbed } = await import("@spartacus/bot");
  await ch.send({ embeds: [staffBoardEmbed(await staffBoard(guild, 7))], allowedMentions: { parse: [] } });
  res.json({ ok: true });
});

export default router;
