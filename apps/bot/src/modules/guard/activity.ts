import cron from "node-cron";
import { EmbedBuilder, PermissionFlagsBits, type Client, type Guild, type GuildMember, type Message, type VoiceState } from "discord.js";
import { logError } from "@spartacus/db";
import { prisma } from "../../lib/prisma";
import { claimEvent } from "../../lib/eventClaims";
import { guardConfig, sendStaffAlert } from "./config";

// Remembers when each member last chatted or joined voice (one write an
// hour at most per member), for inactive cleanup and the staff board.

const lastWrite = new Map<string, number>();

async function touch(guildId: string, userId: string) {
  const key = `${guildId}:${userId}`;
  if ((lastWrite.get(key) ?? 0) > Date.now() - 3600_000) return;
  if (lastWrite.size > 50_000) lastWrite.clear();
  lastWrite.set(key, Date.now());
  await prisma.memberActivity
    .upsert({ where: { guildId_userId: { guildId, userId } }, create: { guildId, userId }, update: { lastSeenAt: new Date() } })
    .catch(() => null);
}

export function onMessageActivity(message: Message) {
  if (message.inGuild() && !message.author.bot) void touch(message.guildId, message.author.id);
}

export function onVoiceActivity(_old: VoiceState, now: VoiceState) {
  if (now.channelId && now.member && !now.member.user.bot) void touch(now.guild.id, now.member.id);
}

const STAFF = PermissionFlagsBits.Administrator | PermissionFlagsBits.ManageGuild | PermissionFlagsBits.ManageMessages | PermissionFlagsBits.ModerateMembers | PermissionFlagsBits.KickMembers | PermissionFlagsBits.BanMembers;
export const isStaff = (m: GuildMember) => (m.permissions.bitfield & STAFF) !== 0n;

// ---- Inactive cleanup ----

export interface InactiveMember {
  id: string;
  name: string;
  avatar: string;
  lastSeen: string | null; // null = never seen since Spartacus started watching
  joinedAt: string | null;
}

export async function inactiveList(guild: Guild, days: number) {
  const config = await guardConfig(guild.id);
  const exempt = new Set(config?.inactiveExemptRoleIds ?? []);
  const cutoff = Date.now() - days * 86_400_000;
  const [members, activity, xp, first] = await Promise.all([
    guild.members.fetch().catch(() => null),
    prisma.memberActivity.findMany({ where: { guildId: guild.id }, select: { userId: true, lastSeenAt: true } }),
    prisma.memberXp.findMany({ where: { guildId: guild.id }, select: { userId: true, updatedAt: true } }),
    prisma.memberActivity.findFirst({ where: { guildId: guild.id }, orderBy: { createdAt: "asc" }, select: { createdAt: true } }),
  ]);
  const seen = new Map<string, number>();
  for (const x of xp) seen.set(x.userId, x.updatedAt.getTime());
  for (const a of activity) seen.set(a.userId, Math.max(seen.get(a.userId) ?? 0, a.lastSeenAt.getTime()));
  const trackingSince = first?.createdAt ?? null;
  const trackedLongEnough = !!trackingSince && trackingSince.getTime() <= cutoff;
  const list: InactiveMember[] = [];
  let skippedStaff = 0;
  let unknown = 0;
  for (const m of members?.values() ?? []) {
    if (m.user.bot || m.id === guild.ownerId) continue;
    if (isStaff(m) || m.premiumSince || m.roles.cache.some((r) => exempt.has(r.id))) {
      skippedStaff++;
      continue;
    }
    if (m.joinedAt && m.joinedAt.getTime() > cutoff) continue;
    const last = seen.get(m.id);
    if (last && last >= cutoff) continue;
    if (!last && !trackedLongEnough) {
      unknown++;
      continue;
    }
    list.push({ id: m.id, name: m.displayName, avatar: m.user.displayAvatarURL({ size: 64 }), lastSeen: last ? new Date(last).toISOString() : null, joinedAt: m.joinedAt?.toISOString() ?? null });
  }
  list.sort((a, b) => (a.lastSeen ?? "").localeCompare(b.lastSeen ?? ""));
  return { members: list, skipped: skippedStaff, unknown, trackingSince: trackingSince?.toISOString() ?? null, total: members?.size ?? 0 };
}

const WARN_DAYS = 3;

export async function startInactiveCleanup(guild: Guild, userIds: string[], days: number, dmFirst: boolean, byUserId: string) {
  const ids = [...new Set(userIds)].slice(0, 1000);
  if (dmFirst) {
    const removeAt = new Date(Date.now() + WARN_DAYS * 86_400_000);
    await prisma.inactiveSweep.create({ data: { guildId: guild.id, userIds: ids, days, startedBy: byUserId, removeAt } });
    void (async () => {
      for (const id of ids) {
        const user = await guild.client.users.fetch(id).catch(() => null);
        await user
          ?.send(`Hey! You haven't been active in **${guild.name}** for ${days}+ days. Say anything in the server, or hop in voice, in the next ${WARN_DAYS} days to keep your spot. Otherwise you'll be removed (you can always rejoin).`)
          .catch(() => null);
        await new Promise((r) => setTimeout(r, 1200));
      }
    })();
    return { message: `DMing ${ids.length} member${ids.length === 1 ? "" : "s"} now. Anyone still quiet is removed on ${removeAt.toLocaleDateString("en-US", { month: "short", day: "numeric" })}.` };
  }
  void kickQuiet(guild, ids, `Inactive ${days}+ days`, null, byUserId);
  return { message: `Removing ${ids.length} member${ids.length === 1 ? "" : "s"} now. They can rejoin with any invite.` };
}

async function kickQuiet(guild: Guild, ids: string[], reason: string, since: Date | null, byUserId: string) {
  const activity = since ? await prisma.memberActivity.findMany({ where: { guildId: guild.id, userId: { in: ids }, lastSeenAt: { gt: since } }, select: { userId: true } }) : [];
  const back = new Set(activity.map((a) => a.userId));
  let removed = 0;
  let stayed = 0;
  for (const id of ids) {
    if (back.has(id)) {
      stayed++;
      continue;
    }
    const m = await guild.members.fetch(id).catch(() => null);
    if (!m || !m.kickable || isStaff(m) || m.premiumSince) continue;
    if (await m.kick(reason).then(() => true).catch(() => false)) removed++;
    await new Promise((r) => setTimeout(r, 500));
  }
  const config = await guardConfig(guild.id);
  await sendStaffAlert(guild.client, config, {
    embeds: [
      new EmbedBuilder()
        .setColor(0x5865f2)
        .setTitle("🧹 Inactive cleanup done")
        .setDescription([`Removed **${removed}** inactive member${removed === 1 ? "" : "s"}.`, stayed ? `${stayed} came back after the DM, so they stayed.` : "", `Started by <@${byUserId}>.`].filter(Boolean).join("\n")),
    ],
  });
}

export function startInactiveJob(client: Client) {
  cron.schedule("17 * * * *", async () => {
    const due = await prisma.inactiveSweep.findMany({ where: { done: false, removeAt: { lte: new Date() } } }).catch(() => []);
    for (const s of due) {
      const guild = client.guilds.cache.get(s.guildId);
      if (!guild) continue;
      if (!(await claimEvent(`sweep:${s.id}`).catch(() => true))) continue;
      await prisma.inactiveSweep.update({ where: { id: s.id }, data: { done: true } }).catch(() => null);
      await kickQuiet(guild, s.userIds, `Inactive ${s.days}+ days (was DMed first)`, s.startedAt, s.startedBy).catch((err) => logError("bot", err, s.guildId));
    }
  });
}

// ---- Staff activity board ----

export interface StaffRow {
  userId: string;
  name: string;
  tickets: number;
  warns: number;
  cases: number;
  reports: number;
  apps: number;
  lastAction: string | null;
  lastSeen: string | null;
  quiet: boolean;
}

export async function staffBoard(guild: Guild, days: number): Promise<StaffRow[]> {
  const from = new Date(Date.now() - days * 86_400_000);
  const week = Date.now() - 7 * 86_400_000;
  const g = guild.id;
  const members = await guild.members.fetch().catch(() => null);
  const staff = [...(members?.values() ?? [])].filter((m) => !m.user.bot && isStaff(m));
  const ids = staff.map((m) => m.id);
  const [cases, warns, tickets, reports, apps, lastCase, lastTicket, lastReport, lastApp, seen] = await Promise.all([
    prisma.moderationCase.groupBy({ by: ["moderatorId"], where: { guildId: g, createdAt: { gte: from } }, _count: { _all: true } }),
    prisma.moderationCase.groupBy({ by: ["moderatorId"], where: { guildId: g, action: "WARN", createdAt: { gte: from } }, _count: { _all: true } }),
    prisma.ticket.groupBy({ by: ["claimedById"], where: { guildId: g, createdAt: { gte: from }, claimedById: { not: null } }, _count: { _all: true } }),
    prisma.playerReport.groupBy({ by: ["claimedById"], where: { guildId: g, createdAt: { gte: from }, claimedById: { not: null } }, _count: { _all: true } }),
    prisma.application.groupBy({ by: ["reviewedBy"], where: { guildId: g, createdAt: { gte: from }, reviewedBy: { not: null } }, _count: { _all: true } }),
    prisma.moderationCase.groupBy({ by: ["moderatorId"], where: { guildId: g }, _max: { createdAt: true } }),
    prisma.ticket.groupBy({ by: ["claimedById"], where: { guildId: g, claimedById: { not: null } }, _max: { createdAt: true } }),
    prisma.playerReport.groupBy({ by: ["claimedById"], where: { guildId: g, claimedById: { not: null } }, _max: { createdAt: true } }),
    prisma.application.groupBy({ by: ["reviewedBy"], where: { guildId: g, reviewedBy: { not: null } }, _max: { createdAt: true } }),
    prisma.memberActivity.findMany({ where: { guildId: g, userId: { in: ids } }, select: { userId: true, lastSeenAt: true } }),
  ]);
  const count = (rows: { _count: { _all: number } }[], key: string, id: string) =>
    (rows as unknown as Array<Record<string, unknown> & { _count: { _all: number } }>).find((r) => r[key] === id)?._count._all ?? 0;
  const latest = (rows: unknown[], key: string, id: string) => {
    const r = (rows as Array<Record<string, unknown> & { _max: { createdAt: Date | null } }>).find((x) => x[key] === id);
    return r?._max.createdAt?.getTime() ?? 0;
  };
  const seenOf = new Map(seen.map((s) => [s.userId, s.lastSeenAt]));
  return staff
    .map((m) => {
      const last = Math.max(latest(lastCase, "moderatorId", m.id), latest(lastTicket, "claimedById", m.id), latest(lastReport, "claimedById", m.id), latest(lastApp, "reviewedBy", m.id));
      return {
        userId: m.id,
        name: m.displayName,
        tickets: count(tickets, "claimedById", m.id),
        warns: count(warns, "moderatorId", m.id),
        cases: count(cases, "moderatorId", m.id),
        reports: count(reports, "claimedById", m.id),
        apps: count(apps, "reviewedBy", m.id),
        lastAction: last ? new Date(last).toISOString() : null,
        lastSeen: seenOf.get(m.id)?.toISOString() ?? null,
        quiet: last < week,
      };
    })
    .sort((a, b) => b.tickets + b.cases + b.reports + b.apps - (a.tickets + a.cases + a.reports + a.apps));
}

export function staffBoardEmbed(rows: StaffRow[]) {
  const active = rows.filter((r) => !r.quiet);
  const quiet = rows.filter((r) => r.quiet);
  const line = (r: StaffRow) => `**${r.name}** · 🎫 ${r.tickets} · ⚠️ ${r.warns} warns · 📁 ${r.cases} cases · 🚩 ${r.reports} · 📋 ${r.apps}`;
  return new EmbedBuilder()
    .setColor(0x5865f2)
    .setTitle("📊 Staff activity this week")
    .setDescription(
      [
        active.length ? active.slice(0, 20).map(line).join("\n") : "Nobody on staff handled anything this week.",
        quiet.length ? `\n**Quiet for 7+ days:** ${quiet.map((r) => r.name).join(", ")}` : "",
        "\n-# 🎫 tickets claimed · ⚠️ warnings · 📁 all cases · 🚩 reports claimed · 📋 applications reviewed",
      ]
        .join("\n")
        .slice(0, 4000),
    )
    .setTimestamp();
}

export function startStaffBoardJob(client: Client) {
  // Mondays, 15:00 UTC (morning in the US).
  cron.schedule("0 15 * * 1", async () => {
    const rows = await prisma.serverGuardConfig.findMany({ where: { staffBoardChannelId: { not: null } } }).catch(() => []);
    for (const c of rows) {
      const guild = client.guilds.cache.get(c.guildId);
      if (!guild || (c.staffBoardLastPost && Date.now() - c.staffBoardLastPost.getTime() < 6 * 86_400_000)) continue;
      if (!(await claimEvent(`staffboard:${c.guildId}:${new Date().toISOString().slice(0, 10)}`).catch(() => true))) continue;
      const ch = await client.channels.fetch(c.staffBoardChannelId!).catch(() => null);
      if (!ch?.isSendable()) continue;
      const board = await staffBoard(guild, 7).catch(() => null);
      if (!board) continue;
      await ch.send({ embeds: [staffBoardEmbed(board)], allowedMentions: { parse: [] } }).catch(() => null);
      await prisma.serverGuardConfig.update({ where: { guildId: c.guildId }, data: { staffBoardLastPost: new Date() } }).catch(() => null);
    }
  });
}
