import {
  ChannelType,
  EmbedBuilder,
  GuildOnboardingPromptType,
  OverwriteType,
  PermissionFlagsBits as F,
  type Client,
  type Guild,
  type GuildMember,
  type Message,
  type MessageReaction,
  type PartialMessageReaction,
} from "discord.js";
import cron from "node-cron";
import { deadRefs, isToolKey, kitChannelName, localClock, parseMemberList, removeDeadRefs, styleName, toMinutes } from "@spartacus/shared";
import { prisma } from "../../lib/prisma";
import { guildsWith, readState, saveTool, tool, writeState } from "../../lib/toolSettings";
import { isLeader } from "../../lib/leader";

// ---- Health check ----

export interface HealthIssue {
  text: string;
  fixable: boolean;
}

const NEEDED: [bigint, string][] = [
  [F.ManageRoles, "Manage Roles"],
  [F.ManageChannels, "Manage Channels"],
  [F.ManageMessages, "Manage Messages"],
  [F.ManageWebhooks, "Manage Webhooks"],
  [F.ViewAuditLog, "View Audit Log"],
  [F.ModerateMembers, "Timeout Members"],
  [F.EmbedLinks, "Embed Links"],
  [F.AttachFiles, "Attach Files"],
];

export async function healthCheck(guild: Guild): Promise<{ issues: HealthIssue[]; fixable: number }> {
  const issues: HealthIssue[] = [];
  const me = guild.members.me;
  const missing = NEEDED.filter(([bit]) => !me?.permissions.has(bit)).map(([, n]) => n);
  if (missing.length) issues.push({ text: `Spartacus is missing server permissions: ${missing.join(", ")}.`, fixable: false });

  const channels = new Set(guild.channels.cache.keys());
  const roles = new Set(guild.roles.cache.keys());
  const rows = await prisma.toolSetting.findMany({ where: { guildId: guild.id, NOT: { key: { startsWith: "state:" } } } });
  let fixable = 0;
  const seenChannels = new Set<string>();
  const seenRoles = new Set<string>();
  for (const r of rows) {
    const dead = deadRefs(r.value, channels, roles);
    for (const d of dead) issues.push({ text: `Setting **${r.key}** (${d.path}) points at a deleted ${d.kind}.`, fixable: true });
    fixable += dead.length;
    // Live ids: can Spartacus still use them?
    const walk = (v: unknown, k = "") => {
      if (Array.isArray(v)) v.forEach((x) => (typeof x === "string" ? note(k, x) : walk(x, k)));
      else if (v && typeof v === "object") for (const [kk, vv] of Object.entries(v as Record<string, unknown>)) typeof vv === "string" ? note(kk, vv) : walk(vv, kk);
    };
    const note = (k: string, id: string) => {
      if (/channel(id)?s?$/i.test(k) && channels.has(id)) seenChannels.add(id);
      if (/role(id)?s?$/i.test(k) && roles.has(id)) seenRoles.add(id);
    };
    walk(r.value);
  }
  for (const id of seenChannels) {
    const c = guild.channels.cache.get(id)!;
    if (c.type === ChannelType.GuildCategory) continue;
    const p = me ? c.permissionsFor(me) : null;
    if (!p?.has(F.ViewChannel)) issues.push({ text: `Spartacus can't see <#${id}>, but a setting uses it.`, fixable: false });
    else if ("send" in c && c.type !== ChannelType.GuildVoice && !p.has(F.SendMessages)) issues.push({ text: `Spartacus can't post in <#${id}>, but a setting uses it.`, fixable: false });
  }
  const top = me?.roles.highest.position ?? 0;
  for (const id of seenRoles) {
    const role = guild.roles.cache.get(id)!;
    if (role.id !== guild.id && !role.managed && role.position >= top) issues.push({ text: `<@&${id}> is above Spartacus's role, so Spartacus can't give or take it.`, fixable: false });
  }

  // Panels from older modules.
  const panels = await prisma.rolePanel.findMany({ where: { guildId: guild.id }, select: { channelId: true, name: true } }).catch(() => [] as { channelId: string; name: string }[]);
  for (const p of panels) if (p.channelId && !channels.has(p.channelId)) issues.push({ text: `Role panel **${p.name}** is in a deleted channel.`, fixable: false });

  const use = await readState<Record<string, { n: number; last: number }>>(guild.id, "emojiUse", {});
  const since = await readState<number>(guild.id, "emojiSince", 0);
  if (since && Date.now() - since > 30 * 86_400_000) {
    const cutoff = Date.now() - 90 * 86_400_000;
    const unused = guild.emojis.cache.filter((e) => (use[e.id]?.last ?? 0) < cutoff).size;
    if (unused) issues.push({ text: `${unused} emoji${unused === 1 ? " hasn't" : "s haven't"} been used in 90 days (see the Upkeep page).`, fixable: false });
  }
  return { issues, fixable };
}

export async function fixHealth(guild: Guild): Promise<number> {
  const channels = new Set(guild.channels.cache.keys());
  const roles = new Set(guild.roles.cache.keys());
  const rows = await prisma.toolSetting.findMany({ where: { guildId: guild.id, NOT: { key: { startsWith: "state:" } } } });
  let fixed = 0;
  for (const r of rows) {
    const dead = deadRefs(r.value, channels, roles);
    if (!dead.length || !isToolKey(r.key)) continue;
    await saveTool(guild.id, r.key, removeDeadRefs(r.value, new Set(dead.map((d) => d.id))));
    fixed += dead.length;
  }
  return fixed;
}

// ---- Category kits ----

export async function makeKit(guild: Guild, kitId: string, name: string): Promise<{ error: string } | { made: string }> {
  const { kits } = await tool(guild.id, "categoryKits");
  const kit = kits.find((k) => k.id === kitId);
  if (!kit) return { error: "That kit was removed." };
  const clean = name.trim().slice(0, 80);
  if (!clean) return { error: "Give it a name." };
  const role = kit.makeRole ? await guild.roles.create({ name: clean, mentionable: true, reason: `Kit: ${kit.name}` }).catch(() => null) : null;
  if (kit.makeRole && !role) return { error: "Couldn't make the role. Spartacus needs Manage Roles." };
  const overwrites =
    kit.privateToRole && role
      ? [
          { id: guild.id, type: OverwriteType.Role, deny: [F.ViewChannel] },
          { id: role.id, type: OverwriteType.Role, allow: [F.ViewChannel] },
          { id: guild.client.user.id, type: OverwriteType.Member, allow: [F.ViewChannel, F.ManageChannels] },
        ]
      : [];
  const cat = await guild.channels.create({ name: clean, type: ChannelType.GuildCategory, permissionOverwrites: overwrites, reason: `Kit: ${kit.name}` }).catch(() => null);
  if (!cat) return { error: "Couldn't make the category. Spartacus needs Manage Channels." };
  let n = 0;
  for (const t of kit.textChannels) if (await guild.channels.create({ name: kitChannelName(t, clean, false), type: ChannelType.GuildText, parent: cat.id }).catch(() => null)) n++;
  for (const v of kit.voiceChannels) if (await guild.channels.create({ name: kitChannelName(v, clean, true), type: ChannelType.GuildVoice, parent: cat.id }).catch(() => null)) n++;
  return { made: `Made category **${clean}** with ${n} channel${n === 1 ? "" : "s"}${role ? ` and the <@&${role.id}> role` : ""}.` };
}

// ---- Emoji use tracking ----

const emojiCounts = new Map<string, Map<string, number>>();
const bump = (guildId: string, id: string) => {
  const g = emojiCounts.get(guildId) ?? new Map<string, number>();
  g.set(id, (g.get(id) ?? 0) + 1);
  emojiCounts.set(guildId, g);
};

export function onMessageStats(message: Message) {
  if (!message.guildId || message.author.bot) return;
  for (const m of message.content.matchAll(/<a?:\w+:(\d{15,21})>/g)) bump(message.guildId, m[1]);
  const w = weekly.get(message.guildId) ?? newWeek();
  w.messages++;
  const ch = message.channel.isThread() ? message.channel.parentId ?? message.channelId : message.channelId;
  w.channels[ch] = (w.channels[ch] ?? 0) + 1;
  weekly.set(message.guildId, w);
}

export function onReactionStats(r: MessageReaction | PartialMessageReaction) {
  if (r.message.guildId && r.emoji.id) bump(r.message.guildId, r.emoji.id);
}

export function onMemberJoinLeave(member: GuildMember | { guild: Guild }, joined: boolean) {
  const w = weekly.get(member.guild.id) ?? newWeek();
  if (joined) w.joins++;
  else w.leaves++;
  weekly.set(member.guild.id, w);
}

// ---- Weekly numbers for the owner report ----

interface Week {
  joins: number;
  leaves: number;
  messages: number;
  channels: Record<string, number>;
}
const newWeek = (): Week => ({ joins: 0, leaves: 0, messages: 0, channels: {} });
const weekly = new Map<string, Week>();
const weekKey = (d = new Date()) => {
  const day = (d.getUTCDay() + 6) % 7;
  return new Date(Date.UTC(d.getUTCFullYear(), d.getUTCMonth(), d.getUTCDate() - day)).toISOString().slice(0, 10);
};

async function flushStats() {
  for (const [guildId, counts] of emojiCounts) {
    const use = await readState<Record<string, { n: number; last: number }>>(guildId, "emojiUse", {});
    for (const [id, n] of counts) use[id] = { n: (use[id]?.n ?? 0) + n, last: Date.now() };
    await writeState(guildId, "emojiUse", use);
    if (!(await readState<number>(guildId, "emojiSince", 0))) await writeState(guildId, "emojiSince", Date.now());
  }
  emojiCounts.clear();
  const key = weekKey();
  for (const [guildId, w] of weekly) {
    const old = await readState<Week>(guildId, `week:${key}`, newWeek());
    const channels = { ...old.channels };
    for (const [c, n] of Object.entries(w.channels)) channels[c] = (channels[c] ?? 0) + n;
    await writeState(guildId, `week:${key}`, { joins: old.joins + w.joins, leaves: old.leaves + w.leaves, messages: old.messages + w.messages, channels });
  }
  weekly.clear();
}

export async function emojiReport(guild: Guild) {
  const use = await readState<Record<string, { n: number; last: number }>>(guild.id, "emojiUse", {});
  const since = await readState<number>(guild.id, "emojiSince", 0);
  return {
    since: since || null,
    emojis: [...guild.emojis.cache.values()].map((e) => ({ id: e.id, name: e.name ?? "", url: e.imageURL(), animated: !!e.animated, uses: use[e.id]?.n ?? 0, lastUsed: use[e.id]?.last ?? null })),
    stickers: [...guild.stickers.cache.values()].map((s) => ({ id: s.id, name: s.name, url: s.url, description: s.description ?? "" })),
  };
}

// ---- Bulk role from a list ----

export async function bulkRole(guild: Guild, text: string, roleId: string, give: boolean) {
  const role = guild.roles.cache.get(roleId);
  if (!role) return { error: "That role is gone." };
  const me = guild.members.me;
  if (!me || role.position >= me.roles.highest.position) return { error: "That role is above Spartacus's role." };
  const lines = parseMemberList(text);
  const all = await guild.members.fetch().catch(() => guild.members.cache);
  const find = (s: string) => {
    if (/^\d{15,21}$/.test(s)) return all.get(s);
    const l = s.toLowerCase();
    return all.find((m) => m.user.username.toLowerCase() === l) ?? all.find((m) => m.displayName.toLowerCase() === l) ?? all.find((m) => m.user.globalName?.toLowerCase() === l);
  };
  let done = 0;
  const notFound: string[] = [];
  for (const s of lines) {
    const m = find(s);
    if (!m) {
      notFound.push(s);
      continue;
    }
    const ok = give ? await m.roles.add(role, "Bulk role from a list").then(() => true, () => false) : await m.roles.remove(role, "Bulk role from a list").then(() => true, () => false);
    if (ok) done++;
  }
  return { done, notFound, total: lines.length };
}

// ---- Naming style rules ----

export async function namingCheck(guild: Guild) {
  const rules = await tool(guild.id, "namingRules");
  const out: { id: string; kind: "text" | "voice" | "category" | "role"; name: string; fixed: string; needsEmoji: boolean }[] = [];
  for (const c of guild.channels.cache.values()) {
    const kind = c.type === ChannelType.GuildCategory ? "category" : c.type === ChannelType.GuildVoice || c.type === ChannelType.GuildStageVoice ? "voice" : c.type === ChannelType.GuildText || c.type === ChannelType.GuildAnnouncement || c.type === ChannelType.GuildForum ? "text" : null;
    if (!kind) continue;
    const r = styleName(c.name, kind, rules);
    if (r.needsEmoji || r.fixed !== c.name) out.push({ id: c.id, kind, name: c.name, ...r });
  }
  for (const role of guild.roles.cache.values()) {
    if (role.id === guild.id || role.managed) continue;
    const r = styleName(role.name, "role", rules);
    if (r.fixed !== role.name) out.push({ id: role.id, kind: "role", name: role.name, ...r });
  }
  return out;
}

export async function namingFix(guild: Guild) {
  let fixed = 0;
  for (const x of await namingCheck(guild)) {
    if (x.needsEmoji) continue;
    const target = x.kind === "role" ? guild.roles.cache.get(x.id) : guild.channels.cache.get(x.id);
    if (target && (await target.setName(x.fixed, "Naming style rules").then(() => true, () => false))) fixed++;
  }
  return fixed;
}

// ---- Onboarding builder ----

export async function getOnboarding(guild: Guild) {
  const o = await guild.fetchOnboarding().catch(() => null);
  if (!o) return null;
  return {
    enabled: o.enabled,
    defaultChannelIds: [...o.defaultChannels.keys()],
    prompts: [...o.prompts.values()].map((p) => ({
      id: p.id,
      title: p.title,
      singleSelect: p.singleSelect,
      required: p.required,
      inOnboarding: p.inOnboarding,
      options: [...p.options.values()].map((op) => ({ id: op.id, title: op.title, description: op.description ?? "", emoji: op.emoji?.id ? `<:${op.emoji.name}:${op.emoji.id}>` : (op.emoji?.name ?? ""), roleIds: [...op.roles.keys()], channelIds: [...op.channels.keys()] })),
    })),
  };
}

export type OnboardingInput = NonNullable<Awaited<ReturnType<typeof getOnboarding>>>;

export async function saveOnboarding(guild: Guild, o: OnboardingInput): Promise<string | null> {
  const emojiOf = (e: string) => {
    const m = e.match(/^<a?:(\w+):(\d+)>$/);
    return m ? { id: m[2], name: m[1] } : e ? { name: e } : undefined;
  };
  try {
    await guild.editOnboarding({
      enabled: o.enabled,
      defaultChannels: o.defaultChannelIds,
      prompts: o.prompts.map((p) => ({
        id: p.id || undefined,
        title: p.title,
        singleSelect: p.singleSelect,
        required: p.required,
        inOnboarding: p.inOnboarding,
        type: GuildOnboardingPromptType.MultipleChoice,
        options: p.options.map((op) => ({ id: op.id || undefined, title: op.title, description: op.description || null, emoji: emojiOf(op.emoji), roles: op.roleIds, channels: op.channelIds })),
      })) as never,
    });
    return null;
  } catch (e) {
    const msg = e instanceof Error ? e.message : String(e);
    return /COMMUNITY|onboarding/i.test(msg) ? `Discord said: ${msg}. Onboarding needs a Community server with at least 7 default channels anyone can read.` : `Discord said: ${msg}`;
  }
}

// ---- Nightly cleanup ----

export async function runNightly(guild: Guild): Promise<string[]> {
  const cfg = await tool(guild.id, "nightlyCleanup");
  const done: string[] = [];
  if (cfg.archiveThreadsDays) {
    const active = await guild.channels.fetchActiveThreads().catch(() => null);
    let n = 0;
    for (const t of active?.threads.values() ?? []) {
      const last = t.lastMessageId ? Number((BigInt(t.lastMessageId) >> 22n) + 1420070400000n) : (t.createdTimestamp ?? Date.now());
      if (Date.now() - last > cfg.archiveThreadsDays * 86_400_000 && !t.flags.has("Pinned")) if (await t.setArchived(true, "Nightly cleanup").then(() => true, () => false)) n++;
    }
    if (n) done.push(`closed ${n} quiet thread${n === 1 ? "" : "s"}`);
  }
  let vc = 0;
  for (const catId of cfg.emptyVoiceCategoryIds) {
    for (const c of guild.channels.cache.filter((x) => x.parentId === catId && x.type === ChannelType.GuildVoice).values()) {
      if (c.isVoiceBased() && c.members.size === 0 && Date.now() - c.createdTimestamp! > 3600_000) if (await c.delete("Nightly cleanup: empty voice channel").then(() => true, () => false)) vc++;
    }
  }
  if (vc) done.push(`removed ${vc} empty voice channel${vc === 1 ? "" : "s"}`);
  let msgs = 0;
  for (const id of cfg.botMessageChannelIds) {
    const ch = guild.channels.cache.get(id);
    if (!ch || !("messages" in ch) || !("bulkDelete" in ch)) continue;
    const list = await ch.messages.fetch({ limit: 100 }).catch(() => null);
    const old = list?.filter((m) => m.author.id === guild.client.user.id && !m.pinned && Date.now() - m.createdTimestamp > cfg.botMessageDays * 86_400_000 && Date.now() - m.createdTimestamp < 13.9 * 86_400_000);
    if (old?.size) msgs += (await ch.bulkDelete(old, true).catch(() => null))?.size ?? 0;
  }
  if (msgs) done.push(`deleted ${msgs} old Spartacus message${msgs === 1 ? "" : "s"}`);
  const report = cfg.reportChannelId ? guild.channels.cache.get(cfg.reportChannelId) : null;
  if (report && "send" in report) await report.send({ content: done.length ? `🧹 Nightly cleanup: ${done.join(", ")}.` : "🧹 Nightly cleanup: nothing to tidy.", allowedMentions: { parse: [] } }).catch(() => null);
  return done;
}

// ---- Weekly owner report ----

export async function buildOwnerReport(guild: Guild) {
  const key = weekKey(new Date(Date.now() - 7 * 86_400_000));
  const thisWeek = await readState<Week>(guild.id, `week:${weekKey()}`, newWeek());
  const last = await readState<Week>(guild.id, `week:${key}`, newWeek());
  const w = Date.now() - new Date(`${weekKey()}T00:00:00Z`).getTime() < 2 * 86_400_000 ? last : thisWeek;
  const since = new Date(Date.now() - 7 * 86_400_000);
  const [cases, appeals, cmds] = await Promise.all([
    prisma.moderationCase.groupBy({ by: ["action"], where: { guildId: guild.id, createdAt: { gte: since } }, _count: true }).catch(() => []),
    prisma.appeal.count({ where: { guildId: guild.id, status: "PENDING" } }).catch(() => 0),
    prisma.commandUse.aggregate({ where: { guildId: guild.id, day: { gte: since.toISOString().slice(0, 10) } }, _sum: { count: true } }).catch(() => null),
  ]);
  const top = Object.entries(w.channels)
    .sort((a, b) => b[1] - a[1])
    .slice(0, 3)
    .map(([id, n]) => `<#${id}> (${n.toLocaleString()})`);
  const health = await healthCheck(guild);
  const growth = w.joins - w.leaves;
  return new EmbedBuilder()
    .setColor(0xf97316)
    .setTitle(`📬 Weekly report for ${guild.name}`.slice(0, 256))
    .addFields(
      { name: "👥 Members", value: `${growth >= 0 ? "+" : ""}${growth} this week (${w.joins} joined, ${w.leaves} left). Now ${guild.memberCount.toLocaleString()}.` },
      { name: "💬 Activity", value: `${w.messages.toLocaleString()} messages${top.length ? `. Most active: ${top.join(", ")}` : ""}. ${cmds?._sum.count ?? 0} commands used.` },
      { name: "🛡️ Moderation", value: cases.length ? cases.map((c) => `${c._count} ${String(c.action).toLowerCase()}`).join(", ") : "No mod actions." },
      { name: "📝 Needs attention", value: [appeals ? `${appeals} open appeal${appeals === 1 ? "" : "s"}` : null, health.issues.length ? `${health.issues.length} server health issue${health.issues.length === 1 ? "" : "s"} (run /health)` : null].filter(Boolean).join(" · ") || "Nothing. 🎉" },
    )
    .setFooter({ text: "Activity is counted from when the report was switched on." })
    .setTimestamp();
}

export async function sendOwnerReport(guild: Guild): Promise<string | null> {
  const cfg = await tool(guild.id, "ownerReport");
  const embed = await buildOwnerReport(guild);
  let sent = 0;
  for (const uid of [guild.ownerId, ...cfg.alsoUserIds]) {
    const u = await guild.client.users.fetch(uid).catch(() => null);
    if (u && (await u.send({ embeds: [embed] }).then(() => true, () => false))) sent++;
  }
  const ch = cfg.channelId ? guild.channels.cache.get(cfg.channelId) : null;
  if (ch && "send" in ch && (await ch.send({ embeds: [embed], allowedMentions: { parse: [] } }).then(() => true, () => false))) sent++;
  return sent ? null : "Couldn't send it anywhere. The owner may have DMs off: pick a channel too.";
}

// ---- Jobs ----

async function runSchedules(client: Client) {
  const now = new Date();
  for (const kind of ["nightlyCleanup", "ownerReport"] as const) {
    for (const row of await guildsWith(kind)) {
      const guild = client.guilds.cache.get(row.guildId);
      if (!guild || !row.value.enabled) continue;
      const { timeZone } = await tool(guild.id, "serverClock");
      const clock = localClock(now, timeZone);
      if (kind === "ownerReport" && clock.day !== (row.value as { day: number }).day) continue;
      const at = toMinutes(row.value.time);
      if (clock.minutes < at || clock.minutes > at + 15) continue;
      const key = `${kind}Last`;
      if ((await readState<string>(guild.id, key, "")) === clock.date) continue;
      await writeState(guild.id, key, clock.date);
      if (kind === "nightlyCleanup") await runNightly(guild).catch(() => null);
      else await sendOwnerReport(guild).catch(() => null);
    }
  }
}

export function startUpkeepJobs(client: Client) {
  cron.schedule("*/10 * * * *", () => void flushStats().catch(() => null));
  cron.schedule("*/5 * * * *", () => {
    if (isLeader()) void runSchedules(client).catch(() => null);
  });
}
