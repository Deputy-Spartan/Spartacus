import type { Guild, User } from "discord.js";
import { prisma } from "../../lib/prisma";
import { logCase } from "../../lib/cases";

// Member file: everything about one member for the dashboard, plus the
// extras /lookup shows: past names and possible-alt warnings.

// ---- Past names ----

// Name changes are in the log history as "**Nickname:** old → new" etc.
const NAME_LINE = /\*\*(Username|Display name|Nickname):\*\*\s*(.+?)\s*→\s*(.+)/g;
const cleanName = (s: string) => s.replace(/[`*]/g, "").replace(/^"|"$/g, "").trim();

export function namesFromLogs(texts: string[]): string[] {
  const out: string[] = [];
  for (const t of texts) {
    for (const m of t.matchAll(NAME_LINE)) {
      for (const raw of [m[2], m[3]]) {
        const n = cleanName(raw);
        if (n && n !== "none" && n !== "(none)" && !out.includes(n)) out.push(n);
      }
    }
  }
  return out;
}

export async function pastNames(guildId: string, userId: string, current: string[]): Promise<string[]> {
  const [logs, joins] = await Promise.all([
    prisma.logEntry.findMany({
      where: { guildId, userIds: { has: userId }, kind: { in: ["logNicknameChanged", "logUserUpdated"] } },
      orderBy: { createdAt: "desc" },
      take: 100,
      select: { text: true },
    }),
    prisma.inviteJoin.findMany({ where: { guildId, memberId: userId, memberName: { not: null } }, select: { memberName: true }, take: 20 }),
  ]);
  const names = [...namesFromLogs(logs.map((l) => l.text)), ...joins.map((j) => j.memberName!).filter(Boolean)];
  const now = new Set(current.map((n) => n.toLowerCase()));
  return [...new Set(names)].filter((n) => !now.has(n.toLowerCase())).slice(0, 15);
}

// ---- Possible alt ----

// "xX_Sn1per_99" and "sniper" both become "sniper".
export function nameKey(s: string) {
  return s
    .toLowerCase()
    .normalize("NFKD")
    .replace(/[0@]/g, "o")
    .replace(/[1!|]/g, "i")
    .replace(/3/g, "e")
    .replace(/[4]/g, "a")
    .replace(/[5$]/g, "s")
    .replace(/[^a-z]/g, "")
    .replace(/^x+|x+$/g, "");
}

function editDistance(a: string, b: string) {
  if (Math.abs(a.length - b.length) > 2) return 3;
  const row = Array.from({ length: b.length + 1 }, (_, i) => i);
  for (let i = 1; i <= a.length; i++) {
    let prev = row[0];
    row[0] = i;
    for (let j = 1; j <= b.length; j++) {
      const tmp = row[j];
      row[j] = Math.min(row[j] + 1, row[j - 1] + 1, prev + (a[i - 1] === b[j - 1] ? 0 : 1));
      prev = tmp;
    }
  }
  return row[b.length];
}

export function namesLookAlike(a: string, b: string) {
  const x = nameKey(a);
  const y = nameKey(b);
  if (x.length < 4 || y.length < 4) return false;
  if (x === y) return true;
  if (x.length >= 5 && y.length >= 5 && (x.includes(y) || y.includes(x))) return true;
  return x.length >= 6 && editDistance(x, y) <= 1;
}

// Bans are looked up at most every 5 minutes per server.
const banCache = new Map<string, { at: number; list: { id: string; username: string; globalName: string | null; avatar: string | null }[] }>();
async function bans(guild: Guild) {
  const hit = banCache.get(guild.id);
  if (hit && Date.now() - hit.at < 5 * 60_000) return hit.list;
  const got = await guild.bans.fetch({ limit: 1000 }).catch(() => null);
  const list = got ? [...got.values()].map((b) => ({ id: b.user.id, username: b.user.username, globalName: b.user.globalName ?? null, avatar: b.user.avatar })) : [];
  if (banCache.size > 200) banCache.clear();
  banCache.set(guild.id, { at: Date.now(), list });
  return list;
}

const days = (ms: number) => Math.floor(ms / 86_400_000);

export interface AltCheck {
  text: string;
  strong: boolean; // ties them to a banned member, not just a new account
  bannedId?: string;
}

export async function altChecks(guild: Guild, user: User, joinedAt: Date | null): Promise<AltCheck[]> {
  const flags: AltCheck[] = [];
  const age = days(Date.now() - user.createdTimestamp);
  if (age < 7) flags.push({ text: `Brand-new account: made ${age === 0 ? "today" : `${age} day${age === 1 ? "" : "s"} ago`}.`, strong: false });
  else if (age < 30 && !user.avatar) flags.push({ text: `New account (${age} days old) with no profile picture.`, strong: false });

  const banned = (await bans(guild)).filter((b) => b.id !== user.id);
  const sameAvatar = user.avatar ? banned.find((b) => b.avatar === user.avatar) : undefined;
  if (sameAvatar) flags.push({ text: `Same profile picture as banned member **${sameAvatar.username}** (<@${sameAvatar.id}>).`, strong: true, bannedId: sameAvatar.id });
  const mine = [user.username, user.globalName ?? ""].filter(Boolean);
  const lookAlike = banned.find((b) => b.id !== sameAvatar?.id && mine.some((n) => [b.username, b.globalName ?? ""].filter(Boolean).some((m) => namesLookAlike(n, m))));
  if (lookAlike) flags.push({ text: `Name looks like banned member **${lookAlike.username}** (<@${lookAlike.id}>).`, strong: true, bannedId: lookAlike.id });

  if (joinedAt) {
    const recentBan = await prisma.moderationCase.findFirst({
      where: { guildId: guild.id, action: "BAN", userId: { not: user.id }, createdAt: { gte: new Date(joinedAt.getTime() - 3600_000), lte: joinedAt } },
      orderBy: { createdAt: "desc" },
    });
    if (recentBan && age < 90) {
      const mins = Math.max(1, Math.round((joinedAt.getTime() - recentBan.createdAt.getTime()) / 60_000));
      flags.push({ text: `Joined ${mins} min after <@${recentBan.userId}> was banned, on a ${age}-day-old account.`, strong: true, bannedId: recentBan.userId });
    }
  }
  return flags;
}

export async function altFlags(guild: Guild, user: User, joinedAt: Date | null): Promise<string[]> {
  return (await altChecks(guild, user, joinedAt)).map((f) => f.text);
}

// A ban just happened: forget the cached ban list so the next check sees it.
export function forgetBans(guildId: string) {
  banCache.delete(guildId);
}
// ---- The full file for the dashboard ----

export async function memberFile(guild: Guild, userId: string) {
  const guildId = guild.id;
  const user = await guild.client.users.fetch(userId).catch(() => null);
  if (!user) return null;
  const member = await guild.members.fetch(userId).catch(() => null);
  const [joins, cases, notes, tickets, openTickets, reportsOn, reportsBy, appeals, apps, xp, voice, history] = await Promise.all([
    prisma.inviteJoin.findMany({ where: { guildId, memberId: userId }, orderBy: { joinedAt: "desc" }, take: 20 }),
    prisma.moderationCase.findMany({ where: { guildId, userId }, orderBy: { createdAt: "desc" }, take: 100 }),
    prisma.staffNote.findMany({ where: { guildId, userId }, orderBy: { createdAt: "desc" }, take: 50 }),
    prisma.ticket.count({ where: { guildId, userId } }),
    prisma.ticket.count({ where: { guildId, userId, status: { in: ["OPEN", "CLAIMED"] } } }),
    prisma.playerReport.count({ where: { guildId, reportedUserId: userId } }),
    prisma.playerReport.count({ where: { guildId, reporterId: userId } }),
    prisma.appeal.count({ where: { guildId, userId } }),
    prisma.application.count({ where: { guildId, userId } }),
    prisma.memberXp.findUnique({ where: { guildId_userId: { guildId, userId } } }),
    prisma.voiceActivity.findUnique({ where: { guildId_userId: { guildId, userId } } }),
    prisma.logEntry.findMany({ where: { guildId, userIds: { has: userId } }, orderBy: { createdAt: "desc" }, take: 40 }),
  ]);
  const last = joins[0];
  const joinedAt = member?.joinedAt ?? last?.joinedAt ?? null;
  const current = [user.username, user.globalName ?? "", member?.nickname ?? ""].filter(Boolean);
  const [names, flags, banned] = await Promise.all([
    pastNames(guildId, userId, current),
    altFlags(guild, user, joinedAt),
    member ? Promise.resolve(false) : guild.bans.fetch(userId).then(() => true).catch(() => false),
  ]);
  const roles = member
    ? [...member.roles.cache.values()]
        .filter((r) => r.id !== guildId)
        .sort((a, b) => b.position - a.position)
        .map((r) => ({ id: r.id, name: r.name, color: r.hexColor === "#000000" ? null : r.hexColor }))
    : [];
  return {
    user: {
      id: user.id,
      username: user.username,
      displayName: member?.displayName ?? user.globalName ?? user.username,
      avatar: user.displayAvatarURL({ size: 128 }),
      bot: user.bot,
      createdAt: user.createdAt.toISOString(),
    },
    inServer: !!member,
    banned,
    joinedAt: joinedAt?.toISOString() ?? null,
    joinCount: joins.length,
    invitedBy: last?.inviterId ?? null,
    inviteCode: last?.code ?? null,
    timeoutUntil: member?.communicationDisabledUntil && member.communicationDisabledUntil > new Date() ? member.communicationDisabledUntil.toISOString() : null,
    inVoice: member?.voice.channelId ?? null,
    roles,
    pastNames: names,
    flags,
    level: xp ? { level: xp.level, xp: xp.xp, prestige: xp.prestige } : null,
    voiceMinutes: voice?.totalMinutes ?? 0,
    counts: { tickets, openTickets, reportsOn, reportsBy, appeals, applications: apps },
    cases: cases.map((c) => ({ id: c.id, number: c.caseNumber, action: c.action, reason: c.reason, moderatorId: c.moderatorId, createdAt: c.createdAt.toISOString() })),
    notes: notes.map((n) => ({ id: n.id, text: n.text, authorId: n.authorId, createdAt: n.createdAt.toISOString() })),
    history: history.map((h) => ({ id: h.id, kind: h.kind, group: h.group, text: h.text, createdAt: h.createdAt.toISOString() })),
  };
}

// ---- Actions from the dashboard ----

export type MemberAction = "warn" | "timeout" | "untimeout" | "kick" | "ban";

export async function memberAction(guild: Guild, actorId: string, userId: string, action: MemberAction, reason: string, minutes = 60): Promise<{ ok: boolean; message: string }> {
  const why = reason.trim().slice(0, 500) || "No reason given";
  if (userId === actorId) return { ok: false, message: "You can't do that to yourself." };
  if (userId === guild.client.user.id) return { ok: false, message: "Spartacus can't do that to itself." };
  if (userId === guild.ownerId) return { ok: false, message: "You can't do that to the server owner." };
  const member = await guild.members.fetch(userId).catch(() => null);
  if (member && actorId !== guild.ownerId) {
    const actor = await guild.members.fetch(actorId).catch(() => null);
    if (!actor || member.roles.highest.comparePositionTo(actor.roles.highest) >= 0) return { ok: false, message: "Their top role is equal to or above yours." };
  }
  const tag = member?.user.username ?? userId;
  const log = (a: "WARN" | "MUTE" | "UNMUTE" | "KICK" | "BAN", r: string) => logCase({ guildId: guild.id, userId, action: a, reason: r, moderatorId: actorId, client: guild.client });
  switch (action) {
    case "warn": {
      const c = await log("WARN", why);
      await member?.send(`You were warned in **${guild.name}**: ${why}`).catch(() => null);
      return { ok: true, message: `Warned ${tag} (case #${c.caseNumber}).` };
    }
    case "timeout": {
      if (!member) return { ok: false, message: "They're not in the server." };
      if (!member.moderatable) return { ok: false, message: "Spartacus can't time them out. Move its role above theirs." };
      const mins = Math.min(40320, Math.max(1, Math.round(minutes)));
      await member.timeout(mins * 60_000, why);
      await log("MUTE", `${why} (${mins}m)`);
      return { ok: true, message: `Timed out ${tag} for ${mins} min.` };
    }
    case "untimeout": {
      if (!member) return { ok: false, message: "They're not in the server." };
      await member.timeout(null, why);
      await log("UNMUTE", why);
      return { ok: true, message: `Removed ${tag}'s timeout.` };
    }
    case "kick": {
      if (!member) return { ok: false, message: "They're not in the server." };
      if (!member.kickable) return { ok: false, message: "Spartacus can't kick them. Move its role above theirs." };
      await member.kick(why);
      await log("KICK", why);
      return { ok: true, message: `Kicked ${tag}.` };
    }
    case "ban": {
      if (member && !member.bannable) return { ok: false, message: "Spartacus can't ban them. Move its role above theirs." };
      await guild.bans.create(userId, { reason: why });
      await log("BAN", why);
      return { ok: true, message: `Banned ${tag}.` };
    }
  }
}
