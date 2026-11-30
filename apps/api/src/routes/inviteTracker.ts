import { Router } from "express";
import { Prisma, prisma, type InviteTrackerConfig } from "@spartacus/db";
import {
  INVITE_REPLY_DEFAULT,
  INVITE_SUBS,
  INVITE_SUB_INFO,
  cleanInviteCommandName,
  cleanInviteSubs,
  inviteJoinStatus,
  nextInviteGoal,
  tallyInvites,
  type InviteGoalLike,
  type InviteRules,
} from "@spartacus/shared";
import { requireAuth } from "../middleware/requireAuth";
import { requireGuildPermission } from "../middleware/requireGuildPermission";
import { createGuildApplicationCommand, deleteGuildApplicationCommand, getGlobalCommandNames } from "../lib/discordRest";

// Invite Tracker: settings, goals, the /invites command, and what's happened.
const router = Router();
const base = "/guilds/:guildId/invite-tracker";
const snowflake = (v: unknown) => (typeof v === "string" && /^\d{15,25}$/.test(v) ? v : null);
const idList = (v: unknown) => (Array.isArray(v) ? v.filter((x): x is string => typeof x === "string" && /^\d{15,25}$/.test(x)).slice(0, 25) : []);
const int = (v: unknown, min: number, max: number, fallback: number) => (Number.isFinite(Number(v)) ? Math.max(min, Math.min(max, Math.round(Number(v)))) : fallback);
const text = (v: unknown, max: number) => (typeof v === "string" && v.trim() ? v.trim().slice(0, max) : null);
const rulesOf = (c: InviteTrackerConfig): InviteRules => ({ minAccountDays: c.minAccountDays, countLeft: c.countLeft, countRejoins: c.countRejoins });

async function getConfig(guildId: string) {
  return prisma.inviteTrackerConfig.upsert({ where: { guildId }, create: { guildId }, update: {} });
}

function commandBody(c: InviteTrackerConfig) {
  const subs = cleanInviteSubs(c.subs);
  return {
    name: c.commandName,
    description: c.commandDesc.slice(0, 100) || "See your invites",
    options: INVITE_SUBS.filter((s) => subs[s]).map((s) => ({
      type: 1, // a sub-command
      name: s,
      description: INVITE_SUB_INFO[s].desc,
      ...(s === "user" ? { options: [{ type: 6, name: "member", description: "Who to look up", required: true }] } : {}),
    })),
  };
}

// Puts the command in Discord (or replaces it after a rename). Returns a problem to show, if any.
async function syncCommand(c: InviteTrackerConfig): Promise<string | null> {
  if (c.discordCommandId) await deleteGuildApplicationCommand(c.guildId, c.discordCommandId);
  const r = await createGuildApplicationCommand(c.guildId, commandBody(c) as never);
  if ("error" in r) {
    await prisma.inviteTrackerConfig.update({ where: { guildId: c.guildId }, data: { discordCommandId: null } });
    return "Discord didn't accept the command. Make sure Spartacus is in the server with the applications.commands permission.";
  }
  await prisma.inviteTrackerConfig.update({ where: { guildId: c.guildId }, data: { discordCommandId: r.id } });
  return null;
}

// Another command already using this name?
async function nameTaken(guildId: string, name: string): Promise<string | null> {
  if ((await getGlobalCommandNames()).has(name)) return `/${name} is one of Spartacus's built-in commands. Pick another name.`;
  if (await prisma.customSlashCommand.findUnique({ where: { guildId_name: { guildId, name } } })) return `You already have a custom command called /${name}.`;
  if (await prisma.lfgCommand.findUnique({ where: { guildId_trigger: { guildId, trigger: name } } })) return `An LFG command is already called /${name}.`;
  return null;
}

router.get(base, requireAuth, requireGuildPermission, async (req, res) => {
  const guildId = req.params.guildId;
  let config = await getConfig(guildId);
  const on = (await prisma.moduleToggle.findUnique({ where: { guildId_key: { guildId, key: "INVITE_TRACKING" } } }))?.enabled ?? false;
  let commandNote: string | null = null;
  if (on && !config.discordCommandId) {
    commandNote = await syncCommand(config);
    config = await getConfig(guildId);
  }
  const [goals, joins, uses, rewards, giveaways] = await Promise.all([
    prisma.inviteGoal.findMany({ where: { guildId }, orderBy: [{ position: "asc" }, { createdAt: "asc" }] }),
    prisma.inviteJoin.findMany({ where: { guildId }, orderBy: { joinedAt: "desc" }, take: 5000 }),
    prisma.inviteCommandUse.findMany({ where: { guildId }, orderBy: { createdAt: "desc" }, take: 60 }),
    prisma.inviteReward.findMany({ where: { guildId }, orderBy: { createdAt: "desc" }, take: 60 }),
    prisma.giveaway.findMany({ where: { guildId }, orderBy: { endsAt: "desc" }, take: 20, select: { id: true, prize: true, endsAt: true, ended: true } }),
  ]);
  const rules = rulesOf(config);
  const goalLikes: InviteGoalLike[] = goals.map((g) => ({ id: g.id, name: g.name, count: g.count, stayDays: g.stayDays, repeat: g.repeat, enabled: g.enabled }));
  const stay = Math.min(7, ...goals.filter((g) => g.enabled).map((g) => g.stayDays));
  const byInviter = new Map<string, typeof joins>();
  for (const j of joins) if (j.inviterId) byInviter.set(j.inviterId, [...(byInviter.get(j.inviterId) ?? []), j]);
  const leaderboard = [...byInviter.entries()]
    .map(([userId, mine]) => {
      const next = nextInviteGoal(goalLikes, mine, rules);
      return { userId, ...tallyInvites(mine, rules, stay), next: next ? { goalId: next.goal.id, name: next.goal.name, have: next.have, need: next.need } : null };
    })
    .sort((a, b) => b.counts - a.counts || b.waiting - a.waiting)
    .slice(0, 50);
  const reached = Object.fromEntries(goals.map((g) => [g.id, new Set(rewards.filter((r) => r.goalId === g.id && r.status !== "DENIED").map((r) => r.inviterId)).size]));
  res.json({
    on,
    commandNote,
    config: { ...config, subs: cleanInviteSubs(config.subs), useRoleIds: idList(config.useRoleIds), staffRoleIds: idList(config.staffRoleIds), replyText: config.replyText ?? INVITE_REPLY_DEFAULT },
    goals,
    reached,
    stayDays: stay,
    totals: tallyInvites(joins.filter((j) => j.inviterId), rules, stay),
    unknownJoins: joins.filter((j) => !j.inviterId).length,
    leaderboard,
    joins: joins.slice(0, 40).map((j) => ({ ...j, status: inviteJoinStatus(j, rules, stay) })),
    uses,
    rewards,
    giveaways,
  });
});

router.put(base, requireAuth, requireGuildPermission, async (req, res) => {
  const guildId = req.params.guildId;
  const b = (req.body ?? {}) as Record<string, unknown>;
  const before = await getConfig(guildId);
  const data: Prisma.InviteTrackerConfigUpdateInput = {};
  if (b.commandName !== undefined) {
    const name = cleanInviteCommandName(b.commandName);
    if (!name) return res.status(400).json({ error: "Command names are 1 to 32 lowercase letters, numbers, - or _. No spaces." });
    if (name !== before.commandName) {
      const taken = await nameTaken(guildId, name);
      if (taken) return res.status(400).json({ error: taken });
    }
    data.commandName = name;
  }
  if (b.commandDesc !== undefined) data.commandDesc = text(b.commandDesc, 100) ?? "See your invites and rewards";
  if (b.subs !== undefined) data.subs = cleanInviteSubs(b.subs) as unknown as Prisma.InputJsonValue;
  if (b.lockChannelId !== undefined) data.lockChannelId = snowflake(b.lockChannelId);
  if (b.linkChannelId !== undefined) data.linkChannelId = snowflake(b.linkChannelId);
  if (b.logChannelId !== undefined) data.logChannelId = snowflake(b.logChannelId);
  if (b.announceChannelId !== undefined) data.announceChannelId = snowflake(b.announceChannelId);
  if (b.whoCanUse !== undefined) data.whoCanUse = ["everyone", "roles", "staff"].includes(String(b.whoCanUse)) ? String(b.whoCanUse) : "everyone";
  if (b.leaderboardAccess !== undefined) data.leaderboardAccess = b.leaderboardAccess === "staff" ? "staff" : "everyone";
  if (b.useRoleIds !== undefined) data.useRoleIds = idList(b.useRoleIds);
  if (b.staffRoleIds !== undefined) data.staffRoleIds = idList(b.staffRoleIds);
  if (b.replyPrivate !== undefined) data.replyPrivate = !!b.replyPrivate;
  if (b.cooldownSec !== undefined) data.cooldownSec = int(b.cooldownSec, 0, 3600, 10);
  if (b.replyText !== undefined) {
    const t = typeof b.replyText === "string" ? b.replyText.replace(/\r\n/g, "\n").slice(0, 2000) : "";
    data.replyText = !t.trim() || t.trim() === INVITE_REPLY_DEFAULT ? null : t;
  }
  if (b.minAccountDays !== undefined) data.minAccountDays = int(b.minAccountDays, 0, 365, 7);
  if (b.countLeft !== undefined) data.countLeft = !!b.countLeft;
  if (b.countRejoins !== undefined) data.countRejoins = !!b.countRejoins;
  if (b.staffReview !== undefined) data.staffReview = !!b.staffReview;
  const config = await prisma.inviteTrackerConfig.update({ where: { guildId }, data });
  const changed = config.commandName !== before.commandName || config.commandDesc !== before.commandDesc || JSON.stringify(cleanInviteSubs(config.subs)) !== JSON.stringify(cleanInviteSubs(before.subs));
  const commandNote = changed || !config.discordCommandId ? await syncCommand(config) : null;
  res.json({ ok: true, commandNote });
});

function goalData(b: Record<string, unknown>) {
  return {
    name: text(b.name, 60) ?? "Goal",
    count: int(b.count, 1, 1000, 3),
    stayDays: int(b.stayDays, 0, 365, 7),
    repeat: !!b.repeat,
    roleId: snowflake(b.roleId),
    coins: int(b.coins, 0, 10_000_000, 0),
    entries: int(b.entries, 0, 100, 0),
    giveawayId: typeof b.giveawayId === "string" && b.giveawayId ? b.giveawayId : null,
    dm: b.dm !== false,
    enabled: b.enabled !== false,
  };
}

router.post(`${base}/goals`, requireAuth, requireGuildPermission, async (req, res) => {
  const guildId = req.params.guildId;
  if ((await prisma.inviteGoal.count({ where: { guildId } })) >= 25) return res.status(400).json({ error: "That's 25 goals, the most you can have." });
  const position = await prisma.inviteGoal.count({ where: { guildId } });
  res.json(await prisma.inviteGoal.create({ data: { guildId, position, ...goalData(req.body ?? {}) } }));
});

router.put(`${base}/goals/:goalId`, requireAuth, requireGuildPermission, async (req, res) => {
  const { guildId, goalId } = req.params;
  const r = await prisma.inviteGoal.updateMany({ where: { id: goalId, guildId }, data: goalData(req.body ?? {}) });
  if (!r.count) return res.status(404).json({ error: "That goal was deleted." });
  res.json(await prisma.inviteGoal.findUnique({ where: { id: goalId } }));
});

router.delete(`${base}/goals/:goalId`, requireAuth, requireGuildPermission, async (req, res) => {
  await prisma.inviteGoal.deleteMany({ where: { id: req.params.goalId, guildId: req.params.guildId } });
  res.json({ ok: true });
});

// Staff review: approve (the bot gives it within 10 minutes) or deny.
router.post(`${base}/rewards/:rewardId/:action`, requireAuth, requireGuildPermission, async (req, res) => {
  const { guildId, rewardId, action } = req.params;
  if (action !== "approve" && action !== "deny") return res.status(400).json({ error: "Approve or deny." });
  const r = await prisma.inviteReward.updateMany({ where: { id: rewardId, guildId, status: "PENDING" }, data: { status: action === "approve" ? "APPROVED" : "DENIED" } });
  if (!r.count) return res.status(404).json({ error: "That reward was already handled." });
  res.json({ ok: true });
});

export default router;
