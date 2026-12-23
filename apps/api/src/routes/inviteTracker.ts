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
import { getBotClient } from "../lib/botClient";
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

// Names for people, including ones who left the server (Discord still knows
// their account). Kept for a few hours so searching stays quick.
type Who = { name: string; avatar: string | null; inServer: boolean };
const whoCache = new Map<string, Who & { at: number }>();
const WHO_TTL = 6 * 3600_000;
async function whoIs(guildId: string, ids: string[]): Promise<Record<string, Who>> {
  const out: Record<string, Who> = {};
  const client = getBotClient();
  const guild = client?.guilds.cache.get(guildId);
  const need: string[] = [];
  for (const id of new Set(ids)) {
    const hit = whoCache.get(`${guildId}:${id}`);
    if (hit && Date.now() - hit.at < WHO_TTL) out[id] = hit;
    else need.push(id);
  }
  if (!client || !need.length) return out;
  for (let i = 0; i < need.length; i += 100) {
    const chunk = need.slice(i, i + 100);
    const members = guild ? await guild.members.fetch({ user: chunk }).catch(() => null) : null;
    for (const id of chunk) {
      const m = members?.get(id) ?? guild?.members.cache.get(id);
      if (m) out[id] = { name: m.displayName === m.user.username ? m.user.username : `${m.displayName} (${m.user.username})`, avatar: m.user.avatar, inServer: true };
    }
  }
  const gone = need.filter((id) => !out[id]).slice(0, 150);
  await Promise.all(
    gone.map(async (id) => {
      const u = await client.users.fetch(id).catch(() => null);
      if (u) out[id] = { name: u.globalName && u.globalName !== u.username ? `${u.globalName} (${u.username})` : u.username, avatar: u.avatar, inServer: false };
    }),
  );
  for (const id of need) if (out[id]) whoCache.set(`${guildId}:${id}`, { ...out[id], at: Date.now() });
  return out;
}

// The joins list: who joined, whose invite, exactly when. Search by the new
// member, the inviter or the invite code; 50 at a time.
router.get(`${base}/joins`, requireAuth, requireGuildPermission, async (req, res) => {
  const guildId = req.params.guildId;
  const q = typeof req.query.q === "string" ? req.query.q.trim().toLowerCase().slice(0, 60) : "";
  const offset = int(req.query.offset, 0, 100_000, 0);
  const config = await getConfig(guildId);
  const goals = await prisma.inviteGoal.findMany({ where: { guildId, enabled: true }, select: { stayDays: true } });
  const stay = Math.min(7, ...goals.map((g) => g.stayDays));
  const rules = rulesOf(config);
  let joins = await prisma.inviteJoin.findMany({ where: { guildId }, orderBy: { joinedAt: "desc" }, take: 5000 });
  const total = joins.length;
  if (q) {
    const inviterIds = [...new Set(joins.map((j) => j.inviterId).filter((x): x is string => !!x))];
    const names = await whoIs(guildId, inviterIds);
    const hits = (s: string | null | undefined) => !!s && s.toLowerCase().includes(q);
    joins = joins.filter((j) => hits(j.memberName) || hits(j.memberId) || hits(j.code) || hits(j.inviterId) || (j.inviterId ? hits(names[j.inviterId]?.name) : false));
  }
  const page = joins.slice(offset, offset + 50);
  const people = await whoIs(guildId, page.flatMap((j) => [j.memberId, ...(j.inviterId ? [j.inviterId] : [])]));
  res.json({
    total,
    found: joins.length,
    more: offset + 50 < joins.length,
    stayDays: stay,
    rows: page.map((j) => {
      const status = inviteJoinStatus(j, rules, stay);
      return {
        id: j.id,
        memberId: j.memberId,
        member: people[j.memberId] ?? { name: j.memberName ?? "Unknown account", avatar: null, inServer: !j.leftAt },
        inviterId: j.inviterId,
        inviter: j.inviterId ? (people[j.inviterId] ?? { name: "Deleted account", avatar: null, inServer: false }) : null,
        code: j.code,
        joinedAt: j.joinedAt,
        leftAt: j.leftAt,
        status,
        countsAt: status === "waiting" ? new Date(j.joinedAt.getTime() + stay * 86_400_000) : null,
      };
    }),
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
