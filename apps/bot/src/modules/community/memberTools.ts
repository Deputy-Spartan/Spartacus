import {
  ActionRowBuilder,
  ButtonBuilder,
  ButtonStyle,
  EmbedBuilder,
  type ButtonInteraction,
  type Client,
  type MessageActionRowComponentBuilder,
  type MessageReaction,
  type PartialMessageReaction,
  type PartialUser,
  type User,
} from "discord.js";
import { cleanMemberTools, sameEmoji, type MemberToolsSettings } from "@spartacus/shared";
import { logError } from "@spartacus/db";
import { prisma } from "../../lib/prisma";
import { isModuleEnabled } from "../../lib/moduleGate";
import { isSendableChannel } from "../../lib/channels";

// Member Tools: /split, /find (and its 🧭 panel button, id mtool:find), and
// saving a message to your DMs by reacting with 🔖.

export async function memberTools(guildId: string): Promise<MemberToolsSettings> {
  const row = await prisma.memberToolsConfig.findUnique({ where: { guildId } });
  return cleanMemberTools((row ?? {}) as unknown as Record<string, unknown>);
}

// ---- Find a channel ----

// One link button per topic, straight to its channel.
export function findMessage(guildId: string, s: MemberToolsSettings) {
  if (!s.findTopics.length) return { content: "No topics have been added yet. Staff can add them on the dashboard under Member Tools.", components: [] };
  const rows: ActionRowBuilder<MessageActionRowComponentBuilder>[] = [];
  s.findTopics.forEach((t, n) => {
    if (n % 5 === 0) rows.push(new ActionRowBuilder<MessageActionRowComponentBuilder>());
    const b = new ButtonBuilder().setStyle(ButtonStyle.Link).setURL(`https://discord.com/channels/${guildId}/${t.channelId}`).setLabel(t.label.slice(0, 80));
    if (t.emoji) b.setEmoji(t.emoji);
    rows[rows.length - 1].addComponents(b);
  });
  const notes = s.findTopics.filter((t) => t.note).map((t) => `${t.emoji || "•"} **${t.label}** · ${t.note}`);
  const embed = new EmbedBuilder().setColor(0xf26a1b).setTitle(s.findTitle);
  embed.setDescription(notes.length ? notes.join("\n").slice(0, 4000) : "Tap a button to jump to the right channel.");
  return { embeds: [embed], components: rows.slice(0, 5) };
}

// Posts the 🧭 Find a channel button, or updates the posted one. Returns a problem, or null.
export async function syncFindPanel(client: Client, guildId: string): Promise<string | null> {
  const row = await prisma.memberToolsConfig.findUnique({ where: { guildId } });
  const s = cleanMemberTools((row ?? {}) as unknown as Record<string, unknown>);
  if (!(await isModuleEnabled(guildId, "MEMBER_TOOLS"))) return "Turn on Member Tools first.";
  if (!s.findChannelId) return "Pick the channel for the button first.";
  if (!s.findTopics.length) return "Add at least one topic first.";
  const channel = await client.channels.fetch(s.findChannelId).catch(() => null);
  if (!isSendableChannel(channel)) return "Spartacus can't post in that channel. Check it can see the channel and send messages there.";
  const body = {
    embeds: [new EmbedBuilder().setColor(0xf26a1b).setTitle("🧭 Lost?").setDescription("Tap the button to find the right channel for what you need.")],
    components: [new ActionRowBuilder<MessageActionRowComponentBuilder>().addComponents(new ButtonBuilder().setCustomId("mtool:find").setLabel("Find a channel").setEmoji("🧭").setStyle(ButtonStyle.Primary))],
  };
  const old = row?.findMessageId ? await channel.messages.fetch(row.findMessageId).catch(() => null) : null;
  if (old && (await old.edit(body).catch(() => null))) return null;
  const sent = await channel.send(body).catch((err) => {
    logError("bot", err, guildId);
    return null;
  });
  if (!sent) return "Discord refused the message. Check Spartacus can send messages and embeds there.";
  await prisma.memberToolsConfig.upsert({ where: { guildId }, create: { guildId, findMessageId: sent.id }, update: { findMessageId: sent.id } });
  return null;
}

export async function handleMemberTool(i: ButtonInteraction) {
  const s = await memberTools(i.guildId!);
  if (!s.findOn) return void (await i.reply({ content: "Find a channel is turned off.", ephemeral: true }));
  await i.reply({ ...findMessage(i.guildId!, s), ephemeral: true });
}

// ---- Save a message ----

// React with the save emoji: Spartacus DMs a copy with a link back, then takes the reaction off.
export async function onSaveReaction(reaction: MessageReaction | PartialMessageReaction, user: User | PartialUser) {
  if (user.bot) return;
  const guildId = reaction.message.guildId;
  if (!guildId) return;
  const emoji = reaction.emoji.id ? `<${reaction.emoji.animated ? "a" : ""}:${reaction.emoji.name}:${reaction.emoji.id}>` : reaction.emoji.name ?? "";
  // Cheap check first: most reactions aren't the save emoji (looked up at most once a minute).
  if (!emoji || (!sameEmoji(emoji, "🔖") && !(await customSave(guildId, emoji)))) return;
  if (!(await isModuleEnabled(guildId, "MEMBER_TOOLS"))) return;
  const s = await memberTools(guildId);
  if (!s.saveOn || !sameEmoji(emoji, s.saveEmoji)) return;
  try {
    const msg = reaction.message.partial ? await reaction.message.fetch() : reaction.message;
    const link = msg.url;
    const where = "name" in msg.channel ? `#${msg.channel.name}` : "a channel";
    const embed = new EmbedBuilder()
      .setColor(0xf26a1b)
      .setAuthor({ name: msg.member?.displayName ?? msg.author?.displayName ?? "Someone", iconURL: msg.author?.displayAvatarURL() })
      .setTitle(`🔖 Saved from ${where}`.slice(0, 256))
      .setTimestamp(msg.createdAt)
      .setFooter({ text: msg.guild?.name ?? "Saved message" });
    const text = msg.content || msg.embeds.map((e) => [e.title, e.description].filter(Boolean).join("\n")).find(Boolean) || "";
    if (text) embed.setDescription(text.slice(0, 4000));
    const image = msg.attachments.find((a) => a.contentType?.startsWith("image/"));
    if (image) embed.setImage(image.url);
    const files = msg.attachments.filter((a) => a !== image).map((a) => `[${a.name}](${a.url})`);
    if (files.length) embed.addFields({ name: "Files", value: files.join("\n").slice(0, 1024) });
    const row = new ActionRowBuilder<MessageActionRowComponentBuilder>().addComponents(new ButtonBuilder().setStyle(ButtonStyle.Link).setURL(link).setLabel("Jump to message"));
    const fullUser = user.partial ? await user.fetch() : user;
    const sent = await fullUser.send({ embeds: [embed], components: [row] }).then(() => true).catch(() => false);
    await reaction.users.remove(user.id).catch(() => null);
    if (!sent && isSendableChannel(msg.channel)) {
      const note = await msg.channel.send({ content: `<@${user.id}> I couldn't DM you the saved message. Turn on DMs from server members and try again.`, allowedMentions: { users: [user.id] } }).catch(() => null);
      if (note) setTimeout(() => void note.delete().catch(() => null), 15_000);
    }
  } catch (err) {
    logError("bot", err, guildId);
  }
}

// A server that picked another emoji: only then is the reaction worth a lookup.
const customEmojiCache = new Map<string, { emoji: string; at: number }>();
async function customSave(guildId: string, emoji: string) {
  const hit = customEmojiCache.get(guildId);
  if (hit && Date.now() - hit.at < 60_000) return sameEmoji(hit.emoji, emoji);
  const row = await prisma.memberToolsConfig.findUnique({ where: { guildId }, select: { saveEmoji: true } }).catch(() => null);
  const saved = row?.saveEmoji ?? "🔖";
  customEmojiCache.set(guildId, { emoji: saved, at: Date.now() });
  return sameEmoji(saved, emoji);
}
