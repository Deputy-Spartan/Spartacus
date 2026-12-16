import { Router } from "express";
import { prisma } from "@spartacus/db";
import { requireAuth, type AuthedRequest } from "../middleware/requireAuth";
import { requireGuildPermission } from "../middleware/requireGuildPermission";
import { getBotClient } from "../lib/botClient";
import { memberNames } from "../lib/memberNames";

// Lockdown, the Restore list (deleted roles and channels) and the Member file.
const router = Router();

function liveGuild(guildId: string) {
  const client = getBotClient();
  return client?.guilds.cache.get(guildId) ?? null;
}
const restarting = { error: "The bot is restarting. Try again in a minute." };

// ---- Lockdown ----

async function lockdownView(guildId: string) {
  const { lockdownState } = await import("@spartacus/bot");
  const st = await lockdownState(guildId);
  if (!st) return { locked: false as const };
  const ids = Object.keys(st.channels);
  const names = await memberNames(guildId, st.by ? [st.by] : []);
  return {
    locked: true as const,
    by: st.by ? names[st.by] ?? st.by : "Spartacus (raid detected)",
    reason: st.reason,
    at: st.at,
    scope: st.scope,
    channelIds: ids.slice(0, 50),
    channelCount: ids.length,
    pausedInvites: st.pausedInvites,
  };
}

router.get("/guilds/:guildId/lockdown", requireAuth, requireGuildPermission, async (req, res) => {
  res.json(await lockdownView(req.params.guildId));
});

router.post("/guilds/:guildId/lockdown", requireAuth, requireGuildPermission, async (req: AuthedRequest, res) => {
  const guildId = req.params.guildId;
  const guild = liveGuild(guildId);
  if (!guild) return res.status(503).json(restarting);
  const b = (req.body ?? {}) as { reason?: unknown; channelIds?: unknown; pauseInvites?: unknown; noticeChannelId?: unknown };
  const channelIds = Array.isArray(b.channelIds) ? b.channelIds.filter((x): x is string => typeof x === "string" && /^\d{15,21}$/.test(x)).slice(0, 100) : [];
  const { startLockdown } = await import("@spartacus/bot");
  const r = await startLockdown(guild, {
    byUserId: req.user!.id,
    reason: typeof b.reason === "string" ? b.reason.slice(0, 300) : "",
    channelIds,
    pauseInvites: b.pauseInvites === true,
    noticeChannelId: typeof b.noticeChannelId === "string" && /^\d{15,21}$/.test(b.noticeChannelId) ? b.noticeChannelId : null,
  });
  res.json({ ...r, view: await lockdownView(guildId) });
});

router.post("/guilds/:guildId/lockdown/end", requireAuth, requireGuildPermission, async (req: AuthedRequest, res) => {
  const guildId = req.params.guildId;
  const guild = liveGuild(guildId);
  if (!guild) return res.status(503).json(restarting);
  const { endLockdown } = await import("@spartacus/bot");
  const r = await endLockdown(guild, req.user!.id);
  res.json({ ...r, view: await lockdownView(guildId) });
});

// ---- Restore ----

async function deletedView(guildId: string) {
  const rows = await prisma.deletedThing.findMany({ where: { guildId }, orderBy: { deletedAt: "desc" }, take: 50 });
  const names = await memberNames(guildId, rows.map((r) => r.restoredBy).filter((x): x is string => !!x));
  return rows.map((r) => {
    const d = r.data as { type?: number; color?: number };
    return {
      id: r.id,
      kind: r.kind,
      name: r.name,
      channelType: typeof d.type === "number" ? d.type : null,
      color: typeof d.color === "number" && d.color ? `#${d.color.toString(16).padStart(6, "0")}` : null,
      holders: r.holderIds.length,
      deletedAt: r.deletedAt.toISOString(),
      restoredAt: r.restoredAt?.toISOString() ?? null,
      restoredBy: r.restoredBy ? names[r.restoredBy] ?? r.restoredBy : null,
    };
  });
}

router.get("/guilds/:guildId/restore", requireAuth, requireGuildPermission, async (req, res) => {
  res.json(await deletedView(req.params.guildId));
});

router.post("/guilds/:guildId/restore/:id", requireAuth, requireGuildPermission, async (req: AuthedRequest, res) => {
  const guildId = req.params.guildId;
  const client = getBotClient();
  if (!client?.guilds.cache.has(guildId)) return res.status(503).json(restarting);
  const { restoreThing } = await import("@spartacus/bot");
  const r = await restoreThing(client, guildId, String(req.params.id), req.user!.id, req.user!.username);
  res.json({ ...r, list: await deletedView(guildId) });
});

// ---- Member file ----

router.get("/guilds/:guildId/member-file/:userId", requireAuth, requireGuildPermission, async (req, res) => {
  const guildId = req.params.guildId;
  const userId = String(req.params.userId);
  if (!/^\d{15,21}$/.test(userId)) return res.status(400).json({ error: "That isn't a Discord member." });
  const guild = liveGuild(guildId);
  if (!guild) return res.status(503).json(restarting);
  const { memberFile } = await import("@spartacus/bot");
  const file = await memberFile(guild, userId);
  if (!file) return res.status(404).json({ error: "Couldn't find that Discord account." });
  // Names for everyone mentioned: moderators, note authors, inviter, people in the history.
  const ids = new Set<string>([...file.cases.map((c) => c.moderatorId), ...file.notes.map((n) => n.authorId), ...(file.invitedBy ? [file.invitedBy] : [])]);
  for (const h of file.history) for (const m of h.text.matchAll(/<@!?(\d{15,21})>/g)) ids.add(m[1]);
  for (const f of file.flags) for (const m of f.matchAll(/<@!?(\d{15,21})>/g)) ids.add(m[1]);
  const names = await memberNames(guildId, [...ids].slice(0, 200));
  const channels: Record<string, string> = {};
  const roles: Record<string, string> = {};
  for (const h of file.history) {
    for (const m of h.text.matchAll(/<#(\d{15,21})>/g)) channels[m[1]] = guild.channels.cache.get(m[1])?.name ?? "deleted-channel";
    for (const m of h.text.matchAll(/<@&(\d{15,21})>/g)) roles[m[1]] = guild.roles.cache.get(m[1])?.name ?? "deleted-role";
  }
  res.json({ ...file, names, channels, roleNames: roles });
});

router.post("/guilds/:guildId/member-file/:userId/notes", requireAuth, requireGuildPermission, async (req: AuthedRequest, res) => {
  const text = typeof req.body?.text === "string" ? req.body.text.trim().slice(0, 1000) : "";
  if (!text) return res.status(400).json({ error: "Write the note first." });
  await prisma.staffNote.create({ data: { guildId: req.params.guildId, userId: String(req.params.userId), authorId: req.user!.id, text } });
  res.json({ ok: true });
});

const ACTIONS = new Set(["warn", "timeout", "untimeout", "kick", "ban"]);

router.post("/guilds/:guildId/member-file/:userId/action", requireAuth, requireGuildPermission, async (req: AuthedRequest, res) => {
  const guild = liveGuild(req.params.guildId);
  if (!guild) return res.status(503).json(restarting);
  const action = String(req.body?.action ?? "");
  if (!ACTIONS.has(action)) return res.status(400).json({ error: "Unknown action." });
  const { memberAction } = await import("@spartacus/bot");
  const r = await memberAction(
    guild,
    req.user!.id,
    String(req.params.userId),
    action as "warn",
    typeof req.body?.reason === "string" ? req.body.reason : "",
    Number(req.body?.minutes) || 60,
  ).catch((e: Error) => ({ ok: false, message: e.message || "Discord refused it." }));
  res.json(r);
});

export default router;
