import {
  AuditLogEvent,
  ChannelType,
  EmbedBuilder,
  GuildMemberFlags,
  MessageFlags,
  UserFlags,
  type AnyThreadChannel,
  type Client,
  type ReadonlyCollection,
  type GuildMember,
  type GuildScheduledEvent,
  type Message,
  type PartialGuildMember,
  type PartialGuildScheduledEvent,
  type PartialMessage,
  type PartialPollAnswer,
  type PartialThreadMember,
  type PartialUser,
  type PollAnswer,
  type Snowflake,
  type ThreadMember,
  type User,
  type VoiceChannelEffect,
} from "discord.js";
import { prisma } from "../../lib/prisma";
import { isLeader } from "../../lib/leader";
import { postLog, wantsLog, loggingConfig } from "./logSink";
import { joinSourceOf } from "../community/inviteTracking";

// The 15 logs added on 2026-12-22 (Moderation › Audit Log): mass mentions,
// join flags and invites, timeouts ending, onboarding, server profiles,
// voice time, soundboard, voice status, poll votes, event interest, thread
// activity, announcements published and the weekly mod report. Ghost pings
// live in logger.ts, next to the delete and edit logs they come from.

const embed = (color: number) => new EmbedBuilder().setColor(color).setTimestamp();
const ts = (ms: number, style = "R") => `<t:${Math.floor(ms / 1000)}:${style}>`;
const safe = (s: string) => s.replace(/[*_`~|]/g, (c) => `\\${c}`);
const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));
const clip = (s: string, n: number) => (s.length > n ? `${s.slice(0, n)}…` : s);

export function duration(ms: number) {
  const m = Math.round(ms / 60_000);
  if (m < 1) return "less than a minute";
  if (m < 60) return `${m} min`;
  const h = Math.floor(m / 60);
  if (h < 24) return `${h} h ${m % 60} min`;
  return `${Math.floor(h / 24)} d ${h % 24} h`;
}

// ---- @everyone, @here and mass mentions ----

export async function onMassMention(m: Message) {
  if (!m.guild || m.author.bot || m.system) return;
  const ev = /@everyone/.test(m.content);
  const here = /@here/.test(m.content);
  const users = new Set(m.mentions.users.keys());
  users.delete(m.author.id);
  const roles = [...m.mentions.roles.keys()];
  const count = users.size + roles.length;
  if (!ev && !here && count < 5) return;
  if (!(await wantsLog(m.guild.id, "logMassMentions", m.channelId))) return;
  const lines = [`📣 <@${m.author.id}> ${ev ? "used **@everyone**" : here ? "used **@here**" : `pinged **${count}** people and roles at once`} in <#${m.channelId}> · [Jump to message](${m.url})`];
  if (ev || here) {
    lines.push(
      m.mentions.everyone
        ? `**Reached:** ${ev ? `everyone (${m.guild.memberCount} members)` : "everyone who's online"}`
        : "**Reached:** nobody. They don't have permission, so Discord sent it as plain text. Logged because they tried."
    );
  }
  if (count) lines.push(`**Pinged:** ${[...[...users].map((id) => `<@${id}>`), ...roles.map((id) => `<@&${id}>`)].slice(0, 25).join(", ")}${count > 25 ? ` and ${count - 25} more` : ""}`);
  lines.push(`**Message:** ${clip(m.content, 1200)}`);
  await postLog(m.client, m.guild.id, "logMassMentions", embed(0xf97316).setDescription(lines.join("\n")), { aboutChannelId: m.channelId });
}

// ---- On join: Discord's flags and how they got in ----

export interface JoinExtras {
  flagLines: string[];
  inviteLine: string | null;
}

export async function joinExtras(member: GuildMember): Promise<JoinExtras> {
  const config = await loggingConfig(member.guild.id);
  const out: JoinExtras = { flagLines: [], inviteLine: null };
  if (config?.logJoinFlags) {
    const flags = member.user.flags ?? (await member.user.fetchFlags().catch(() => null));
    if (flags?.has(UserFlags.Spammer)) out.flagLines.push("🚩 Discord marks this account as a **likely spammer**");
    if (flags?.has(UserFlags.Quarantined)) out.flagLines.push("🚩 Discord has **quarantined** this account (it can't send messages or DMs until it's cleared)");
    if (member.flags.has(GuildMemberFlags.BypassesVerification)) out.flagLines.push("ℹ️ **Skips verification:** let in without the rules check");
    if (member.flags.has(GuildMemberFlags.DidRejoin)) out.flagLines.push("🔁 Has been in this server before");
  }
  if (config?.logJoinInvite) {
    const src = await joinSourceOf(member.guild.id, member.id);
    if (src?.code) out.inviteLine = `**How they joined:** invite \`${src.code}\`${src.inviterId ? ` made by <@${src.inviterId}>` : ""}${src.uses ? ` (used ${src.uses} times now)` : ""}`;
    else if (src) out.inviteLine = `**How they joined:** not a normal invite: ${member.guild.vanityURLCode ? `your own link discord.gg/${member.guild.vanityURLCode}, ` : ""}Server Discovery, or added by a bot`;
    else out.inviteLine = "**How they joined:** couldn't tell (Spartacus can't see this server's invites; it needs the Manage Server permission)";
  }
  return out;
}

// ---- Timeouts running out on their own ----

export async function onTimeoutChange(oldMember: GuildMember | PartialGuildMember, member: GuildMember) {
  const until = member.communicationDisabledUntilTimestamp;
  const oldUntil = oldMember.partial ? undefined : oldMember.communicationDisabledUntilTimestamp;
  const where = { guildId: member.guild.id, userId: member.id };
  if (until && until > Date.now()) {
    if (until === oldUntil) return;
    if (!(await wantsLog(member.guild.id, "logTimeoutEnds"))) return;
    await sleep(1500);
    const logs = await member.guild.fetchAuditLogs({ type: AuditLogEvent.MemberUpdate, limit: 6 }).catch(() => null);
    const e = logs?.entries.find((x) => x.targetId === member.id && Date.now() - x.createdTimestamp < 20_000 && x.changes.some((c) => c.key === "communication_disabled_until"));
    const data = { until: new Date(until), byId: e?.executorId ?? null, reason: e?.reason?.slice(0, 500) ?? null };
    await prisma.timeoutWatch.upsert({ where: { guildId_userId: where }, create: { ...where, ...data }, update: data }).catch(() => null);
  } else {
    // Taken off early: the normal "Timeout removed" log covers it.
    await prisma.timeoutWatch.deleteMany({ where: { ...where, until: { gt: new Date(Date.now() + 5000) } } }).catch(() => null);
  }
}

export function startTimeoutWatch(client: Client) {
  setInterval(async () => {
    if (!isLeader()) return;
    const due = await prisma.timeoutWatch.findMany({ where: { until: { lte: new Date() } }, take: 50 }).catch(() => []);
    for (const w of due) {
      await prisma.timeoutWatch.delete({ where: { guildId_userId: { guildId: w.guildId, userId: w.userId } } }).catch(() => null);
      const guild = client.guilds.cache.get(w.guildId);
      const member = guild ? await guild.members.fetch(w.userId).catch(() => null) : null;
      if (!guild || !member || member.isCommunicationDisabled()) continue;
      const lines = [`⏱️ **Timeout ended on its own:** <@${w.userId}>`, w.byId ? `**Given by:** <@${w.byId}>` : null, w.reason ? `**Reason it was given:** ${w.reason}` : null, "They can talk again."];
      await postLog(client, w.guildId, "logTimeoutEnds", embed(0x22c55e).setDescription(lines.filter(Boolean).join("\n")).setThumbnail(member.displayAvatarURL()));
    }
  }, 30_000);
}

// ---- Onboarding and the rules check ----

export async function onOnboardingChange(oldMember: GuildMember | PartialGuildMember, member: GuildMember) {
  if (oldMember.partial) return;
  const guildId = member.guild.id;
  const since = member.joinedTimestamp ? ` · ${duration(Date.now() - member.joinedTimestamp)} after joining` : "";
  if (oldMember.pending && !member.pending && (await wantsLog(guildId, "logOnboarding"))) {
    await postLog(member.client, guildId, "logOnboarding", embed(0x22c55e).setDescription(`📜 <@${member.id}> accepted the server rules${since}\nThey can now talk in the server.`));
  }
  const done = GuildMemberFlags.CompletedOnboarding;
  if (!oldMember.flags.has(done) && member.flags.has(done) && (await wantsLog(guildId, "logOnboarding"))) {
    const roles = member.roles.cache.filter((r) => r.id !== guildId).map((r) => `<@&${r.id}>`);
    await postLog(
      member.client,
      guildId,
      "logOnboarding",
      embed(0x0ea5e9).setDescription(
        [`🧭 <@${member.id}> finished onboarding${since}`, `**Roles they have now:** ${roles.length ? roles.join(", ").slice(0, 1500) : "none"}`, "-# Discord doesn't tell bots the exact answers, only the roles and channels the answers gave them."].join("\n")
      )
    );
  }
}

// ---- Server-only profile: avatar, banner, server tag ----

export async function onServerProfileChange(oldMember: GuildMember | PartialGuildMember, member: GuildMember) {
  if (oldMember.partial) return;
  const changes: [string, string | null, string | null][] = [];
  if (oldMember.avatar !== member.avatar) changes.push(["avatar", oldMember.avatarURL({ size: 256 }), member.avatarURL({ size: 256 })]);
  if (oldMember.banner !== member.banner) changes.push(["banner", oldMember.bannerURL({ size: 512 }), member.bannerURL({ size: 512 })]);
  if (!changes.length || !(await wantsLog(member.guild.id, "logServerProfiles"))) return;
  for (const [kind, before, after] of changes) {
    const e = embed(0x0ea5e9).setDescription(
      [`🖼️ <@${member.id}> ${after ? "changed" : "removed"} their **server ${kind}**`, "Only in this server, not their main Discord profile", before ? `[Old ${kind}](${before})` : `**Before:** none`, after ? `**New ${kind}:** ${kind === "avatar" ? "on the right" : "below"}` : null]
        .filter(Boolean)
        .join("\n")
    );
    if (after && kind === "avatar") e.setThumbnail(after);
    if (after && kind === "banner") e.setImage(after);
    await postLog(member.client, member.guild.id, "logServerProfiles", e);
  }
}

export async function onServerTagChange(oldUser: User | PartialUser, user: User) {
  if (oldUser.partial) return;
  const o = oldUser.primaryGuild, n = user.primaryGuild;
  const oTag = o?.identityEnabled ? o.tag : null;
  const nTag = n?.identityEnabled ? n.tag : null;
  if (oTag === nTag && o?.identityGuildId === n?.identityGuildId) return;
  for (const guild of user.client.guilds.cache.values()) {
    if (!guild.members.cache.has(user.id) || !(await wantsLog(guild.id, "logServerProfiles"))) continue;
    const from = (id: string | null | undefined) => (id === guild.id ? "this server" : "another server");
    await postLog(
      user.client,
      guild.id,
      "logServerProfiles",
      embed(0x0ea5e9).setDescription(
        [`🏷️ <@${user.id}> ${nTag ? "changed their server tag" : "took off their server tag"}`, `**Before:** ${oTag ? `\`${oTag}\` (${from(o?.identityGuildId)})` : "none"}`, `**After:** ${nTag ? `\`${nTag}\` (${from(n?.identityGuildId)})` : "none"}`].join("\n")
      )
    );
  }
}

// ---- Time spent in voice ----

export async function voiceStarted(guildId: string, userId: string, channelId: string) {
  const data = { channelId, since: new Date() };
  await prisma.voiceSessionStart.upsert({ where: { guildId_userId: { guildId, userId } }, create: { guildId, userId, ...data }, update: data }).catch(() => null);
}

// How long they were in the channel they just left, if it was seen.
export async function voiceEnded(guildId: string, userId: string, channelId: string): Promise<number | null> {
  const row = await prisma.voiceSessionStart.findUnique({ where: { guildId_userId: { guildId, userId } } }).catch(() => null);
  await prisma.voiceSessionStart.deleteMany({ where: { guildId, userId } }).catch(() => null);
  return row && row.channelId === channelId ? Date.now() - row.since.getTime() : null;
}

// ---- Soundboard and emoji effects ----

const recentSounds = new Map<string, number[]>();

export async function onVoiceEffect(e: VoiceChannelEffect) {
  if (!(await wantsLog(e.guild.id, "logSoundboard", e.channelId))) return;
  let what: string;
  if (e.soundId !== null && e.soundId !== undefined) {
    const s = e.soundboardSound;
    what = `played ${s?.emoji ? `${s.emoji} ` : "🔊 "}**${safe(s?.name ?? "a built-in sound")}** from the soundboard`;
  } else if (e.emoji) {
    what = `sent the ${e.emoji} effect`;
  } else return;
  const key = `${e.guild.id}:${e.userId}`;
  const list = (recentSounds.get(key) ?? []).filter((t) => Date.now() - t < 60_000);
  list.push(Date.now());
  recentSounds.set(key, list);
  if (recentSounds.size > 2000) recentSounds.delete(recentSounds.keys().next().value!);
  const name = e.channel?.name;
  const lines = [`🔊 <@${e.userId}> ${what} in <#${e.channelId}>${name ? ` (**${safe(name)}**)` : ""}`];
  if (list.length >= 4) lines.push(`**Heads up:** ${list.length} in the last minute from them`);
  await postLog(e.guild.client, e.guild.id, "logSoundboard", embed(0x00e5ff).setDescription(lines.join("\n")), { aboutChannelId: e.channelId });
}

// ---- Voice channel status (Discord sends it as a raw event) ----

const statuses = new Map<string, string>();

export async function onRawPacket(client: Client, packet: { t?: string | null; d?: unknown }) {
  if (packet.t !== "VOICE_CHANNEL_STATUS_UPDATE") return;
  const d = packet.d as { id: string; guild_id: string; status?: string | null };
  const before = statuses.has(d.id) ? statuses.get(d.id)! : undefined;
  const after = d.status?.trim() || null;
  if (after) statuses.set(d.id, after);
  else statuses.delete(d.id);
  if (before === after || (before === undefined && !after)) return;
  if (!(await wantsLog(d.guild_id, "logVoiceStatus", d.id))) return;
  const guild = client.guilds.cache.get(d.guild_id);
  if (!guild) return;
  await sleep(1500);
  // 192 = voice channel status set, 193 = cleared.
  const logs = await guild.fetchAuditLogs({ type: (after ? 192 : 193) as AuditLogEvent, limit: 5 }).catch(() => null);
  const by = logs?.entries.find((x) => Date.now() - x.createdTimestamp < 20_000 && ((x.extra as { channel?: { id: string } } | null)?.channel?.id === d.id || x.targetId === d.id))?.executorId;
  const name = guild.channels.cache.get(d.id)?.name;
  const lines = [
    `🏷️ ${by ? `<@${by}>` : "Someone"} ${after ? "set the status of" : "cleared the status of"} <#${d.id}>${name ? ` (**${safe(name)}**)` : ""}`,
    `**Before:** ${before === undefined ? "*(not known: it was set before Spartacus last started)*" : before ? safe(before) : "*none*"}`,
    `**After:** ${after ? safe(after) : "*none*"}`,
  ];
  await postLog(client, guild.id, "logVoiceStatus", embed(0x00e5ff).setDescription(lines.join("\n")), { aboutChannelId: d.id });
}

// ---- Each poll vote ----

export async function onPollVote(answer: PollAnswer | PartialPollAnswer, userId: Snowflake, added: boolean) {
  const first = answer.poll?.message;
  if (!first?.guildId || !(await wantsLog(first.guildId, "logPollVotes", first.channelId))) return;
  const msg = first.partial ? await first.fetch().catch(() => null) : first;
  const poll = msg?.poll;
  const text = poll?.answers.get(answer.id)?.text ?? ("text" in answer ? answer.text : null) ?? `answer ${answer.id}`;
  const totals = poll ? [...poll.answers.values()].map((a) => `${safe(a.text ?? "?")} ${a.voteCount}`).join(" · ") : null;
  const lines = [
    `🗳️ <@${userId}> ${added ? "voted for" : "took back their vote for"} **${safe(text)}**`,
    `**Poll:** ${poll?.question.text ? `"${safe(poll.question.text)}"` : "a poll"} in <#${first.channelId}>${msg ? ` · [Jump to poll](${msg.url})` : ""}`,
    totals ? `**Votes now:** ${totals}` : null,
  ];
  await postLog(first.client, first.guildId, "logPollVotes", embed(0x5865f2).setDescription(lines.filter(Boolean).join("\n")), { aboutChannelId: first.channelId });
}

// ---- Interest in server events ----

export async function onEventInterest(ev: GuildScheduledEvent | PartialGuildScheduledEvent, user: User, added: boolean) {
  const guild = ev.guild;
  if (!guild || !(await wantsLog(guild.id, "logEventInterest"))) return;
  const full = await guild.scheduledEvents.fetch({ guildScheduledEvent: ev.id, withUserCount: true }).catch(() => null);
  const name = full?.name ?? ("name" in ev ? ev.name : null) ?? "an event";
  const lines = [
    `${added ? "⭐" : "☆"} <@${user.id}> ${added ? "is interested in" : "is no longer interested in"} **${safe(name)}**`,
    full?.scheduledStartTimestamp ? `**Starts:** ${ts(full.scheduledStartTimestamp, "F")}${full.channelId ? ` in <#${full.channelId}>` : ""}` : null,
    full?.userCount !== undefined && full?.userCount !== null ? `**Interested now:** ${full.userCount}` : null,
  ];
  await postLog(guild.client, guild.id, "logEventInterest", embed(0x22c55e).setDescription(lines.filter(Boolean).join("\n")), { authorIsBot: user.bot });
}

// ---- Thread activity ----

export async function onThreadMembers(
  added: ReadonlyCollection<Snowflake, ThreadMember>,
  removed: ReadonlyCollection<Snowflake, ThreadMember | PartialThreadMember>,
  thread: AnyThreadChannel
) {
  const me = thread.client.user.id;
  const joins = [...added.keys()].filter((id) => id !== me);
  const leaves = [...removed.keys()].filter((id) => id !== me);
  if (!joins.length && !leaves.length) return;
  if (!(await wantsLog(thread.guildId, "logThreadActivity", thread.parentId))) return;
  const where = `<#${thread.id}> (**${safe(thread.name)}**)${thread.parentId ? ` in <#${thread.parentId}>` : ""}`;
  const lines = [
    ...joins.map((id) => `➕ <@${id}> joined the thread ${where}`),
    ...leaves.map((id) => `➖ <@${id}> left the thread ${where}`),
    thread.memberCount !== null ? `**In it now:** ${thread.memberCount}` : null,
  ];
  await postLog(thread.client, thread.guildId, "logThreadActivity", embed(0x5865f2).setDescription(lines.filter(Boolean).join("\n").slice(0, 4000)), { aboutChannelId: thread.parentId });
}

const archiveText = (min: number | null) => (!min ? "a while" : min >= 10080 ? "a week" : min >= 4320 ? "3 days" : min >= 1440 ? "a day" : "an hour");

// Someone closing or reopening a thread is in the audit log (Threads log);
// this catches the ones Discord does by itself.
export async function onThreadArchiveChange(oldThread: AnyThreadChannel, thread: AnyThreadChannel) {
  if (oldThread.archived === thread.archived || oldThread.archived === null) return;
  if (!(await wantsLog(thread.guildId, "logThreadActivity", thread.parentId))) return;
  await sleep(2000);
  const logs = await thread.guild.fetchAuditLogs({ type: AuditLogEvent.ThreadUpdate, limit: 5 }).catch(() => null);
  if (logs?.entries.some((x) => x.targetId === thread.id && Date.now() - x.createdTimestamp < 20_000)) return;
  const where = `<#${thread.id}> (**${safe(thread.name)}**)${thread.parentId ? ` in <#${thread.parentId}>` : ""}`;
  const text = thread.archived ? `📦 Thread ${where} closed on its own after ${archiveText(thread.autoArchiveDuration)} with no messages` : `📂 Thread ${where} reopened because someone posted in it`;
  await postLog(thread.client, thread.guildId, "logThreadActivity", embed(0x5865f2).setDescription(text), { aboutChannelId: thread.parentId });
}

// ---- Announcements published to following servers ----

const published = new Set<string>();

export async function onAnnouncePublish(oldMessage: Message | PartialMessage, message: Message | PartialMessage) {
  if (!message.guildId || message.channel?.type !== ChannelType.GuildAnnouncement) return;
  const now = message.flags?.has(MessageFlags.Crossposted);
  const was = oldMessage.partial ? null : oldMessage.flags.has(MessageFlags.Crossposted);
  if (!now || was === true || published.has(message.id)) return;
  if (was === null && Date.now() - message.createdTimestamp > 30 * 60_000) return;
  published.add(message.id);
  if (published.size > 1000) published.delete(published.values().next().value!);
  if (!(await wantsLog(message.guildId, "logAnnouncePublish", message.channelId))) return;
  const lines = [
    `📢 A post in <#${message.channelId}> was published to the servers that follow it · [Jump to post](${message.url})`,
    message.author ? `**Posted by:** <@${message.author.id}>` : null,
    message.content ? `**Post:** ${clip(message.content, 1200)}` : message.embeds?.[0]?.title ? `**Post:** ${safe(message.embeds[0].title)}` : null,
    "-# Discord doesn't tell bots who pressed Publish.",
  ];
  await postLog(message.client, message.guildId, "logAnnouncePublish", embed(0xf2b33d).setDescription(lines.filter(Boolean).join("\n")), { aboutChannelId: message.channelId });
}

// ---- Weekly mod report ----

const DAYS = ["Sunday", "Monday", "Tuesday", "Wednesday", "Thursday", "Friday", "Saturday"];

function localParts(date: Date, timeZone: string) {
  const parts = Object.fromEntries(
    new Intl.DateTimeFormat("en-US", { timeZone, weekday: "short", hour: "numeric", hourCycle: "h23", year: "numeric", month: "2-digit", day: "2-digit" })
      .formatToParts(date)
      .map((p) => [p.type, p.value])
  );
  return { weekday: ["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"].indexOf(parts.weekday), hour: Number(parts.hour) % 24, date: `${parts.year}-${parts.month}-${parts.day}` };
}

interface Tally {
  bans: number;
  cmdBans: number;
  kicks: number;
  timeouts: number;
  deletes: number;
  automod: number;
  joins: number;
  leaves: number;
  mods: Map<string, { bans: number; kicks: number; timeouts: number; deletes: number }>;
  days: number[];
}

// Counts are worked out from the saved log history, so they cover the
// kinds of logs that were switched on.
export function tallyLogs(rows: { kind: string; text: string; createdAt: Date }[], timeZone: string): Tally {
  const t: Tally = { bans: 0, cmdBans: 0, kicks: 0, timeouts: 0, deletes: 0, automod: 0, joins: 0, leaves: 0, mods: new Map(), days: [0, 0, 0, 0, 0, 0, 0] };
  const mod = (id: string | undefined, key: "bans" | "kicks" | "timeouts" | "deletes", at: Date) => {
    t.days[localParts(at, timeZone).weekday] += 1;
    if (!id) return;
    const m = t.mods.get(id) ?? { bans: 0, kicks: 0, timeouts: 0, deletes: 0 };
    m[key] += 1;
    t.mods.set(id, m);
  };
  const by = (text: string) => text.match(/By <@!?(\d{15,21})>/)?.[1];
  for (const r of rows) {
    if (r.kind === "logMemberBanned") {
      t.bans++;
      mod(by(r.text), "bans", r.createdAt);
    } else if (r.kind === "logModerationBan") t.cmdBans++;
    else if (r.kind === "logKicks" && /Kicked/i.test(r.text)) {
      t.kicks++;
      mod(by(r.text), "kicks", r.createdAt);
    } else if (r.kind === "logMemberMuted") {
      t.timeouts++;
      mod(by(r.text), "timeouts", r.createdAt);
    } else if (r.kind === "logDeletes") {
      const who = r.text.match(/deleted by <@!?(\d{15,21})>/)?.[1];
      if (who) {
        t.deletes++;
        mod(who, "deletes", r.createdAt);
      }
    } else if (r.kind === "logAutoMod" && /AutoMod blocked/.test(r.text)) t.automod++;
    else if (r.kind === "logJoinsLeaves" && /joined the server/.test(r.text)) t.joins++;
    else if (r.kind === "logJoinsLeaves" && /left the server/.test(r.text)) t.leaves++;
  }
  if (!t.bans) t.bans = t.cmdBans;
  return t;
}

export function reportLines(cur: Tally, prev: Tally, memberCount: number, from: Date, to: Date, timeZone: string) {
  const day = (d: Date) => d.toLocaleDateString("en-US", { timeZone, month: "short", day: "numeric" });
  const diff = (a: number, b: number) => (a === b ? "same" : a > b ? `up ${a - b}` : `down ${b - a}`);
  const mods = [...cur.mods.entries()].sort((a, b) => Object.values(b[1]).reduce((x, y) => x + y, 0) - Object.values(a[1]).reduce((x, y) => x + y, 0)).slice(0, 10);
  const busiest = cur.days.some((n) => n) ? DAYS[cur.days.indexOf(Math.max(...cur.days))] : null;
  return [
    `📊 **Weekly mod report** · ${day(from)} to ${day(to)}`,
    "",
    `**Bans:** ${cur.bans} · **Kicks:** ${cur.kicks} · **Timeouts:** ${cur.timeouts}`,
    `**Messages deleted by mods:** ${cur.deletes} · **AutoMod blocks:** ${cur.automod}`,
    `**Members:** +${cur.joins} joined, ${cur.leaves} left (${memberCount} now)`,
    "",
    "**By mod:**",
    ...(mods.length ? mods.map(([id, m]) => `• <@${id}>: ${m.bans} bans, ${m.kicks} kicks, ${m.timeouts} timeouts, ${m.deletes} deletes`) : ["• Nothing this week"]),
    "",
    busiest ? `**Busiest day:** ${busiest}` : null,
    `**Compared to last week:** bans ${diff(cur.bans, prev.bans)}, timeouts ${diff(cur.timeouts, prev.timeouts)}, AutoMod blocks ${diff(cur.automod, prev.automod)}`,
    "-# Counted from the logs that were switched on.",
  ].filter((l) => l !== null) as string[];
}

async function runWeeklyReports(client: Client) {
  if (!isLeader()) return;
  const configs = await prisma.loggingConfig.findMany({ where: { weeklyModReport: true } }).catch(() => []);
  for (const cfg of configs) {
    const guild = client.guilds.cache.get(cfg.guildId);
    if (!guild) continue;
    let p: ReturnType<typeof localParts>;
    try {
      p = localParts(new Date(), cfg.reportTimeZone);
    } catch {
      p = localParts(new Date(), "UTC");
    }
    if (p.weekday !== cfg.reportDay || p.hour !== cfg.reportHour || cfg.lastReportWeek === p.date) continue;
    // Claimed first, so two copies of the bot never post it twice.
    const claimed = await prisma.loggingConfig.updateMany({ where: { guildId: cfg.guildId, OR: [{ lastReportWeek: null }, { lastReportWeek: { not: p.date } }] }, data: { lastReportWeek: p.date } });
    if (!claimed.count) continue;
    const now = new Date();
    const weekAgo = new Date(now.getTime() - 7 * 86_400_000);
    const twoWeeks = new Date(now.getTime() - 14 * 86_400_000);
    const rows = await prisma.logEntry.findMany({ where: { guildId: cfg.guildId, createdAt: { gte: twoWeeks } }, select: { kind: true, text: true, createdAt: true } }).catch(() => []);
    const tz = cfg.reportTimeZone;
    const cur = tallyLogs(rows.filter((r) => r.createdAt >= weekAgo), tz);
    const prev = tallyLogs(rows.filter((r) => r.createdAt < weekAgo), tz);
    await postLog(client, cfg.guildId, "weeklyModReport", embed(0xf2b33d).setDescription(reportLines(cur, prev, guild.memberCount, weekAgo, now, tz).join("\n").slice(0, 4000)));
  }
}

export function startWeeklyReport(client: Client) {
  setTimeout(() => void runWeeklyReports(client).catch(() => null), 90_000);
  setInterval(() => void runWeeklyReports(client).catch(() => null), 10 * 60_000);
}
