import { Router } from "express";
import { prisma } from "@spartacus/db";
import { cleanMemberTools, cleanStaffTools, countRuns, monthStart, type MemberToolsSettings, type StaffToolsSettings } from "@spartacus/shared";
import { requireAuth } from "../middleware/requireAuth";
import { requireGuildPermission } from "../middleware/requireGuildPermission";
import { getBotClient } from "../lib/botClient";
import { deleteChannelMessage } from "../lib/discordRest";
import { memberNames } from "../lib/memberNames";

// Member Tools (/split, /find, 🔖), Staff Tools (lookup, notes, inbox) and
// the Alert Buttons run stats. Saving never posts; "post" does.
const router = Router();
const M = "/guilds/:guildId/member-tools";
const S = "/guilds/:guildId/staff-tools";

// ---- Member Tools ----

async function memberView(guildId: string, panelError: string | null = null) {
  const row = await prisma.memberToolsConfig.findUnique({ where: { guildId } });
  const settings: MemberToolsSettings = cleanMemberTools((row ?? {}) as unknown as Record<string, unknown>);
  return { settings, posted: !!row?.findMessageId, panelError };
}

router.get(M, requireAuth, requireGuildPermission, async (req, res) => {
  res.json(await memberView(req.params.guildId));
});

router.put(M, requireAuth, requireGuildPermission, async (req, res) => {
  const guildId = req.params.guildId;
  const s = cleanMemberTools((req.body ?? {}) as Record<string, unknown>);
  const before = await prisma.memberToolsConfig.findUnique({ where: { guildId } });
  const moved = (before?.findChannelId ?? null) !== s.findChannelId;
  if (moved && before?.findChannelId && before.findMessageId) await deleteChannelMessage(before.findChannelId, before.findMessageId).catch(() => null);
  const data = { ...s, findTopics: s.findTopics as unknown as object[], ...(moved ? { findMessageId: null } : {}) };
  await prisma.memberToolsConfig.upsert({ where: { guildId }, create: { guildId, ...data }, update: data });
  res.json(await memberView(guildId));
});

router.post(`${M}/post`, requireAuth, requireGuildPermission, async (req, res) => {
  const guildId = req.params.guildId;
  const client = getBotClient();
  if (!client) return res.status(503).json({ error: "The bot is restarting. Try again in a minute." });
  const { syncFindPanel } = await import("@spartacus/bot");
  const panelError = await syncFindPanel(client, guildId).catch((e: Error) => e.message);
  res.json(await memberView(guildId, panelError));
});

// ---- Staff Tools ----

async function staffView(guildId: string, panelError: string | null = null) {
  const [row, notes, noteCount] = await Promise.all([
    prisma.staffToolsConfig.findUnique({ where: { guildId } }),
    prisma.staffNote.findMany({ where: { guildId }, orderBy: { createdAt: "desc" }, take: 30 }),
    prisma.staffNote.count({ where: { guildId } }),
  ]);
  const settings: StaffToolsSettings = cleanStaffTools((row ?? {}) as unknown as Record<string, unknown>);
  const names = await memberNames(guildId, notes.flatMap((n) => [n.userId, n.authorId]));
  return {
    settings,
    posted: !!row?.inboxMessageId,
    panelError,
    noteCount,
    notes: notes.map((n) => ({ id: n.id, userId: n.userId, authorId: n.authorId, text: n.text, createdAt: n.createdAt.toISOString() })),
    names,
  };
}

router.get(S, requireAuth, requireGuildPermission, async (req, res) => {
  res.json(await staffView(req.params.guildId));
});

router.put(S, requireAuth, requireGuildPermission, async (req, res) => {
  const guildId = req.params.guildId;
  const s = cleanStaffTools((req.body ?? {}) as Record<string, unknown>);
  const before = await prisma.staffToolsConfig.findUnique({ where: { guildId } });
  const moved = (before?.inboxChannelId ?? null) !== s.inboxChannelId;
  if (moved && before?.inboxChannelId && before.inboxMessageId) await deleteChannelMessage(before.inboxChannelId, before.inboxMessageId).catch(() => null);
  const data = { inboxChannelId: s.inboxChannelId, inboxKinds: s.inboxKinds, ...(moved ? { inboxMessageId: null } : {}) };
  await prisma.staffToolsConfig.upsert({ where: { guildId }, create: { guildId, ...data }, update: data });
  res.json(await staffView(guildId));
});

router.post(`${S}/post`, requireAuth, requireGuildPermission, async (req, res) => {
  const guildId = req.params.guildId;
  const client = getBotClient();
  if (!client) return res.status(503).json({ error: "The bot is restarting. Try again in a minute." });
  const { syncInbox } = await import("@spartacus/bot");
  const panelError = await syncInbox(client, guildId, true).catch((e: Error) => e.message);
  res.json(await staffView(guildId, panelError));
});

router.delete(`${S}/notes/:noteId`, requireAuth, requireGuildPermission, async (req, res) => {
  const guildId = req.params.guildId;
  await prisma.staffNote.deleteMany({ where: { id: String(req.params.noteId), guildId } });
  res.json(await staffView(guildId));
});

// ---- Alert Buttons run stats ----

router.get("/guilds/:guildId/raid-alerts/run-stats", requireAuth, requireGuildPermission, async (req, res) => {
  const guildId = req.params.guildId;
  const alerts = await prisma.raidAlert.findMany({ where: { guildId, createdAt: { gte: monthStart() } }, select: { reporterId: true, coming: true } });
  const top = countRuns(alerts).slice(0, 10);
  const [names, snoozed] = await Promise.all([memberNames(guildId, top.map((t) => t.userId)), prisma.alertSnooze.count({ where: { guildId } })]);
  res.json({ top, names, alerts: alerts.length, snoozed });
});

export default router;
