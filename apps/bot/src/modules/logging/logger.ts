import {
  AttachmentBuilder,
  EmbedBuilder,
  Events,
  Message,
  PartialMessage,
  GuildMember,
  PartialGuildMember,
  VoiceState,
  User,
  Guild,
  Channel,
  Client,
  PartialUser,
  SendableChannels,
  AuditLogEvent,
  ChannelType,
  type ReadonlyCollection,
  type GuildTextBasedChannel,
} from "discord.js";
import { prisma } from "../../lib/prisma";
import { isModuleEnabled } from "../../lib/moduleGate";
import { isSendableChannel } from "../../lib/channels";
import { claimEvent, sweepEventClaims } from "../../lib/eventClaims";
import { createHash } from "node:crypto";
import type { LoggingConfig } from "@spartacus/db";

// Logs for things Discord's audit log doesn't cover: messages, joins and
// leaves, voice, profile changes and channel moves. Everything admins and
// mods change (roles, channels, bans, the server…) is in auditLogs.ts.

const LOG_COLOR = 0x00e5ff;

export async function getLogChannel(guildId: string, client: Client) {
  const enabled = await isModuleEnabled(guildId, "MODERATION");
  if (!enabled) return null;

  const config = await prisma.loggingConfig.findUnique({ where: { guildId } });
  if (!config?.logChannelId) return null;

  const ignored = Array.isArray(config.ignoredChannelIds) ? (config.ignoredChannelIds as string[]) : [];
  if (ignored.includes(config.logChannelId)) return null;

  const channel = await client.channels.fetch(config.logChannelId).catch(() => null);
  return { channel: isSendableChannel(channel) ? channel : null, config };
}

export function isIgnoredChannel(config: LoggingConfig, channelId: string | null | undefined) {
  if (!channelId) return false;
  const ignored = Array.isArray(config.ignoredChannelIds) ? (config.ignoredChannelIds as string[]) : [];
  return ignored.includes(channelId);
}

// During a deploy the old and new bot both run for a moment and both see
// every event, which posted log lines twice (like an invite logged twice).
// Whichever copy claims a line first posts it; the claim is keyed on what the
// line says, per 15 seconds, so the same event is only posted once.
async function firstToPost(channelId: string, embed: EmbedBuilder) {
  const text = embed.data.description ?? JSON.stringify(embed.data.fields ?? []);
  const hash = createHash("sha1").update(text).digest("hex").slice(0, 16);
  void sweepEventClaims();
  return claimEvent(`log:${channelId}:${hash}:${Math.floor(Date.now() / 15_000)}`).catch(() => true);
}

export async function send(channel: SendableChannels | null | undefined, embed: EmbedBuilder, files: AttachmentBuilder[] = []) {
  if (!channel) return;
  if (!(await firstToPost(channel.id, embed))) return;
  await channel.send({ embeds: [embed], files, allowedMentions: { parse: [] } }).catch(() => null);
}

function baseEmbed(_config: LoggingConfig, color = LOG_COLOR) {
  return new EmbedBuilder().setColor(color).setTimestamp();
}

const ts = (ms: number, style = "R") => `<t:${Math.floor(ms / 1000)}:${style}>`;

function sizeText(bytes: number) {
  return bytes >= 1_048_576 ? `${(bytes / 1_048_576).toFixed(1)} MB` : `${Math.max(1, Math.round(bytes / 1024))} KB`;
}

function attachmentLines(message: Message | PartialMessage) {
  return [...(message.attachments?.values() ?? [])].map((a) => `[${a.name}](${a.url}) (${sizeText(a.size)})`);
}

// Who deleted it, when Discord recorded it: only when a mod deletes someone
// else's message. With no record the author deleted it themselves.
async function deletedBy(guild: Guild, authorId: string | undefined, channelId: string) {
  if (!authorId) return null;
  const logs = await guild.fetchAuditLogs({ type: AuditLogEvent.MessageDelete, limit: 6 }).catch(() => null);
  const entry = logs?.entries.find(
    (e) => e.targetId === authorId && (e.extra as { channel?: { id: string } } | null)?.channel?.id === channelId && Date.now() - e.createdTimestamp < 10_000
  );
  return entry?.executorId ?? null;
}

// ---- Messages ----

export const name = Events.MessageDelete;

export async function onMessageDelete(message: Message | PartialMessage) {
  if (!message.guildId || !message.guild) return;
  const result = await getLogChannel(message.guildId, message.client);
  if (!result?.channel || !result.config.logDeletes) return;
  if (result.config.ignoreBots && message.author?.bot) return;
  if (isIgnoredChannel(result.config, message.channelId)) return;

  const by = await deletedBy(message.guild, message.author?.id, message.channelId);
  const lines = [
    `🗑️ **Message deleted in** <#${message.channelId}>`,
    `Sent by ${message.author ? `<@${message.author.id}>` : "someone (not saved)"} · deleted by ${by ? `<@${by}>` : message.author ? "the author" : "unknown"}`,
    "",
    `**Message:** ${message.content ? message.content.slice(0, 1500) : message.partial ? "*(sent before Spartacus last restarted, so the text wasn't saved)*" : "*(no text)*"}`,
  ];
  const files = attachmentLines(message);
  if (files.length) lines.push(`**Attachments:** ${files.join(", ")}`);
  if (message.stickers?.size) lines.push(`**Sticker:** ${[...message.stickers.values()].map((s) => s.name).join(", ")}`);
  if (message.embeds?.length) lines.push(`**Embeds:** ${message.embeds.length}${message.embeds[0]?.title ? ` (first: ${message.embeds[0].title})` : ""}`);
  if (message.reference?.messageId) lines.push(`**Was a reply to:** https://discord.com/channels/${message.guildId}/${message.reference.channelId}/${message.reference.messageId}`);
  if (message.createdTimestamp) lines.push(`**Sent:** ${ts(message.createdTimestamp, "f")}`);

  const embed = baseEmbed(result.config, 0xef4444).setDescription(lines.join("\n").slice(0, 4000));
  if (!result.config.hideThumbnails && message.author) embed.setThumbnail(message.author.displayAvatarURL());
  await send(result.channel, embed);
}

export async function onMessageUpdate(oldMessage: Message | PartialMessage, newMessage: Message | PartialMessage) {
  if (!newMessage.guildId) return;
  const oldFiles = [...(oldMessage.attachments?.keys() ?? [])];
  const newFiles = new Set(newMessage.attachments?.keys() ?? []);
  const removedFiles = oldMessage.partial ? [] : [...(oldMessage.attachments?.values() ?? [])].filter((a) => !newFiles.has(a.id));
  const textChanged = oldMessage.content !== newMessage.content;
  if (!textChanged && !removedFiles.length) return;
  if (!textChanged && oldFiles.length === 0) return;
  const result = await getLogChannel(newMessage.guildId, newMessage.client);
  if (!result?.channel || !result.config.logEdits) return;
  if (result.config.ignoreBots && newMessage.author?.bot) return;
  if (isIgnoredChannel(result.config, newMessage.channelId)) return;

  const lines = [
    `✎ **Message edited in** <#${newMessage.channelId}> · [Jump to message](${newMessage.url})`,
    `By <@${newMessage.author?.id}>`,
    "",
  ];
  if (textChanged) {
    lines.push(`**Before:** ${oldMessage.content?.slice(0, 1500) || (oldMessage.partial ? "*(sent before Spartacus last restarted, so the old text wasn't saved)*" : "*(no text)*")}`);
    lines.push(`**After:** ${newMessage.content?.slice(0, 1500) || "*(no text)*"}`);
  }
  if (removedFiles.length) lines.push(`**Removed:** ${removedFiles.map((a) => `- ${a.name}`).join(", ")}`);
  await send(result.channel, baseEmbed(result.config, 0x5865f2).setDescription(lines.join("\n").slice(0, 4000)));
}

export async function onMessageBulkDelete(messages: ReadonlyCollection<string, Message | PartialMessage>, channel: GuildTextBasedChannel) {
  const result = await getLogChannel(channel.guild.id, channel.client);
  if (!result?.channel || !result.config.logBulkDeletes) return;
  if (isIgnoredChannel(result.config, channel.id)) return;

  const logs = await channel.guild.fetchAuditLogs({ type: AuditLogEvent.MessageBulkDelete, limit: 5 }).catch(() => null);
  const by = logs?.entries.find((e) => e.targetId === channel.id && Date.now() - e.createdTimestamp < 15_000)?.executorId;

  const sorted = [...messages.values()].sort((a, b) => (a.createdTimestamp ?? 0) - (b.createdTimestamp ?? 0));
  const counts = new Map<string, number>();
  for (const m of sorted) {
    const key = m.author ? `<@${m.author.id}>` : "not saved";
    counts.set(key, (counts.get(key) ?? 0) + 1);
  }
  const text = sorted
    .map((m) => {
      const when = m.createdTimestamp ? new Date(m.createdTimestamp).toISOString().replace("T", " ").slice(0, 19) : "?";
      const files = [...(m.attachments?.values() ?? [])].map((a) => ` [file: ${a.name} ${a.url}]`).join("");
      return `[${when} UTC] ${m.author?.tag ?? "unknown"}: ${m.content ?? "(not saved)"}${files}`;
    })
    .join("\n");

  const lines = [
    `🧹 **${messages.size} messages bulk deleted in** <#${channel.id}>`,
    `By ${by ? `<@${by}>` : "a bot or someone Discord didn't name"}`,
    "",
    `**From:** ${[...counts.entries()].map(([who, n]) => `${who} (${n})`).join(", ").slice(0, 1500)}`,
    "**Copy:** the full text is attached.",
  ];
  const file = new AttachmentBuilder(Buffer.from(text, "utf8"), { name: "deleted-messages.txt" });
  await send(result.channel, baseEmbed(result.config, 0xef4444).setDescription(lines.join("\n")), [file]);
}

// ---- Members ----

export async function onMemberAdd(member: GuildMember) {
  const result = await getLogChannel(member.guild.id, member.client);
  if (!result?.channel || !result.config.logJoinsLeaves) return;

  const age = Date.now() - member.user.createdTimestamp;
  const lines = [
    `📥 <@${member.id}> (${member.user.tag}) joined the server.`,
    `**Account made:** ${ts(member.user.createdTimestamp)}${age < 7 * 86_400_000 ? " ⚠️ new account" : ""}`,
    `**Member number:** ${member.guild.memberCount}`,
  ];
  if (member.user.bot) lines.push("**This is a bot.**");
  const embed = new EmbedBuilder().setColor(0x34d399).setDescription(lines.join("\n")).setTimestamp();
  if (!result.config.hideThumbnails) embed.setThumbnail(member.user.displayAvatarURL());
  await send(result.channel, embed);
}

export async function onMemberRemove(member: GuildMember | PartialGuildMember) {
  const result = await getLogChannel(member.guild.id, member.client);
  if (!result?.channel || !result.config.logJoinsLeaves) return;

  const roles = member.roles?.cache?.filter((r) => r.id !== member.guild.id).map((r) => `<@&${r.id}>`) ?? [];
  const lines = [`📤 <@${member.id}> (${member.user.tag}) left the server.`];
  if (member.joinedTimestamp) lines.push(`**Joined:** ${ts(member.joinedTimestamp)}`);
  lines.push(`**Roles they had:** ${roles.length ? roles.join(", ").slice(0, 1500) : member.partial ? "not saved" : "none"}`);
  const embed = new EmbedBuilder().setColor(0xfb7185).setDescription(lines.join("\n")).setTimestamp();
  if (!result.config.hideThumbnails) embed.setThumbnail(member.user.displayAvatarURL());
  await send(result.channel, embed);
}

// Boosts have no audit entry, so they're caught here.
export async function onMemberUpdate(oldMember: GuildMember | PartialGuildMember, newMember: GuildMember) {
  if (oldMember.partial || !!oldMember.premiumSinceTimestamp === !!newMember.premiumSinceTimestamp) return;
  const result = await getLogChannel(newMember.guild.id, newMember.client);
  if (!result?.channel || !result.config.logJoinsLeaves) return;
  const started = !!newMember.premiumSinceTimestamp;
  await send(
    result.channel,
    baseEmbed(result.config, 0xf47fff).setDescription(
      `${started ? "💎" : "💔"} <@${newMember.id}> ${started ? "started boosting the server" : "stopped boosting the server"}.\n**Boosts now:** ${newMember.guild.premiumSubscriptionCount ?? "?"}`
    )
  );
}

export async function onUserUpdate(oldUser: User | PartialUser, newUser: User) {
  if (oldUser.partial) return;
  const lines: string[] = [];
  if (oldUser.username !== newUser.username) lines.push(`**Username:** ${oldUser.username} → ${newUser.username}`);
  if ((oldUser.globalName ?? null) !== (newUser.globalName ?? null)) lines.push(`**Display name:** ${oldUser.globalName ?? "none"} → ${newUser.globalName ?? "none"}`);
  if (oldUser.avatar !== newUser.avatar) lines.push(`**Avatar:** changed · [old picture](${oldUser.displayAvatarURL({ size: 256 })}) · new one on the right`);
  if (!lines.length) return;

  for (const guild of newUser.client.guilds.cache.values()) {
    if (!guild.members.cache.has(newUser.id)) continue;
    const result = await getLogChannel(guild.id, newUser.client);
    if (!result?.channel || !result.config.logUserUpdated) continue;
    const embed = baseEmbed(result.config)
      .setDescription([`👤 **Profile updated:** <@${newUser.id}>`, "Changed in Discord, not just in this server", "", ...lines].join("\n"))
      .setThumbnail(newUser.displayAvatarURL({ size: 256 }));
    await send(result.channel, embed);
  }
}

// ---- Voice ----

export async function onVoiceStateUpdate(oldState: VoiceState, newState: VoiceState) {
  if (oldState.channelId === newState.channelId) return;
  const result = await getLogChannel(newState.guild.id, newState.client);
  if (!result?.channel || !result.config.logVoice) return;

  let desc: string;
  if (!oldState.channelId && newState.channelId) desc = `🔊 <@${newState.id}> joined voice channel <#${newState.channelId}>`;
  else if (oldState.channelId && !newState.channelId) desc = `🔇 <@${newState.id}> left voice channel <#${oldState.channelId}>`;
  else desc = `🔀 <@${newState.id}> moved from <#${oldState.channelId}> to <#${newState.channelId}>`;

  await send(result.channel, baseEmbed(result.config).setDescription(desc));
}

// ---- Channel moves ----
// Dragging channels has no audit entry. Dragging one channel makes Discord
// renumber a whole batch of channels at once. The batch is gathered for a
// moment, then the channels that really moved are worked out: in each group
// (a category's channels, or the categories themselves), the longest run
// that kept its order just shifted, and anything outside that run was moved.
const MOVE_WAIT_MS = 2000;
const pendingMoves = new Map<string, { guild: Guild; old: Map<string, number>; timer: ReturnType<typeof setTimeout> }>();

function queueMove(guild: Guild, channelId: string, oldPosition: number) {
  let batch = pendingMoves.get(guild.id);
  if (!batch) {
    batch = { guild, old: new Map(), timer: setTimeout(() => void flushMoves(guild.id), MOVE_WAIT_MS) };
    pendingMoves.set(guild.id, batch);
  }
  // Keep the first old position seen for a channel in this batch.
  if (!batch.old.has(channelId)) batch.old.set(channelId, oldPosition);
}

// Indexes of the longest increasing run in a list.
export function longestKeptOrder(values: number[]): Set<number> {
  const tails: number[] = [];
  const prev = new Array<number>(values.length).fill(-1);
  for (let i = 0; i < values.length; i++) {
    let lo = 0;
    let hi = tails.length;
    while (lo < hi) {
      const mid = (lo + hi) >> 1;
      if (values[tails[mid]] < values[i]) lo = mid + 1;
      else hi = mid;
    }
    if (lo > 0) prev[i] = tails[lo - 1];
    tails[lo] = i;
  }
  const keep = new Set<number>();
  for (let k = tails.length ? tails[tails.length - 1] : -1; k >= 0; k = prev[k]) keep.add(k);
  return keep;
}

export interface MoveItem {
  id: string;
  oldPos: number;
  newPos: number;
}

// Which items in one group were actually moved.
export function movedInGroup(items: MoveItem[]): string[] {
  const byOld = [...items].sort((x, y) => x.oldPos - y.oldPos || x.id.localeCompare(y.id));
  const keep = longestKeptOrder(byOld.map((x) => x.newPos));
  return byOld.filter((_, i) => !keep.has(i)).map((x) => x.id);
}

type Positioned = { id: string; rawPosition: number; parentId: string | null; type: number; name: string };
const kindOf = (type: number) => (type === ChannelType.GuildCategory ? "cat" : type === ChannelType.GuildVoice || type === ChannelType.GuildStageVoice ? "voice" : "text");

async function flushMoves(guildId: string) {
  const batch = pendingMoves.get(guildId);
  pendingMoves.delete(guildId);
  if (!batch) return;
  const guild = batch.guild;
  const result = await getLogChannel(guild.id, guild.client);
  if (!result?.channel || !result.config.logChannelUpdated) return;

  // Brand-new channels are logged as created, not moved, and would only muddle the order.
  const fresh = Date.now() - 15_000;
  const all = [...guild.channels.cache.values()].filter((c) => "rawPosition" in c && !c.isThread() && c.createdTimestamp < fresh) as unknown as Positioned[];
  const groupKey = (c: Positioned) => (kindOf(c.type) === "cat" ? "cat" : `${c.parentId ?? "none"}:${kindOf(c.type)}`);
  const touched = new Set([...batch.old.keys()].map((id) => all.find((c) => c.id === id)).filter(Boolean).map((c) => groupKey(c!)));
  const mention = (c: Positioned) => (kindOf(c.type) === "cat" ? `**${c.name}**` : `<#${c.id}>`);

  const lines: string[] = [];
  for (const key of touched) {
    const group = all.filter((c) => groupKey(c) === key);
    const oldPos = (c: Positioned) => batch.old.get(c.id) ?? c.rawPosition;
    const moved = movedInGroup(group.map((c) => ({ id: c.id, oldPos: oldPos(c), newPos: c.rawPosition })));
    const order = [...group].sort((x, y) => x.rawPosition - y.rawPosition);
    const oldOrder = [...group].sort((x, y) => oldPos(x) - oldPos(y) || x.id.localeCompare(y.id));
    for (const id of moved) {
      const c = order.find((x) => x.id === id)!;
      if (isIgnoredChannel(result.config, id)) continue;
      const above = order[order.indexOf(c) - 1];
      const wasAbove = oldOrder[oldOrder.indexOf(c) - 1];
      const top = c.parentId ? `the top of <#${c.parentId}>` : "the top";
      const where = above ? `now below ${mention(above)}` : `now at ${top}`;
      const was = wasAbove ? `was below ${mention(wasAbove)}` : `was at ${top}`;
      lines.push(`↕️ ${kindOf(c.type) === "cat" ? "Category" : "Channel"} moved: ${mention(c)}, ${where} (${was})`);
    }
  }
  if (!lines.length) return;
  await send(result.channel, baseEmbed(result.config).setDescription(lines.slice(0, 20).join("\n")));
}

// Other channel changes come from the audit log, which says who made them.
export async function onChannelUpdate(oldChannel: Channel, newChannel: Channel) {
  const guild = "guild" in newChannel ? (newChannel as { guild?: Guild }).guild : undefined;
  if (!guild) return;
  const before = (oldChannel as { rawPosition?: number }).rawPosition;
  const after = (newChannel as { rawPosition?: number }).rawPosition;
  if (before !== undefined && after !== undefined && before !== after) queueMove(guild, newChannel.id, before);
}
