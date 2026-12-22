import {
  ChannelType,
  Client,
  Collection,
  EmbedBuilder,
  Events,
  Guild,
  GuildMember,
  Invite,
  PartialGuildMember,
  PermissionFlagsBits,
  type ChatInputCommandInteraction,
} from "discord.js";
import {
  INVITE_REPLY_DEFAULT,
  cleanInviteSubs,
  daysText,
  fillInviteReply,
  goalRounds,
  nextInviteGoal,
  tallyInvites,
  type InviteGoalLike,
  type InviteRules,
} from "@spartacus/shared";
import type { InviteGoal, InviteJoin, InviteTrackerConfig } from "@spartacus/db";
import cron from "node-cron";
import { prisma } from "../../lib/prisma";
import { isModuleEnabled } from "../../lib/moduleGate";
import { isSendableChannel } from "../../lib/channels";
import { addBalance } from "../../lib/economy";
import { wantsLog } from "../logging/logSink";

// Invite Tracker: works out whose invite each new member used, records who
// stays or leaves, hands out goal rewards, and answers the /invites command.

// One Collection<code, uses> per guild, refreshed on demand — bounded by
// how many invites a guild actually has, never unbounded growth.
const inviteCache = new Map<string, Collection<string, { uses: number; inviterId: string | null }>>();
const snap = (invites: Collection<string, Invite>) => new Collection(invites.map((inv) => [inv.code, { uses: inv.uses ?? 0, inviterId: inv.inviterId ?? null }]));

export async function cacheGuildInvites(guild: Guild) {
  const invites = await guild.invites.fetch().catch(() => null);
  if (invites) inviteCache.set(guild.id, snap(invites));
}

// Applications' join links need the same "which invite was it" check, so
// servers with join links are watched too, even with the Invite Tracker off.
const joinLinks = () => import("../support/applicationJoinLinks");

export async function primeAllGuildInvites(client: Client) {
  const withLinks = await (await joinLinks()).guildsWithJoinLinks().catch(() => new Set<string>());
  for (const guild of client.guilds.cache.values()) {
    if (withLinks.has(guild.id) || (await isModuleEnabled(guild.id, "INVITE_TRACKING")) || (await wantsLog(guild.id, "logJoinInvite"))) await cacheGuildInvites(guild);
  }
}

// New invites start at 0 uses, so they're known before anyone uses them.
export function onInviteCreate(invite: Invite) {
  if (!invite.guild) return;
  const c = inviteCache.get(invite.guild.id);
  c?.set(invite.code, { uses: invite.uses ?? 0, inviterId: invite.inviterId ?? null });
}

const DEFAULT_RULES: InviteRules = { minAccountDays: 7, countLeft: false, countRejoins: false };
const rulesOf = (c: InviteTrackerConfig | null): InviteRules => (c ? { minAccountDays: c.minAccountDays, countLeft: c.countLeft, countRejoins: c.countRejoins } : DEFAULT_RULES);
const goalLike = (g: InviteGoal): InviteGoalLike => ({ id: g.id, name: g.name, count: g.count, stayDays: g.stayDays, repeat: g.repeat, enabled: g.enabled });

async function logLine(guild: Guild, channelId: string | null | undefined, text: string) {
  if (!channelId) return;
  const ch = await guild.channels.fetch(channelId).catch(() => null);
  if (isSendableChannel(ch)) await ch.send({ content: text, allowedMentions: { parse: [] } }).catch(() => null);
}

const recentJoins = new Set<string>();

// What the join log shows under "How they joined". Filled in by execute()
// below; the log waits a few seconds for it.
export interface JoinSource {
  code: string | null;
  inviterId: string | null;
  uses: number | null;
}
const joinSources = new Map<string, JoinSource | null>();
export async function joinSourceOf(guildId: string, memberId: string, waitMs = 6000): Promise<JoinSource | null> {
  const key = `${guildId}:${memberId}`;
  const until = Date.now() + waitMs;
  while (!joinSources.has(key) && Date.now() < until) await new Promise((r) => setTimeout(r, 250));
  return joinSources.get(key) ?? null;
}
function setJoinSource(key: string, src: JoinSource | null) {
  joinSources.set(key, src);
  setTimeout(() => joinSources.delete(key), 60_000);
}

export const name = Events.GuildMemberAdd;

export async function execute(member: GuildMember) {
  const tracking = await isModuleEnabled(member.guild.id, "INVITE_TRACKING");
  const links = await (await joinLinks()).hasJoinLinks(member.guild.id).catch(() => false);
  const wantLog = await wantsLog(member.guild.id, "logJoinInvite").catch(() => false);
  if (!tracking && !links && !wantLog) return;
  const key = `${member.guild.id}:${member.id}`;
  if (recentJoins.has(key)) return; // Discord sometimes sends a join twice
  recentJoins.add(key);
  setTimeout(() => recentJoins.delete(key), 15_000);

  // With no list from before this join, there's nothing to compare against,
  // so it can't be worked out (and must not be guessed).
  const before = inviteCache.get(member.guild.id);
  const after = await member.guild.invites.fetch().catch(() => null);
  let code: string | null = null;
  let inviterId: string | null = null;
  if (after && before) {
    const used = after.find((inv) => (inv.uses ?? 0) > (before.get(inv.code)?.uses ?? 0));
    if (used) {
      code = used.code;
      inviterId = used.inviterId ?? null;
    } else {
      // A one-use invite disappears once it's used.
      const gone = [...before.entries()].filter(([c]) => !after.has(c));
      if (gone.length === 1) [code, inviterId] = [gone[0][0], gone[0][1].inviterId];
    }
  }
  if (after) inviteCache.set(member.guild.id, snap(after));
  // null = couldn't see the invites at all.
  setJoinSource(key, after && before ? { code, inviterId: linkOwnerOf(code) ?? inviterId, uses: code ? (after.get(code)?.uses ?? null) : null } : null);
  if (!before && after) setJoinSource(key, null);

  // Applications › Join links: their roles and application.
  if (links) await (await joinLinks()).onJoinLinkUsed(member, code).catch(() => null);
  if (!tracking) return;

  // A link made by /invites link belongs to the member who asked for it.
  inviterId = linkOwnerOf(code) ?? inviterId;
  if (inviterId === member.id || inviterId === member.client.user.id) inviterId = null; // their own invite doesn't count

  const rejoin = !!(await prisma.inviteJoin.findFirst({ where: { guildId: member.guild.id, memberId: member.id }, select: { id: true } }));
  await prisma.inviteJoin.create({
    data: { guildId: member.guild.id, memberId: member.id, inviterId, code, accountAt: member.user.createdAt, rejoin, memberName: member.user.username },
  });
  if (inviterId) {
    await prisma.inviteStat.upsert({
      where: { guildId_inviterId: { guildId: member.guild.id, inviterId } },
      create: { guildId: member.guild.id, inviterId, uses: 1 },
      update: { uses: { increment: 1 } },
    });
  }

  const cfg = await prisma.inviteTrackerConfig.findUnique({ where: { guildId: member.guild.id } });
  const young = Date.now() - member.user.createdTimestamp < rulesOf(cfg).minAccountDays * 86_400_000;
  const who = inviterId ? `<@${inviterId}>'s invite${code ? ` (\`${code}\`)` : ""}` : code ? `invite \`${code}\`` : "an invite we couldn't work out (vanity link or a bot)";
  await logLine(member.guild, cfg?.logChannelId, `📥 <@${member.id}> joined using ${who}.${young ? " ⚪ New account, won't count." : ""}${rejoin ? " 🔁 Rejoined." : ""}`);
}

export async function onMemberLeave(member: GuildMember | PartialGuildMember) {
  if (!(await isModuleEnabled(member.guild.id, "INVITE_TRACKING"))) return;
  const open = await prisma.inviteJoin.findFirst({ where: { guildId: member.guild.id, memberId: member.id, leftAt: null }, orderBy: { joinedAt: "desc" } });
  if (!open) return;
  await prisma.inviteJoin.update({ where: { id: open.id }, data: { leftAt: new Date() } });
  const cfg = await prisma.inviteTrackerConfig.findUnique({ where: { guildId: member.guild.id } });
  const days = Math.floor((Date.now() - open.joinedAt.getTime()) / 86_400_000);
  await logLine(member.guild, cfg?.logChannelId, `📤 <@${member.id}> left after ${daysText(days).replace("any time", "less than a day")}.${open.inviterId ? ` They were invited by <@${open.inviterId}>.` : ""}`);
}

// ---------- rewards ----------

// Puts tickets into a giveaway: the goal's own one, else the running one that ends first.
async function placeTickets(guildId: string, userId: string, tickets: number, giveawayId: string | null): Promise<boolean> {
  if (tickets < 1) return true;
  const target =
    (giveawayId && (await prisma.giveaway.findFirst({ where: { id: giveawayId, guildId, ended: false } }))) ||
    (await prisma.giveaway.findFirst({ where: { guildId, ended: false, endsAt: { gt: new Date() } }, orderBy: { endsAt: "asc" } }));
  if (!target) return false;
  await prisma.giveawayEntry.upsert({
    where: { giveawayId_userId: { giveawayId: target.id, userId } },
    create: { giveawayId: target.id, userId, bonus: tickets - 1 },
    update: { bonus: { increment: tickets } },
  });
  return true;
}

async function giveReward(guild: Guild, cfg: InviteTrackerConfig | null, goal: InviteGoal, rewardId: string, userId: string) {
  const got: string[] = [];
  const member = await guild.members.fetch(userId).catch(() => null);
  if (goal.roleId && member) {
    const ok = await member.roles.add(goal.roleId, `Invite Tracker: ${goal.name}`).then(() => true, () => false);
    if (ok) got.push(`the <@&${goal.roleId}> role`);
  }
  if (goal.coins > 0) {
    await addBalance(guild.id, userId, goal.coins, "invite reward");
    got.push(`🪙 ${goal.coins.toLocaleString()} coins`);
  }
  let waiting = 0;
  if (goal.entries > 0) {
    const placed = await placeTickets(guild.id, userId, goal.entries, goal.giveawayId);
    if (placed) got.push(`🎟️ ${goal.entries} giveaway ${goal.entries === 1 ? "entry" : "entries"}`);
    else waiting = goal.entries;
  }
  await prisma.inviteReward.update({ where: { id: rewardId }, data: { status: "GIVEN", entriesWaiting: waiting } });
  const list = got.length ? got.join(", ") : "a shout-out";
  if (goal.dm && member) {
    await member
      .send(`🎉 You reached **${goal.name}** in **${guild.name}** by inviting people who stayed! You got ${list.replace(/<@&(\d+)>/g, (_m, id) => `@${guild.roles.cache.get(id)?.name ?? "role"}`)}.${waiting ? `\n🎟️ Your ${waiting} giveaway ${waiting === 1 ? "entry is" : "entries are"} saved for the next giveaway.` : ""}`)
      .catch(() => null);
  }
  if (cfg?.announceChannelId) {
    const ch = await guild.channels.fetch(cfg.announceChannelId).catch(() => null);
    if (isSendableChannel(ch)) await ch.send({ content: `🎉 <@${userId}> reached **${goal.name}** by inviting people who stayed!`, allowedMentions: { users: [userId] } }).catch(() => null);
  }
}

// Checks every inviter against every goal, and gives what's been earned.
export async function checkInviteRewards(client: Client) {
  const goals = await prisma.inviteGoal.findMany({ where: { enabled: true } });
  const byGuild = new Map<string, InviteGoal[]>();
  for (const g of goals) byGuild.set(g.guildId, [...(byGuild.get(g.guildId) ?? []), g]);

  for (const [guildId, list] of byGuild) {
    const guild = client.guilds.cache.get(guildId);
    if (!guild || !(await isModuleEnabled(guildId, "INVITE_TRACKING"))) continue;
    const cfg = await prisma.inviteTrackerConfig.findUnique({ where: { guildId } });
    const rules = rulesOf(cfg);
    const joins = await prisma.inviteJoin.findMany({ where: { guildId, inviterId: { not: null } } });
    const byInviter = new Map<string, InviteJoin[]>();
    for (const j of joins) byInviter.set(j.inviterId!, [...(byInviter.get(j.inviterId!) ?? []), j]);
    const done = await prisma.inviteReward.findMany({ where: { guildId }, select: { goalId: true, inviterId: true, round: true } });
    const have = new Set(done.map((d) => `${d.goalId}|${d.inviterId}|${d.round}`));

    for (const [inviterId, mine] of byInviter) {
      for (const goal of list) {
        const rounds = goalRounds(goalLike(goal), mine, rules);
        for (let round = 1; round <= rounds; round++) {
          if (have.has(`${goal.id}|${inviterId}|${round}`)) continue;
          const row = await prisma.inviteReward
            .create({ data: { guildId, goalId: goal.id, inviterId, round, status: cfg?.staffReview ? "PENDING" : "GIVING" } })
            .catch(() => null); // already made by another run
          if (row && !cfg?.staffReview) await giveReward(guild, cfg, goal, row.id, inviterId).catch(() => null);
        }
      }
    }

    // Rewards staff approved on the dashboard.
    for (const r of await prisma.inviteReward.findMany({ where: { guildId, status: "APPROVED" } })) {
      const goal = list.find((g) => g.id === r.goalId) ?? (await prisma.inviteGoal.findUnique({ where: { id: r.goalId } }));
      if (goal) await giveReward(guild, cfg, goal, r.id, r.inviterId).catch(() => null);
    }
  }

  // Giveaway tickets waiting for a giveaway to start.
  for (const r of await prisma.inviteReward.findMany({ where: { entriesWaiting: { gt: 0 } }, take: 200 })) {
    const goal = await prisma.inviteGoal.findUnique({ where: { id: r.goalId } });
    if (await placeTickets(r.guildId, r.inviterId, r.entriesWaiting, goal?.giveawayId ?? null)) {
      await prisma.inviteReward.update({ where: { id: r.id }, data: { entriesWaiting: 0 } });
    }
  }
}

export function startInviteRewardJob(client: Client) {
  cron.schedule("*/10 * * * *", () => {
    checkInviteRewards(client).catch((err) => console.error("[invite-rewards]", err));
  });
}

// ---------- the /invites command ----------

const cooldowns = new Map<string, number>();
const ids = (v: unknown) => (Array.isArray(v) ? v.filter((x): x is string => typeof x === "string") : []);

function isStaff(i: ChatInputCommandInteraction, cfg: InviteTrackerConfig) {
  if (!i.inCachedGuild()) return false;
  return i.member.permissions.has(PermissionFlagsBits.ManageGuild) || ids(cfg.staffRoleIds).some((r) => i.member.roles.cache.has(r));
}

async function standings(guildId: string, cfg: InviteTrackerConfig, goals: InviteGoal[]) {
  const rules = rulesOf(cfg);
  const stay = Math.min(7, ...goals.filter((g) => g.enabled).map((g) => g.stayDays));
  const joins = await prisma.inviteJoin.findMany({ where: { guildId, inviterId: { not: null } } });
  const byInviter = new Map<string, InviteJoin[]>();
  for (const j of joins) byInviter.set(j.inviterId!, [...(byInviter.get(j.inviterId!) ?? []), j]);
  const rows = [...byInviter.entries()].map(([id, mine]) => ({ id, mine, tally: tallyInvites(mine, rules, stay) }));
  rows.sort((a, b) => b.tally.counts - a.tally.counts || b.tally.waiting - a.tally.waiting);
  return { rows, rules, stay };
}

export async function handleInviteCommand(i: ChatInputCommandInteraction, cfg: InviteTrackerConfig) {
  const sub = i.options.getSubcommand(false) ?? "me";
  const target = i.options.getUser("member");
  const log = (allowed: boolean) =>
    prisma.inviteCommandUse.create({ data: { guildId: cfg.guildId, userId: i.user.id, sub, target: target?.id ?? null, channelId: i.channelId, allowed } }).catch(() => null);
  const deny = async (content: string) => {
    await log(false);
    await i.reply({ content, ephemeral: true, allowedMentions: { parse: [] } });
  };

  if (!(await isModuleEnabled(cfg.guildId, "INVITE_TRACKING"))) return deny("⚠️ Invite tracking is turned off for this server.");
  const staff = isStaff(i, cfg);
  if (cfg.lockChannelId && i.channelId !== cfg.lockChannelId && !staff) return deny(`Use this in <#${cfg.lockChannelId}> 👉`);
  if (cfg.whoCanUse === "staff" && !staff) return deny("🔒 Only staff can use this.");
  if (cfg.whoCanUse === "roles" && !staff && i.inCachedGuild() && !ids(cfg.useRoleIds).some((r) => i.member.roles.cache.has(r))) {
    return deny(`🔒 This is for ${ids(cfg.useRoleIds).map((r) => `<@&${r}>`).join(", ") || "certain roles"} only.`);
  }
  if (!cleanInviteSubs(cfg.subs)[sub as keyof ReturnType<typeof cleanInviteSubs>]) return deny("That part of the command is turned off.");
  const cdKey = `${cfg.guildId}:${i.user.id}`;
  const wait = (cooldowns.get(cdKey) ?? 0) - Date.now();
  if (wait > 0 && !staff) return deny(`⏳ Try again in ${Math.ceil(wait / 1000)}s.`);
  if (sub === "leaderboard" && cfg.leaderboardAccess === "staff" && !staff) return deny("🔒 Only staff can see the leaderboard.");
  cooldowns.set(cdKey, Date.now() + cfg.cooldownSec * 1000);
  await log(true);
  const ephemeral = cfg.replyPrivate;

  if (sub === "link") {
    const channelId = cfg.linkChannelId ?? cfg.lockChannelId ?? i.channelId;
    const channel = await i.guild!.channels.fetch(channelId).catch(() => null);
    if (!channel || channel.type !== ChannelType.GuildText) return i.reply({ content: "I can't make an invite there. Ask staff to pick an invite channel.", ephemeral: true });
    const existing = (await i.guild!.invites.fetch().catch(() => null))?.find((inv) => inv.inviterId === i.client.user.id && inv.channelId === channelId && inv.maxAge === 0 && inviteOwners.get(inv.code) === i.user.id);
    const invite = existing ?? (await channel.createInvite({ maxAge: 0, maxUses: 0, unique: true, reason: `Invite Tracker link for ${i.user.tag}` }).catch(() => null));
    if (!invite) return i.reply({ content: "I couldn't make an invite. I need the Create Invite permission there.", ephemeral: true });
    // The bot makes the link, so remember who it's for.
    await rememberLinkOwner(cfg.guildId, invite.code, i.user.id);
    onInviteCreate(invite);
    return i.reply({ content: `🔗 Your invite link: ${invite.url}\nEveryone who joins with it is counted for you.`, ephemeral: true });
  }

  const goals = await prisma.inviteGoal.findMany({ where: { guildId: cfg.guildId }, orderBy: { position: "asc" } });
  const { rows, rules, stay } = await standings(cfg.guildId, cfg, goals);

  if (sub === "leaderboard") {
    const top = rows.slice(0, 10);
    const embed = new EmbedBuilder()
      .setColor(0x4da3ff)
      .setTitle("🏆 Top inviters")
      .setDescription(top.length ? top.map((r, n) => `**${n + 1}.** <@${r.id}> — ✅ ${r.tally.counts} stayed · ⏳ ${r.tally.waiting}`).join("\n") : "No one has invited anyone yet.")
      .setFooter({ text: `People count once they stay ${daysText(stay)}.` });
    return i.reply({ embeds: [embed], ephemeral, allowedMentions: { parse: [] } });
  }

  const who = sub === "user" && target ? target : i.user;
  const mine = rows.find((r) => r.id === who.id);
  const joins = mine?.mine ?? [];
  const t = tallyInvites(joins, rules, stay);
  const next = nextInviteGoal(goals.map(goalLike), joins, rules);
  const rank = mine ? rows.indexOf(mine) + 1 : 0;
  const text = fillInviteReply(cfg.replyText?.trim() || INVITE_REPLY_DEFAULT, {
    "{user}": who.displayName ?? who.username,
    "{stayed}": t.counts,
    "{waiting}": t.waiting,
    "{left}": t.left,
    "{joins}": t.joins,
    "{goal}": next ? next.goal.name : "All done 🏁",
    "{progress}": next ? `${next.have}/${next.need}` : "🏁",
    "{staydays}": daysText(next ? next.goal.stayDays : stay),
    "{rank}": rank ? `#${rank}` : "—",
  });
  const embed = new EmbedBuilder().setColor(0x4da3ff).setTitle(who.id === i.user.id ? "📨 Your invites" : `📨 ${who.displayName ?? who.username}'s invites`).setDescription(text.slice(0, 4096));
  return i.reply({ embeds: [embed], ephemeral, allowedMentions: { parse: [] } });
}

// Links made by /invites link are created by the bot, so Discord says the bot
// invited everyone. We keep who each link belongs to and count joins for them.
const inviteOwners = new Map<string, string>();
async function rememberLinkOwner(guildId: string, code: string, userId: string) {
  inviteOwners.set(code, userId);
  await prisma.inviteLinkOwner.upsert({ where: { code }, create: { code, guildId, userId }, update: { userId } }).catch(() => null);
}
export async function loadLinkOwners() {
  for (const o of await prisma.inviteLinkOwner.findMany({ take: 50_000 })) inviteOwners.set(o.code, o.userId);
}
export const linkOwnerOf = (code: string | null) => (code ? inviteOwners.get(code) ?? null : null);
