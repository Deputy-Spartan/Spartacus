import cron from "node-cron";
import {
  ChannelType,
  EmbedBuilder,
  OverwriteType,
  PermissionFlagsBits as F,
  type CategoryChannel,
  type Client,
  type Guild,
  type GuildBasedChannel,
  type Message,
  type NonThreadGuildBasedChannel,
  type TextChannel,
  ActionRowBuilder,
  ButtonBuilder,
  ButtonStyle,
  type ButtonInteraction,
} from "discord.js";
import { logError } from "@spartacus/db";
import { inWindow, localClock, threadNameFrom } from "@spartacus/shared";
import { guildsWith, readState, tool, writeState } from "../../lib/toolSettings";
import { isLeader } from "../../lib/leader";
import { planLock, staffRoleIds } from "../security/lockdown";
import { postLog } from "../logging/logSink";

// Text channel tools: peak-hour slow mode, rotating topics, auto-archive,
// auto-threads and the channel order lock.

const DAY = 86_400_000;
const snowflakeTime = (id: string) => Number(BigInt(id) >> 22n) + 1420070400000;

// ---- Peak-hour slow mode ----

type SlowState = Record<string, { before: number }>; // channels Spartacus slowed, and what they were before

export async function runPeakSlowmode(client: Client) {
  for (const { guildId, value } of await guildsWith("peakSlowmode")) {
    const guild = client.guilds.cache.get(guildId);
    if (!guild) continue;
    const { timeZone } = await tool(guildId, "serverClock");
    const clock = localClock(new Date(), timeZone);
    const state = await readState<SlowState>(guildId, "peakSlowmode", {});
    let changed = false;
    const wanted = new Map<string, number>();
    for (const r of value.rules) if (inWindow(clock, r.start, r.end, r.days)) wanted.set(r.channelId, Math.max(wanted.get(r.channelId) ?? 0, r.seconds));
    for (const [channelId, seconds] of wanted) {
      const ch = guild.channels.cache.get(channelId);
      if (!ch || !("setRateLimitPerUser" in ch) || !ch.manageable) continue;
      if (!state[channelId]) {
        state[channelId] = { before: ch.rateLimitPerUser ?? 0 };
        changed = true;
      }
      if (ch.rateLimitPerUser !== seconds) await ch.setRateLimitPerUser(seconds, "Peak-hour slow mode").catch(() => null);
    }
    for (const [channelId, s] of Object.entries(state)) {
      if (wanted.has(channelId)) continue;
      const ch = guild.channels.cache.get(channelId);
      if (ch && "setRateLimitPerUser" in ch && ch.manageable) await ch.setRateLimitPerUser(s.before, "Peak-hour slow mode ended").catch(() => null);
      delete state[channelId];
      changed = true;
    }
    if (changed) await writeState(guildId, "peakSlowmode", state);
  }
}

// ---- Rotating topics ----

type TopicState = Record<string, { at: number; next: number }>;

export async function runRotatingTopics(client: Client) {
  for (const { guildId, value } of await guildsWith("rotatingTopics")) {
    const guild = client.guilds.cache.get(guildId);
    if (!guild) continue;
    const state = await readState<TopicState>(guildId, "rotatingTopics", {});
    let changed = false;
    for (const r of value.rules) {
      const s = state[r.channelId] ?? { at: 0, next: 0 };
      if (Date.now() - s.at < r.hours * 3600_000 - 60_000) continue;
      const ch = guild.channels.cache.get(r.channelId);
      if (!ch || !("setTopic" in ch) || !ch.manageable) continue;
      const topic = r.topics[s.next % r.topics.length];
      await (ch as TextChannel).setTopic(topic, "Rotating topic").catch(() => null);
      state[r.channelId] = { at: Date.now(), next: (s.next + 1) % r.topics.length };
      changed = true;
    }
    if (changed) await writeState(guildId, "rotatingTopics", state);
  }
}

// ---- Auto-archive ----

interface ArchivedChannel {
  channelId: string;
  name: string;
  parentId: string | null;
  position: number;
  rules: { id: string; type: number; allow: string; deny: string }[];
  at: number;
  lastMessageAt: number;
}
type ArchiveState = Record<string, ArchivedChannel>;

export const archivedChannels = (guildId: string) => readState<ArchiveState>(guildId, "autoArchive", {});

async function archiveCategory(guild: Guild, categoryId: string | null): Promise<CategoryChannel | null> {
  if (categoryId) {
    const c = guild.channels.cache.get(categoryId);
    if (c?.type === ChannelType.GuildCategory) return c;
  }
  const found = guild.channels.cache.find((c): c is CategoryChannel => c.type === ChannelType.GuildCategory && /archive/i.test(c.name));
  if (found) return found;
  return guild.channels
    .create({
      name: "📦 Archive",
      type: ChannelType.GuildCategory,
      position: 999,
      reason: "Auto-archive: a place for quiet channels",
      permissionOverwrites: [{ id: guild.id, type: OverwriteType.Role, deny: F.SendMessages | F.SendMessagesInThreads | F.CreatePublicThreads | F.CreatePrivateThreads }],
    })
    .catch(() => null);
}

const lastActivity = (ch: TextChannel) => (ch.lastMessageId ? snowflakeTime(ch.lastMessageId) : ch.createdTimestamp);

export function quietChannels(guild: Guild, days: number, skipIds: string[], archiveId: string | null) {
  const cutoff = Date.now() - days * DAY;
  const skip = new Set(skipIds);
  return [...guild.channels.cache.values()].filter(
    (c): c is TextChannel =>
      c.type === ChannelType.GuildText &&
      c.manageable &&
      !skip.has(c.id) &&
      !(c.parentId && (skip.has(c.parentId) || c.parentId === archiveId)) &&
      c.id !== guild.systemChannelId &&
      c.id !== guild.rulesChannelId &&
      c.id !== guild.publicUpdatesChannelId &&
      lastActivity(c) < cutoff,
  );
}

export async function archiveChannel(guild: Guild, ch: TextChannel, categoryId: string | null, why: string) {
  const cat = await archiveCategory(guild, categoryId);
  if (!cat) return false;
  const state = await archivedChannels(guild.id);
  const rules = [...ch.permissionOverwrites.cache.values()].map((o) => ({ id: o.id, type: o.type, allow: o.allow.bitfield, deny: o.deny.bitfield }));
  state[ch.id] = {
    channelId: ch.id,
    name: ch.name,
    parentId: ch.parentId,
    position: ch.position,
    rules: rules.map((r) => ({ id: r.id, type: r.type, allow: String(r.allow), deny: String(r.deny) })),
    at: Date.now(),
    lastMessageAt: lastActivity(ch),
  };
  await writeState(guild.id, "autoArchive", state);
  const locked = planLock(rules, guild.id, staffRoleIds(guild)).next;
  const ok = await ch
    .edit({ parent: cat.id, lockPermissions: false, permissionOverwrites: locked.map((r) => ({ id: r.id, type: r.type, allow: r.allow, deny: r.deny })), reason: why })
    .then(() => true)
    .catch(() => false);
  if (!ok) {
    delete state[ch.id];
    await writeState(guild.id, "autoArchive", state);
    return false;
  }
  await postLog(
    guild.client,
    guild.id,
    "logChannelUpdated",
    new EmbedBuilder().setColor(0x95a5a6).setTitle("📦 Channel archived").setDescription(`${ch} moved to **${cat.name}** and made read-only. ${why}`),
    { components: [new ActionRowBuilder<ButtonBuilder>().addComponents(new ButtonBuilder().setCustomId(`carch:undo:${ch.id}`).setLabel("Bring it back").setStyle(ButtonStyle.Secondary))] },
  ).catch(() => null);
  return true;
}

export async function unarchiveChannel(guild: Guild, channelId: string): Promise<{ ok: boolean; message: string }> {
  const state = await archivedChannels(guild.id);
  const saved = state[channelId];
  const ch = guild.channels.cache.get(channelId) as TextChannel | undefined;
  if (!saved || !ch) {
    if (saved) {
      delete state[channelId];
      await writeState(guild.id, "autoArchive", state);
    }
    return { ok: false, message: "That channel isn't archived any more (or was deleted)." };
  }
  const parent = saved.parentId && guild.channels.cache.has(saved.parentId) ? saved.parentId : null;
  const ok = await ch
    .edit({
      parent,
      lockPermissions: false,
      permissionOverwrites: saved.rules.map((r) => ({ id: r.id, type: r.type as OverwriteType, allow: BigInt(r.allow), deny: BigInt(r.deny) })),
      reason: "Brought back from the archive",
    })
    .then(() => true)
    .catch(() => false);
  if (!ok) return { ok: false, message: "Spartacus couldn't move it back. It needs Manage Channels and Manage Roles." };
  await ch.setPosition(saved.position).catch(() => null);
  delete state[channelId];
  await writeState(guild.id, "autoArchive", state);
  return { ok: true, message: `Brought back ${ch} with its old place and permissions.` };
}

export async function runAutoArchive(client: Client) {
  for (const { guildId, value } of await guildsWith("autoArchive")) {
    const guild = client.guilds.cache.get(guildId);
    if (!guild) continue;
    const state = await archivedChannels(guildId);
    const archiveId = value.categoryId ?? guild.channels.cache.find((c) => c.type === ChannelType.GuildCategory && /archive/i.test(c.name))?.id ?? null;
    const quiet = quietChannels(guild, value.days, value.skipIds, archiveId).filter((c) => !state[c.id]);
    for (const ch of quiet.slice(0, 10)) {
      await archiveChannel(guild, ch, value.categoryId, `No messages in ${value.days}+ days.`).catch((e) => logError("bot", e, guildId));
    }
  }
}

export async function handleArchiveButton(i: ButtonInteraction) {
  if (!i.inCachedGuild()) return;
  if (!i.memberPermissions.has(F.ManageChannels)) {
    await i.reply({ content: "You need Manage Channels to do that.", ephemeral: true });
    return;
  }
  const r = await unarchiveChannel(i.guild, i.customId.split(":")[2]);
  await i.reply({ content: r.message, ephemeral: true });
}

// ---- Auto-threads ----

export async function onMessageAutoThread(message: Message) {
  if (!message.inGuild() || message.author.bot || message.system || message.hasThread) return;
  if (message.channel.type !== ChannelType.GuildText && message.channel.type !== ChannelType.GuildAnnouncement) return;
  const cfg = await tool(message.guildId, "autoThreads");
  if (!cfg.enabled) return;
  const rule = cfg.rules.find((r) => r.channelId === message.channelId);
  if (!rule) return;
  if (rule.onlyWithMedia && !message.attachments.size && !/https?:\/\//.test(message.content)) return;
  const who = message.member?.displayName ?? message.author.username;
  const name = rule.naming === "fixed" ? rule.fixedName : threadNameFrom(message.content, `${who}'s post`);
  await message.startThread({ name, autoArchiveDuration: rule.archiveMinutes, reason: "Auto-thread" }).catch(() => null);
}

// ---- Channel order lock ----

type Layout = Record<string, { parentId: string | null; position: number }>;

const sortable = (c: GuildBasedChannel): c is NonThreadGuildBasedChannel => !c.isThread();
const lane = (c: NonThreadGuildBasedChannel) =>
  c.type === ChannelType.GuildCategory ? "cat" : c.type === ChannelType.GuildVoice || c.type === ChannelType.GuildStageVoice ? "voice" : "text";

export async function saveLayout(guild: Guild) {
  const layout: Layout = {};
  for (const c of guild.channels.cache.values()) if (sortable(c)) layout[c.id] = { parentId: c.parentId, position: c.rawPosition };
  await writeState(guild.id, "orderLock", { layout, at: Date.now() });
  return Object.keys(layout).length;
}

export const savedLayout = (guildId: string) => readState<{ layout: Layout; at: number } | null>(guildId, "orderLock", null);

// Which saved channels are out of place, and where each should go. Channels
// made after the save keep wherever they are.
export function planLayout(current: { id: string; parentId: string | null; position: number; lane: string }[], saved: Layout) {
  const moves: { id: string; parentId: string | null; position: number }[] = [];
  const groups = new Map<string, typeof current>();
  for (const c of current) {
    const s = saved[c.id];
    if (!s) continue;
    const key = `${s.parentId ?? "top"}:${c.lane}`;
    groups.set(key, [...(groups.get(key) ?? []), c]);
  }
  for (const members of groups.values()) {
    const want = [...members].sort((a, b) => saved[a.id].position - saved[b.id].position);
    const wrongParent = members.some((c) => c.parentId !== saved[c.id].parentId);
    const now = [...members].sort((a, b) => a.position - b.position);
    const outOfOrder = now.some((c, i) => c.id !== want[i].id);
    if (!wrongParent && !outOfOrder) continue;
    // The saved channels go back into the slots they hold now, in the saved order.
    const slots = now.map((c) => c.position);
    want.forEach((c, i) => {
      if (c.position !== slots[i] || c.parentId !== saved[c.id].parentId) moves.push({ id: c.id, parentId: saved[c.id].parentId, position: slots[i] });
    });
  }
  return moves;
}

const pending = new Map<string, NodeJS.Timeout>();
const fixingUntil = new Map<string, number>();

export function onChannelMoved(oldCh: GuildBasedChannel, ch: GuildBasedChannel) {
  if (!sortable(ch) || !sortable(oldCh)) return;
  if (oldCh.rawPosition === ch.rawPosition && oldCh.parentId === ch.parentId) return;
  const guild = ch.guild;
  if ((fixingUntil.get(guild.id) ?? 0) > Date.now()) return;
  clearTimeout(pending.get(guild.id));
  pending.set(
    guild.id,
    setTimeout(() => {
      pending.delete(guild.id);
      void fixLayout(guild).catch((e) => logError("bot", e, guild.id));
    }, 8_000),
  );
}

export async function fixLayout(guild: Guild) {
  if (!isLeader()) return 0;
  const cfg = await tool(guild.id, "orderLock");
  if (!cfg.enabled) return 0;
  const saved = await savedLayout(guild.id);
  if (!saved) return 0;
  const current = [...guild.channels.cache.values()].filter(sortable).map((c) => ({ id: c.id, parentId: c.parentId, position: c.rawPosition, lane: lane(c) }));
  const archived = await archivedChannels(guild.id); // archived on purpose: stays in the Archive
  const moves = planLayout(current.filter((c) => !archived[c.id]), saved.layout).filter((m) => !m.parentId || guild.channels.cache.has(m.parentId));
  if (!moves.length) return 0;
  fixingUntil.set(guild.id, Date.now() + 15_000);
  const ok = await guild.channels
    .setPositions(moves.map((m) => ({ channel: m.id, position: m.position, parent: m.parentId, lockPermissions: false })))
    .then(() => true)
    .catch(() => false);
  if (ok) {
    await postLog(
      guild.client,
      guild.id,
      "logChannelUpdated",
      new EmbedBuilder()
        .setColor(0xf97316)
        .setTitle("📌 Channel order put back")
        .setDescription(`${moves.slice(0, 15).map((m) => `<#${m.id}>`).join(", ")}${moves.length > 15 ? ` and ${moves.length - 15} more` : ""} went back to their saved spot. Change the saved layout on the Channel Tools page.`),
    ).catch(() => null);
  }
  return ok ? moves.length : 0;
}

// ---- Timed jobs ----

let started = false;
export function startChannelToolJobs(client: Client) {
  if (started) return;
  started = true;
  cron.schedule("* * * * *", () => {
    if (!isLeader()) return;
    void runPeakSlowmode(client).catch((e) => logError("bot", e));
  });
  cron.schedule("*/10 * * * *", () => {
    if (!isLeader()) return;
    void runRotatingTopics(client).catch((e) => logError("bot", e));
  });
  cron.schedule("23 * * * *", () => {
    if (!isLeader()) return;
    void runAutoArchive(client).catch((e) => logError("bot", e));
  });
}
