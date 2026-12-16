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
  AuditLogEvent,
  ChannelType,
  ApplicationCommandOptionType,
  type Interaction,
  type CommandInteractionOption,
  type MessageReaction,
  type PartialMessageReaction,
  type ReadonlyCollection,
  type GuildTextBasedChannel,
  type AnyThreadChannel,
} from "discord.js";
import { postLog, wantsLog, loggingConfig, isIgnoredChannel } from "./logSink";
import { rememberDeleted, repostRow } from "../tools/msgTools";

// Logs for things Discord's audit log doesn't cover: messages, reactions,
// polls, forum posts, joins and leaves, voice, profiles, commands and
// channel moves. Everything admins and mods change (roles, channels, bans,
// the server…) is in auditLogs.ts.

const LOG_COLOR = 0x00e5ff;
const RED = 0xef4444;
const BLUE = 0x5865f2;

const embed = (color = LOG_COLOR) => new EmbedBuilder().setColor(color).setTimestamp();
const ts = (ms: number, style = "R") => `<t:${Math.floor(ms / 1000)}:${style}>`;

function sizeText(bytes: number) {
  return bytes >= 1_048_576 ? `${(bytes / 1_048_576).toFixed(1)} MB` : `${Math.max(1, Math.round(bytes / 1024))} KB`;
}

function attachmentLines(message: Message | PartialMessage) {
  return [...(message.attachments?.values() ?? [])].map((a) => `${a.name} (${sizeText(a.size)})`);
}

// A deleted message's files only stay on Discord's servers for a short
// while, so they're downloaded straight away and posted with the log.
const MAX_RESCUE_BYTES = 24 * 1_048_576;
async function rescueFiles(list: { name: string; url: string; size: number }[]) {
  const files: AttachmentBuilder[] = [];
  const missed: string[] = [];
  let total = 0;
  for (const a of list) {
    if (total + a.size > MAX_RESCUE_BYTES) {
      missed.push(`${a.name} (too big to keep)`);
      continue;
    }
    const res = await fetch(a.url, { signal: AbortSignal.timeout(8000) }).catch(() => null);
    const buf = res?.ok ? Buffer.from(await res.arrayBuffer()) : null;
    if (!buf) {
      missed.push(`${a.name} (Discord already removed it)`);
      continue;
    }
    total += buf.length;
    files.push(new AttachmentBuilder(buf, { name: a.name }));
  }
  return { files, missed };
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

function pollLines(message: Message | PartialMessage, withVotes: boolean) {
  const poll = message.poll;
  if (!poll) return [];
  const answers = [...poll.answers.values()].map((a) => `• ${a.emoji ? `${a.emoji} ` : ""}${a.text ?? ""}${withVotes ? `: ${a.voteCount} vote${a.voteCount === 1 ? "" : "s"}` : ""}`);
  return [`**Question:** ${poll.question.text ?? ""}`, `**Answers:**`, ...answers];
}

// ---- Messages ----

export const name = Events.MessageDelete;

export async function onMessageDelete(message: Message | PartialMessage) {
  if (!message.guildId || !message.guild) return;
  if (!(await wantsLog(message.guildId, "logDeletes", message.channelId))) return;
  const config = await loggingConfig(message.guildId);
  if (config?.ignoreBots && message.author?.bot) return;

  const attachments = [...(message.attachments?.values() ?? [])].map((a) => ({ name: a.name, url: a.url, size: a.size }));
  // Start downloading before the slower audit log lookup.
  const rescue = config?.saveDeletedFiles && attachments.length ? rescueFiles(attachments) : null;
  const by = await deletedBy(message.guild, message.author?.id, message.channelId);

  const lines = [
    `🗑️ **Message deleted in** <#${message.channelId}>`,
    `Sent by ${message.author ? `<@${message.author.id}>` : "someone (not saved)"} · deleted by ${by ? `<@${by}>` : message.author ? "the author" : "unknown"}`,
    "",
  ];
  if (message.poll) lines.push("**This was a poll.**", ...pollLines(message, true));
  else lines.push(`**Message:** ${message.content ? message.content.slice(0, 1500) : message.partial ? "*(sent before Spartacus last restarted, so the text wasn't saved)*" : "*(no text)*"}`);
  const files = attachmentLines(message);
  if (files.length) lines.push(`**Attachments:** ${files.join(", ")}`);
  if (message.stickers?.size) lines.push(`**Sticker:** ${[...message.stickers.values()].map((s) => s.name).join(", ")}`);
  if (message.embeds?.length) lines.push(`**Embeds:** ${message.embeds.length}${message.embeds[0]?.title ? ` (first: ${message.embeds[0].title})` : ""}`);
  if (message.reference?.messageId) lines.push(`**Was a reply to:** https://discord.com/channels/${message.guildId}/${message.reference.channelId}/${message.reference.messageId}`);
  if (message.createdTimestamp) lines.push(`**Sent:** ${ts(message.createdTimestamp, "f")}`);

  const saved = rescue ? await rescue : null;
  if (saved?.files.length) lines.push(`**Saved copies:** attached below (${saved.files.length})`);
  if (saved?.missed.length) lines.push(`**Couldn't save:** ${saved.missed.join(", ")}`);

  const e = embed(RED).setDescription(lines.join("\n").slice(0, 4000));
  if (!config?.hideThumbnails && message.author) e.setThumbnail(message.author.displayAvatarURL());
  const canRepost = rememberDeleted(message);
  await postLog(message.client, message.guildId, "logDeletes", e, { files: saved?.files, components: canRepost ? repostRow(message.id) : undefined });
}

export async function onMessageUpdate(oldMessage: Message | PartialMessage, newMessage: Message | PartialMessage) {
  if (!newMessage.guildId) return;

  // A poll closing shows up as an edit.
  if (newMessage.poll?.resultsFinalized && !oldMessage.poll?.resultsFinalized) {
    const lines = [`📊 **Poll ended in** <#${newMessage.channelId}> · [Jump to poll](${newMessage.url})`, `Made by <@${newMessage.author?.id}>`, "", ...pollLines(newMessage, true)];
    await postLog(newMessage.client, newMessage.guildId, "logPolls", embed(BLUE).setDescription(lines.join("\n").slice(0, 4000)), { aboutChannelId: newMessage.channelId });
    return;
  }

  const newFiles = new Set(newMessage.attachments?.keys() ?? []);
  const removedFiles = oldMessage.partial ? [] : [...(oldMessage.attachments?.values() ?? [])].filter((a) => !newFiles.has(a.id));
  const textChanged = oldMessage.content !== newMessage.content && newMessage.content !== null;
  if (!textChanged && !removedFiles.length) return;
  if (!(await wantsLog(newMessage.guildId, "logEdits", newMessage.channelId))) return;
  const config = await loggingConfig(newMessage.guildId);

  const lines = [`✎ **Message edited in** <#${newMessage.channelId}> · [Jump to message](${newMessage.url})`, `By <@${newMessage.author?.id}>`, ""];
  if (textChanged) {
    lines.push(`**Before:** ${oldMessage.content?.slice(0, 1500) || (oldMessage.partial ? "*(sent before Spartacus last restarted, so the old text wasn't saved)*" : "*(no text)*")}`);
    lines.push(`**After:** ${newMessage.content?.slice(0, 1500) || "*(no text)*"}`);
  }
  let files: AttachmentBuilder[] = [];
  if (removedFiles.length) {
    lines.push(`**Removed:** ${removedFiles.map((a) => `- ${a.name}`).join(", ")}`);
    if (config?.saveDeletedFiles) {
      const saved = await rescueFiles(removedFiles.map((a) => ({ name: a.name, url: a.url, size: a.size })));
      files = saved.files;
      if (files.length) lines.push("**Saved copies:** attached below");
    }
  }
  await postLog(newMessage.client, newMessage.guildId, "logEdits", embed(BLUE).setDescription(lines.join("\n").slice(0, 4000)), {
    authorIsBot: !!newMessage.author?.bot,
    files,
  });
}

export async function onMessageCreate(message: Message) {
  if (!message.guildId || !message.poll) return;
  const poll = message.poll;
  const lines = [
    `📊 **Poll created in** <#${message.channelId}> · [Jump to poll](${message.url})`,
    `By <@${message.author.id}>`,
    "",
    ...pollLines(message, false),
    `**Ends:** ${poll.expiresTimestamp ? ts(poll.expiresTimestamp, "f") : "when closed"} · ${poll.allowMultiselect ? "people can pick more than one" : "one pick each"}`,
  ];
  await postLog(message.client, message.guildId, "logPolls", embed(BLUE).setDescription(lines.join("\n").slice(0, 4000)), { aboutChannelId: message.channelId });
}

export async function onMessageBulkDelete(messages: ReadonlyCollection<string, Message | PartialMessage>, channel: GuildTextBasedChannel) {
  if (!(await wantsLog(channel.guild.id, "logBulkDeletes", channel.id))) return;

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
  await postLog(channel.client, channel.guild.id, "logBulkDeletes", embed(RED).setDescription(lines.join("\n")), { files: [file] });
}

// ---- Reactions ----

function messageLink(r: MessageReaction | PartialMessageReaction) {
  const m = r.message;
  return `[this message](https://discord.com/channels/${m.guildId}/${m.channelId}/${m.id}) in <#${m.channelId}>`;
}

export async function onReactionRemove(reaction: MessageReaction | PartialMessageReaction, user: User | PartialUser) {
  const guildId = reaction.message.guildId;
  if (!guildId) return;
  await postLog(
    reaction.client,
    guildId,
    "logReactions",
    embed(BLUE).setDescription(`➖ <@${user.id}> removed their ${reaction.emoji.toString()} reaction from ${messageLink(reaction)}`),
    { aboutChannelId: reaction.message.channelId, authorIsBot: !!user.bot }
  );
}

export async function onReactionRemoveAll(message: Message | PartialMessage, reactions: ReadonlyCollection<string, MessageReaction>) {
  if (!message.guildId) return;
  const list = [...reactions.values()].map((r) => `${r.emoji.toString()} ×${r.count ?? "?"}`).join("  ");
  const link = `[this message](https://discord.com/channels/${message.guildId}/${message.channelId}/${message.id}) in <#${message.channelId}>`;
  await postLog(message.client, message.guildId, "logReactions", embed(RED).setDescription(`🧽 **All reactions cleared** from ${link}\n**They were:** ${list || "not saved"}`), {
    aboutChannelId: message.channelId,
  });
}

export async function onReactionRemoveEmoji(reaction: MessageReaction | PartialMessageReaction) {
  const guildId = reaction.message.guildId;
  if (!guildId) return;
  await postLog(reaction.client, guildId, "logReactions", embed(RED).setDescription(`🧽 **Every ${reaction.emoji.toString()} reaction removed** from ${messageLink(reaction)} (${reaction.count ?? "?"} of them)`), {
    aboutChannelId: reaction.message.channelId,
  });
}

// ---- Forum posts ----

export async function onThreadCreate(thread: AnyThreadChannel, newlyCreated: boolean) {
  if (!newlyCreated || !thread.parent) return;
  if (thread.parent.type !== ChannelType.GuildForum && thread.parent.type !== ChannelType.GuildMedia) return;
  if (!(await wantsLog(thread.guildId, "logThreads", thread.parentId))) return;
  const starter = await thread.fetchStarterMessage().catch(() => null);
  const tags = thread.appliedTags.map((id) => thread.parent && "availableTags" in thread.parent ? thread.parent.availableTags.find((t) => t.id === id)?.name : null).filter(Boolean);
  const lines = [
    `🗂️ **Forum post created in** <#${thread.parentId}>: <#${thread.id}>`,
    `By <@${thread.ownerId}>`,
    "",
    `**Title:** ${thread.name}`,
    tags.length ? `**Tags:** ${tags.join(", ")}` : null,
    starter?.content ? `**Post:** ${starter.content.slice(0, 1500)}` : null,
    starter?.attachments.size ? `**Attachments:** ${attachmentLines(starter).join(", ")}` : null,
  ].filter((l) => l !== null);
  await postLog(thread.client, thread.guildId, "logThreads", embed(0x22c55e).setDescription(lines.join("\n").slice(0, 4000)), { aboutChannelId: thread.parentId });
}

// ---- Commands ----

function optionText(o: CommandInteractionOption): string {
  if (o.type === ApplicationCommandOptionType.Subcommand || o.type === ApplicationCommandOptionType.SubcommandGroup) {
    return [o.name, ...(o.options ?? []).map(optionText)].join(" ");
  }
  let v: string;
  if (o.type === ApplicationCommandOptionType.User) v = `<@${o.value}>`;
  else if (o.type === ApplicationCommandOptionType.Channel) v = `<#${o.value}>`;
  else if (o.type === ApplicationCommandOptionType.Role) v = `<@&${o.value}>`;
  else if (o.type === ApplicationCommandOptionType.Mentionable) v = o.role ? `<@&${o.value}>` : `<@${o.value}>`;
  else if (o.type === ApplicationCommandOptionType.Attachment) v = o.attachment?.name ?? "a file";
  else v = String(o.value).slice(0, 300);
  return `${o.name}: ${v}`;
}

export async function onInteraction(interaction: Interaction) {
  if (!interaction.guildId) return;
  let text: string | null = null;
  if (interaction.isChatInputCommand()) {
    text = `⌨️ <@${interaction.user.id}> used **/${[interaction.commandName, ...interaction.options.data.map(optionText)].join(" ")}** in <#${interaction.channelId}>`;
  } else if (interaction.isUserContextMenuCommand()) {
    text = `⌨️ <@${interaction.user.id}> used **${interaction.commandName}** on <@${interaction.targetId}> in <#${interaction.channelId}>`;
  } else if (interaction.isMessageContextMenuCommand()) {
    const m = interaction.targetMessage;
    text = `⌨️ <@${interaction.user.id}> used **${interaction.commandName}** on [a message](${m.url}) by <@${m.author.id}>`;
  }
  if (!text) return;
  await postLog(interaction.client, interaction.guildId, "logCommands", embed(0x8b5cf6).setDescription(text.slice(0, 4000)), { aboutChannelId: interaction.channelId });
}

// ---- Members ----

export async function onMemberAdd(member: GuildMember) {
  const config = await loggingConfig(member.guild.id);
  const age = Date.now() - member.user.createdTimestamp;
  const lines = [
    `📥 <@${member.id}> (${member.user.tag}) joined the server.`,
    `**Account made:** ${ts(member.user.createdTimestamp)}${age < 7 * 86_400_000 ? " ⚠️ new account" : ""}`,
    `**Member number:** ${member.guild.memberCount}`,
  ];
  if (member.user.bot) lines.push("**This is a bot.**");
  const e = embed(0x34d399).setDescription(lines.join("\n"));
  if (!config?.hideThumbnails) e.setThumbnail(member.user.displayAvatarURL());
  await postLog(member.client, member.guild.id, "logJoinsLeaves", e);
}

export async function onMemberRemove(member: GuildMember | PartialGuildMember) {
  const config = await loggingConfig(member.guild.id);
  const roles = member.roles?.cache?.filter((r) => r.id !== member.guild.id).map((r) => `<@&${r.id}>`) ?? [];
  const lines = [`📤 <@${member.id}> (${member.user.tag}) left the server.`];
  if (member.joinedTimestamp) lines.push(`**Joined:** ${ts(member.joinedTimestamp)}`);
  lines.push(`**Roles they had:** ${roles.length ? roles.join(", ").slice(0, 1500) : member.partial ? "not saved" : "none"}`);
  const e = embed(0xfb7185).setDescription(lines.join("\n"));
  if (!config?.hideThumbnails) e.setThumbnail(member.user.displayAvatarURL());
  await postLog(member.client, member.guild.id, "logJoinsLeaves", e);
}

// Boosts have no audit entry, so they're caught here.
export async function onMemberUpdate(oldMember: GuildMember | PartialGuildMember, newMember: GuildMember) {
  if (oldMember.partial || !!oldMember.premiumSinceTimestamp === !!newMember.premiumSinceTimestamp) return;
  const started = !!newMember.premiumSinceTimestamp;
  await postLog(
    newMember.client,
    newMember.guild.id,
    "logJoinsLeaves",
    embed(0xf47fff).setDescription(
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
    const e = embed()
      .setDescription([`👤 **Profile updated:** <@${newUser.id}>`, "Changed in Discord, not just in this server", "", ...lines].join("\n"))
      .setThumbnail(newUser.displayAvatarURL({ size: 256 }));
    await postLog(newUser.client, guild.id, "logUserUpdated", e);
  }
}

// ---- Voice ----

export async function onVoiceStateUpdate(oldState: VoiceState, newState: VoiceState) {
  const guildId = newState.guild.id;
  if (oldState.channelId === newState.channelId) {
    if (!newState.channelId) return;
    // Same channel: what they switched on or off themselves. Server mutes
    // and deafens come from the audit log with who did it.
    const changes: string[] = [];
    if (oldState.selfMute !== newState.selfMute && oldState.selfDeaf === newState.selfDeaf) changes.push(newState.selfMute ? "🔇 muted themselves" : "🎙️ unmuted themselves");
    if (oldState.selfDeaf !== newState.selfDeaf) changes.push(newState.selfDeaf ? "🙉 deafened themselves" : "👂 undeafened themselves");
    if (oldState.streaming !== newState.streaming) changes.push(newState.streaming ? "📺 started streaming" : "📺 stopped streaming");
    if (oldState.selfVideo !== newState.selfVideo) changes.push(newState.selfVideo ? "📷 turned their camera on" : "📷 turned their camera off");
    if (!changes.length) return;
    await postLog(newState.client, guildId, "logVoiceDetails", embed().setDescription(`<@${newState.id}> ${changes.join(", ")} in <#${newState.channelId}>`), {
      aboutChannelId: newState.channelId,
      authorIsBot: !!newState.member?.user.bot,
    });
    return;
  }

  let desc: string;
  if (!oldState.channelId && newState.channelId) desc = `🔊 <@${newState.id}> joined voice channel <#${newState.channelId}>`;
  else if (oldState.channelId && !newState.channelId) desc = `🔇 <@${newState.id}> left voice channel <#${oldState.channelId}>`;
  else desc = `🔀 <@${newState.id}> moved from <#${oldState.channelId}> to <#${newState.channelId}>`;
  await postLog(newState.client, guildId, "logVoice", embed().setDescription(desc), { authorIsBot: !!newState.member?.user.bot });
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
  const config = await loggingConfig(guild.id);
  if (!config?.logChannelUpdated) return;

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
      if (isIgnoredChannel(config, id)) continue;
      const above = order[order.indexOf(c) - 1];
      const wasAbove = oldOrder[oldOrder.indexOf(c) - 1];
      const top = c.parentId ? `the top of <#${c.parentId}>` : "the top";
      const where = above ? `now below ${mention(above)}` : `now at ${top}`;
      const was = wasAbove ? `was below ${mention(wasAbove)}` : `was at ${top}`;
      lines.push(`↕️ ${kindOf(c.type) === "cat" ? "Category" : "Channel"} moved: ${mention(c)}, ${where} (${was})`);
    }
  }
  if (!lines.length) return;
  await postLog(guild.client, guild.id, "logChannelUpdated", embed().setDescription(lines.slice(0, 20).join("\n")));
}

// Other channel changes come from the audit log, which says who made them.
export async function onChannelUpdate(oldChannel: Channel, newChannel: Channel) {
  const guild = "guild" in newChannel ? (newChannel as { guild?: Guild }).guild : undefined;
  if (!guild) return;
  const before = (oldChannel as { rawPosition?: number }).rawPosition;
  const after = (newChannel as { rawPosition?: number }).rawPosition;
  if (before !== undefined && after !== undefined && before !== after) queueMove(guild, newChannel.id, before);
}

// ---- Dashboard ----

export async function logDashboardChange(client: Client, guildId: string, text: string) {
  if (!client.guilds.cache.has(guildId)) return;
  await postLog(client, guildId, "logDashboardChanges", embed(0xf97316).setDescription(text.slice(0, 4000)));
}
