import { Router, type Response } from "express";
import { prisma } from "@spartacus/db";
import { requireAuth, type AuthedRequest } from "../middleware/requireAuth";
import { requireGuildPermission } from "../middleware/requireGuildPermission";
import { getBotClient } from "../lib/botClient";

const router = Router();
const base = "/guilds/:guildId/role-manager";

// The guild through the bot, plus who's acting, so their own top role counts.
async function context(req: AuthedRequest, res: Response) {
  const client = getBotClient();
  if (!client) {
    res.status(503).json({ error: "The bot isn't connected right now — try again in a moment." });
    return null;
  }
  const guild = await client.guilds.fetch(req.params.guildId).catch(() => null);
  if (!guild) {
    res.status(404).json({ error: "Spartacus isn't in this server." });
    return null;
  }
  const id = req.session?.id ?? req.user?.id ?? "";
  const member = await guild.members.fetch(id).catch(() => null);
  const actor = { id, name: req.session?.username ?? "Dashboard", isOwner: guild.ownerId === id, member };
  const bot = await import("@spartacus/bot");
  return { guild, actor, bot };
}

const memberJson = (m: { id: string; displayName: string; user: { username: string; bot: boolean; displayAvatarURL: () => string }; joinedTimestamp: number | null; roles: { cache: Map<string, unknown> } }, guildId: string) => ({
  id: m.id,
  displayName: m.displayName,
  username: m.user.username,
  avatar: m.user.displayAvatarURL(),
  bot: m.user.bot,
  joinedAt: m.joinedTimestamp ? new Date(m.joinedTimestamp).toISOString() : null,
  roleIds: [...m.roles.cache.keys()].filter((r) => r !== guildId),
});

router.get(base, requireAuth, requireGuildPermission, async (req: AuthedRequest, res) => {
  const ctx = await context(req, res);
  if (!ctx) return;
  const cfg = await prisma.roleManagerConfig.findUnique({ where: { guildId: ctx.guild.id } });
  const roles = await ctx.guild.roles.fetch();
  const list = await Promise.all(
    [...roles.values()]
      .filter((r) => r.id !== ctx.guild.id)
      .sort((a, b) => b.position - a.position)
      .map(async (r) => ({
        id: r.id,
        name: r.name,
        color: r.hexColor === "#000000" ? null : r.hexColor,
        managed: r.managed,
        powerful: ctx.bot.isPowerful(r),
        blocked: await ctx.bot.roleBlockReason(ctx.guild, r, ctx.actor, cfg?.hiddenRoleIds ?? []),
      })),
  );
  res.json({
    config: { staffRoleIds: cfg?.staffRoleIds ?? [], logChannelId: cfg?.logChannelId ?? null, hiddenRoleIds: cfg?.hiddenRoleIds ?? [] },
    roles: list,
    isOwner: ctx.actor.isOwner,
  });
});

router.put(base, requireAuth, requireGuildPermission, async (req: AuthedRequest, res) => {
  const ids = (v: unknown) => (Array.isArray(v) ? v.filter((x): x is string => typeof x === "string" && /^\d+$/.test(x)).slice(0, 100) : []);
  const { staffRoleIds, logChannelId, hiddenRoleIds } = req.body ?? {};
  const data = {
    staffRoleIds: ids(staffRoleIds),
    hiddenRoleIds: ids(hiddenRoleIds),
    logChannelId: typeof logChannelId === "string" && /^\d+$/.test(logChannelId) ? logChannelId : null,
  };
  const cfg = await prisma.roleManagerConfig.upsert({ where: { guildId: req.params.guildId }, create: { guildId: req.params.guildId, ...data }, update: data });
  res.json(cfg);
});

router.get(`${base}/members`, requireAuth, requireGuildPermission, async (req: AuthedRequest, res) => {
  const ctx = await context(req, res);
  if (!ctx) return;
  // ?all=1: everyone in the server (the dashboard lists them all and checks again every so often, so people who leave drop off).
  if (req.query.all === "1") {
    const out: ReturnType<typeof memberJson>[] = [];
    let after: string | undefined;
    for (let page = 0; page < 10; page++) {
      const batch = await ctx.guild.members.list({ limit: 1000, after, cache: false }).catch(() => null);
      if (!batch) break;
      for (const m of batch.values()) out.push(memberJson(m, ctx.guild.id));
      if (batch.size < 1000) break;
      after = batch.lastKey();
    }
    const timed = await prisma.timedRole.findMany({ where: { guildId: ctx.guild.id }, select: { userId: true, roleId: true, expiresAt: true } });
    const byUser = new Map<string, Array<{ roleId: string; expiresAt: string }>>();
    for (const r of timed) byUser.set(r.userId, [...(byUser.get(r.userId) ?? []), { roleId: r.roleId, expiresAt: r.expiresAt.toISOString() }]);
    out.sort((a, b) => a.displayName.localeCompare(b.displayName));
    return res.json(out.map((m) => ({ ...m, timed: byUser.get(m.id) ?? [] })));
  }
  const q = String(req.query.q ?? "").trim().slice(0, 100);
  if (!q) return res.json([]);
  if (/^\d{15,25}$/.test(q)) {
    const m = await ctx.guild.members.fetch(q).catch(() => null);
    return res.json(m ? [memberJson(m, ctx.guild.id)] : []);
  }
  const found = await ctx.guild.members.search({ query: q, limit: 25 }).catch(() => null);
  res.json([...(found?.values() ?? [])].map((m) => memberJson(m, ctx.guild.id)));
});

router.get(`${base}/members/:userId`, requireAuth, requireGuildPermission, async (req: AuthedRequest, res) => {
  const ctx = await context(req, res);
  if (!ctx) return;
  const m = await ctx.guild.members.fetch(req.params.userId).catch(() => null);
  if (!m) return res.status(404).json({ error: "That member isn't in the server." });
  const timed = await prisma.timedRole.findMany({ where: { guildId: ctx.guild.id, userId: m.id } });
  res.json({ ...memberJson(m, ctx.guild.id), timed: timed.map((t) => ({ roleId: t.roleId, expiresAt: t.expiresAt.toISOString() })) });
});

router.post(`${base}/members/:userId/roles`, requireAuth, requireGuildPermission, async (req: AuthedRequest, res) => {
  const ctx = await context(req, res);
  if (!ctx) return;
  const { roleId, action, minutes } = req.body ?? {};
  if (typeof roleId !== "string" || (action !== "GIVE" && action !== "TAKE")) return res.status(400).json({ error: "Pick a role and give or take." });
  const mins = Number.isFinite(Number(minutes)) && Number(minutes) > 0 ? Math.min(525_600, Math.round(Number(minutes))) : null;
  const result = await ctx.bot.changeRole(ctx.guild, req.params.userId, roleId, action, ctx.actor, "DASHBOARD", action === "GIVE" ? mins : null);
  if (!result.ok) return res.status(400).json({ error: result.message });
  res.json(result);
});

function readFilter(body: Record<string, unknown>) {
  const f = (body.filter ?? {}) as Record<string, unknown>;
  return {
    who: f.who === "has" || f.who === "missing" ? f.who : "everyone",
    filterRoleId: typeof f.filterRoleId === "string" ? f.filterRoleId : null,
    joinedWithinDays: Number(f.joinedWithinDays) > 0 ? Math.min(3650, Math.round(Number(f.joinedWithinDays))) : null,
    includeBots: f.includeBots === true,
    // Ticked members on the dashboard, instead of the filters above.
    userIds: Array.isArray(f.userIds) ? f.userIds.filter((x): x is string => typeof x === "string" && /^\d{15,25}$/.test(x)).slice(0, 1000) : null,
    // Give it for this long (a timed role), up to a year.
    minutes: Number(f.minutes) > 0 ? Math.min(525_600, Math.round(Number(f.minutes))) : null,
  } as const;
}

router.post(`${base}/bulk/preview`, requireAuth, requireGuildPermission, async (req: AuthedRequest, res) => {
  const ctx = await context(req, res);
  if (!ctx) return;
  const { roleId, action } = req.body ?? {};
  if (typeof roleId !== "string" || (action !== "GIVE" && action !== "TAKE")) return res.status(400).json({ error: "Pick a role and give or take." });
  const role = await ctx.guild.roles.fetch(roleId).catch(() => null);
  if (!role) return res.status(400).json({ error: "That role doesn't exist anymore." });
  const blocked = await ctx.bot.roleBlockReason(ctx.guild, role, ctx.actor);
  const targets = await ctx.bot.bulkTargets(ctx.guild, roleId, action, readFilter(req.body));
  res.json({ count: targets.length, sample: targets.slice(0, 50).map((m) => m.displayName), blocked });
});

router.post(`${base}/bulk`, requireAuth, requireGuildPermission, async (req: AuthedRequest, res) => {
  const ctx = await context(req, res);
  if (!ctx) return;
  const { roleId, action } = req.body ?? {};
  if (typeof roleId !== "string" || (action !== "GIVE" && action !== "TAKE")) return res.status(400).json({ error: "Pick a role and give or take." });
  const result = await ctx.bot.startBulk(ctx.guild, roleId, action, readFilter(req.body), ctx.actor);
  if (!result.ok) return res.status(400).json({ error: result.message });
  res.json(result);
});

router.get(`${base}/bulk`, requireAuth, requireGuildPermission, async (req: AuthedRequest, res) => {
  const jobs = await prisma.bulkRoleJob.findMany({ where: { guildId: req.params.guildId }, orderBy: { createdAt: "desc" }, take: 10 });
  res.json(jobs.map(({ changedIds, ...j }) => ({ ...j, changedCount: changedIds.length })));
});

router.post(`${base}/bulk/:jobId/undo`, requireAuth, requireGuildPermission, async (req: AuthedRequest, res) => {
  const ctx = await context(req, res);
  if (!ctx) return;
  const result = await ctx.bot.undoBulk(ctx.guild, req.params.jobId, ctx.actor);
  if (!result.ok) return res.status(400).json({ error: result.message });
  res.json(result);
});

router.get(`${base}/timed`, requireAuth, requireGuildPermission, async (req: AuthedRequest, res) => {
  const ctx = await context(req, res);
  if (!ctx) return;
  const rows = await prisma.timedRole.findMany({ where: { guildId: ctx.guild.id }, orderBy: { expiresAt: "asc" }, take: 200 });
  const names = new Map<string, string>();
  const gone = new Set<string>();
  for (const r of rows) {
    if (names.has(r.userId) || gone.has(r.userId)) continue;
    // 10007 = Unknown Member: they left. Any other error: keep them (Discord hiccup).
    const m = await ctx.guild.members.fetch(r.userId).catch((e: { code?: number }) => (e?.code === 10007 ? "gone" : null));
    if (m === "gone") gone.add(r.userId);
    else names.set(r.userId, m?.displayName ?? r.userId);
  }
  // Left the server: their timers are cleared, and they're not listed.
  if (gone.size) await prisma.timedRole.deleteMany({ where: { guildId: ctx.guild.id, userId: { in: [...gone] } } }).catch(() => null);
  res.json(rows.filter((r) => names.has(r.userId)).map((r) => ({ id: r.id, userId: r.userId, displayName: names.get(r.userId), roleId: r.roleId, expiresAt: r.expiresAt.toISOString() })));
});

// Many timed roles at once: end them now, or add time.
router.post(`${base}/timed/bulk`, requireAuth, requireGuildPermission, async (req: AuthedRequest, res) => {
  const ctx = await context(req, res);
  if (!ctx) return;
  const { ids, op, minutes } = req.body ?? {};
  if (!Array.isArray(ids) || (op !== "END" && op !== "EXTEND")) return res.status(400).json({ error: "Pick some timed roles first." });
  const result = await ctx.bot.changeTimedMany(ctx.guild, ids.filter((x): x is string => typeof x === "string"), op, Math.min(525_600, Math.round(Number(minutes) || 0)), ctx.actor);
  if (!result.ok) return res.status(400).json({ error: result.message });
  res.json(result);
});

// Ends a timed role now, taking the role.
router.delete(`${base}/timed/:id`, requireAuth, requireGuildPermission, async (req: AuthedRequest, res) => {
  const ctx = await context(req, res);
  if (!ctx) return;
  const t = await prisma.timedRole.findUnique({ where: { id: req.params.id } });
  if (!t || t.guildId !== ctx.guild.id) return res.status(404).json({ error: "Not found." });
  const result = await ctx.bot.changeRole(ctx.guild, t.userId, t.roleId, "TAKE", ctx.actor, "DASHBOARD");
  if (!result.ok) return res.status(400).json({ error: result.message });
  res.json(result);
});

router.get(`${base}/history`, requireAuth, requireGuildPermission, async (req: AuthedRequest, res) => {
  const rows = await prisma.roleChangeLog.findMany({ where: { guildId: req.params.guildId }, orderBy: { createdAt: "desc" }, take: 200 });
  res.json(rows);
});

export default router;
