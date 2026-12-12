import { Router } from "express";
import { prisma } from "@spartacus/db";
import {
  GAME_NAME_MAX,
  GAME_STATS_DEFAULTS,
  MAX_PROFILE_GAME_DEFS,
  cleanGameStatList,
  cleanGameType,
  describeStatLog,
  totalsFromLogs,
  type StatLogKind,
} from "@spartacus/shared";
import { requireAuth, type AuthedRequest } from "../middleware/requireAuth";
import { requireGuildPermission } from "../middleware/requireGuildPermission";
import { ownedByGuild } from "../middleware/ownedByGuild";
import { editChannelMessage } from "../lib/discordRest";

// Game Stats (Economy Hub › Profile Cards): settings, the games members can
// log, pending prison time, and each member's log (staff can undo entries).

const router = Router();

async function recompute(guildId: string, userId: string, gameId: string) {
  const logs = await prisma.playerStatLog.findMany({ where: { guildId, userId, gameId, status: "APPROVED" }, select: { kind: true, data: true, status: true, createdAt: true } });
  const t = totalsFromLogs(logs);
  await prisma.playerGameStat.upsert({ where: { guildId_userId_gameId: { guildId, userId, gameId } }, create: { guildId, userId, gameId, ...t }, update: t });
}

function logView(l: { id: string; userId: string; gameId: string; kind: string; data: unknown; imageUrl: string | null; status: string; reviewedBy: string | null; createdAt: Date }) {
  return { ...l, text: describeStatLog(l.kind as StatLogKind, l.data) };
}

router.get("/guilds/:guildId/game-stats", requireAuth, requireGuildPermission, async (req, res) => {
  const guildId = req.params.guildId;
  const [s, games, pending, players] = await Promise.all([
    prisma.gameStatsSettings.findUnique({ where: { guildId } }),
    prisma.profileGame.findMany({ where: { guildId }, orderBy: [{ sortOrder: "asc" }, { createdAt: "asc" }] }),
    prisma.playerStatLog.findMany({ where: { guildId, status: "PENDING" }, orderBy: { createdAt: "asc" }, take: 100 }),
    prisma.playerStatLog.groupBy({ by: ["userId"], where: { guildId }, _count: { _all: true }, _max: { createdAt: true }, orderBy: { _max: { createdAt: "desc" } }, take: 30 }),
  ]);
  res.json({
    settings: {
      enabled: s?.enabled ?? GAME_STATS_DEFAULTS.enabled,
      approvePrison: s?.approvePrison ?? GAME_STATS_DEFAULTS.approvePrison,
      approvalChannelId: s?.approvalChannelId ?? null,
      proofKillThreshold: s?.proofKillThreshold ?? GAME_STATS_DEFAULTS.proofKillThreshold,
    },
    games: games.map((g) => ({ id: g.id, name: g.name, type: g.type, stats: cleanGameStatList(g.stats, g.type) })),
    pending: pending.map(logView),
    players: players.map((p) => ({ userId: p.userId, entries: p._count._all, lastAt: p._max.createdAt })),
  });
});

router.put("/guilds/:guildId/game-stats/settings", requireAuth, requireGuildPermission, async (req, res) => {
  const guildId = req.params.guildId;
  const b = (req.body ?? {}) as Record<string, unknown>;
  const threshold = Number(b.proofKillThreshold);
  const data = {
    enabled: b.enabled === true,
    approvePrison: b.approvePrison !== false,
    approvalChannelId: typeof b.approvalChannelId === "string" && /^\d{5,25}$/.test(b.approvalChannelId) ? b.approvalChannelId : null,
    proofKillThreshold: Number.isFinite(threshold) ? Math.max(0, Math.min(999, Math.round(threshold))) : GAME_STATS_DEFAULTS.proofKillThreshold,
  };
  const s = await prisma.gameStatsSettings.upsert({ where: { guildId }, create: { guildId, ...data }, update: data });
  res.json({ enabled: s.enabled, approvePrison: s.approvePrison, approvalChannelId: s.approvalChannelId, proofKillThreshold: s.proofKillThreshold });
});

function gameData(b: Record<string, unknown>) {
  const type = cleanGameType(b.type);
  const name = typeof b.name === "string" ? b.name.replace(/\s+/g, " ").trim().slice(0, GAME_NAME_MAX) : "";
  return { name, type, stats: cleanGameStatList(b.stats, type) };
}

router.post("/guilds/:guildId/game-stats/games", requireAuth, requireGuildPermission, async (req, res) => {
  const guildId = req.params.guildId;
  const data = gameData(req.body ?? {});
  if (!data.name) return res.status(400).json({ error: "Give the game a name." });
  const count = await prisma.profileGame.count({ where: { guildId } });
  if (count >= MAX_PROFILE_GAME_DEFS) return res.status(400).json({ error: `Up to ${MAX_PROFILE_GAME_DEFS} games.` });
  const g = await prisma.profileGame.create({ data: { guildId, ...data, sortOrder: count } });
  res.status(201).json({ id: g.id, name: g.name, type: g.type, stats: g.stats });
});

router.patch("/guilds/:guildId/game-stats/games/:id", requireAuth, requireGuildPermission, ownedByGuild("profileGame"), async (req, res) => {
  const data = gameData(req.body ?? {});
  if (!data.name) return res.status(400).json({ error: "Give the game a name." });
  const g = await prisma.profileGame.update({ where: { id: req.params.id }, data });
  res.json({ id: g.id, name: g.name, type: g.type, stats: g.stats });
});

// Removing a game removes everything logged for it.
router.delete("/guilds/:guildId/game-stats/games/:id", requireAuth, requireGuildPermission, ownedByGuild("profileGame"), async (req, res) => {
  const { guildId, id } = req.params;
  await prisma.$transaction([
    prisma.playerStatLog.deleteMany({ where: { guildId, gameId: id } }),
    prisma.playerGameStat.deleteMany({ where: { guildId, gameId: id } }),
    prisma.profileGame.delete({ where: { id } }),
  ]);
  res.status(204).send();
});

router.get("/guilds/:guildId/game-stats/logs", requireAuth, requireGuildPermission, async (req, res) => {
  const userId = typeof req.query.userId === "string" ? req.query.userId : "";
  if (!/^\d{5,25}$/.test(userId)) return res.status(400).json({ error: "Pick a member." });
  const logs = await prisma.playerStatLog.findMany({ where: { guildId: req.params.guildId, userId }, orderBy: { createdAt: "desc" }, take: 100 });
  res.json(logs.map(logView));
});

// Approve or deny a pending entry from the dashboard; the Discord approval
// message (if any) is updated to match.
router.post("/guilds/:guildId/game-stats/logs/:id/:decision(approve|deny)", requireAuth, requireGuildPermission, ownedByGuild("playerStatLog"), async (req: AuthedRequest, res) => {
  const approve = req.params.decision === "approve";
  const reviewer = req.user?.id ?? req.session?.id ?? null;
  const r = await prisma.playerStatLog.updateMany({ where: { id: req.params.id, status: "PENDING" }, data: { status: approve ? "APPROVED" : "DENIED", reviewedBy: reviewer } });
  if (!r.count) return res.status(409).json({ error: "Someone already reviewed this one." });
  const log = await prisma.playerStatLog.findUniqueOrThrow({ where: { id: req.params.id } });
  if (approve) await recompute(log.guildId, log.userId, log.gameId);
  if (log.approvalChannelId && log.approvalMessageId) {
    await editChannelMessage(log.approvalChannelId, log.approvalMessageId, {
      embeds: [{ title: approve ? "Stats approved" : "Stats denied", description: `<@${log.userId}>\n${describeStatLog(log.kind, log.data)}`, color: approve ? 0x22c55e : 0xef4444, footer: { text: `${approve ? "Approved" : "Denied"} on the dashboard` } }],
      components: [],
    }).catch(() => null);
  }
  res.json(logView(log));
});

// Undo: the entry is removed and the member's totals rebuilt.
router.delete("/guilds/:guildId/game-stats/logs/:id", requireAuth, requireGuildPermission, ownedByGuild("playerStatLog"), async (req, res) => {
  const log = await prisma.playerStatLog.delete({ where: { id: req.params.id } });
  await recompute(log.guildId, log.userId, log.gameId);
  if (log.status === "PENDING" && log.approvalChannelId && log.approvalMessageId) {
    await editChannelMessage(log.approvalChannelId, log.approvalMessageId, { components: [], content: "Removed on the dashboard." }).catch(() => null);
  }
  res.status(204).send();
});

export default router;
