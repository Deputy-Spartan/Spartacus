import {
  ActionRowBuilder,
  ButtonBuilder,
  ButtonStyle,
  ChannelType,
  EmbedBuilder,
  PermissionFlagsBits as F,
  type ButtonInteraction,
  type Guild,
  type Message,
  type PartialMessage,
  type TextBasedChannel,
} from "discord.js";
import { tool } from "../../lib/toolSettings";
import { isLeader } from "../../lib/leader";
import { moverHook } from "../../lib/webhooks";
import { getSaved } from "../logging/messageStore";

// Message tools: pin archive, repost a deleted message, quotes, find and
// replace across Spartacus's posts.

// ---- Pin archive ----

const PIN_LIMIT = 50;

export async function onPinsUpdate(channel: TextBasedChannel) {
  if (channel.isDMBased() || !("guild" in channel) || !isLeader()) return;
  const cfg = await tool(channel.guild.id, "pinArchive");
  if (!cfg.enabled || !cfg.archiveChannelId || channel.id === cfg.archiveChannelId) return;
  const archive = channel.guild.channels.cache.get(cfg.archiveChannelId);
  if (!archive || !("send" in archive)) return;
  const pins = await channel.messages.fetchPins({ limit: 50 }).catch(() => null);
  if (!pins) return;
  const list = pins.items.map((p) => p.message);
  if (cfg.copyEveryPin) {
    // The newest pin is copied straight away.
    const newest = list[0];
    if (newest && Date.now() - pins.items[0].pinnedTimestamp < 60_000) await archive.send(quoteEmbed(newest, "📌 Pinned")).catch(() => null);
  }
  // Discord stops at 50 pins: the oldest is copied and unpinned to make room.
  if (list.length >= PIN_LIMIT - 1) {
    const oldest = list[list.length - 1];
    if (!cfg.copyEveryPin) await archive.send(quoteEmbed(oldest, "📌 Pin archive")).catch(() => null);
    await oldest.unpin("Pin archive: making room").catch(() => null);
  }
}

// ---- Quotes ----

export function quoteEmbed(m: Message, label = "💬 Quote") {
  const embed = new EmbedBuilder()
    .setColor(0xf97316)
    .setAuthor({ name: m.member?.displayName ?? m.author.username, iconURL: m.author.displayAvatarURL() })
    .setDescription(`${m.content.slice(0, 3800) || "*(no text)*"}\n\n[Jump to message](${m.url})`)
    .setFooter({ text: `${label} · #${"name" in m.channel ? m.channel.name : "channel"}` })
    .setTimestamp(m.createdAt);
  const image = m.attachments.find((a) => !!a.contentType?.startsWith("image/"));
  if (image) embed.setImage(image.url);
  return { embeds: [embed], allowedMentions: { parse: [] as [] } };
}

const LINK = /channels\/(\d{15,21})\/(\d{15,21})\/(\d{15,21})/;

export async function messageFromLink(guild: Guild, link: string) {
  const m = link.match(LINK);
  if (!m || m[1] !== guild.id) return null;
  const ch = guild.channels.cache.get(m[2]) ?? (await guild.channels.fetch(m[2]).catch(() => null));
  if (!ch || !("messages" in ch)) return null;
  return ch.messages.fetch(m[3]).catch(() => null);
}

// ---- Repost a deleted message (from the delete log) ----

interface Deleted {
  channelId: string;
  name: string;
  avatar: string;
  content: string;
  at: number;
}
const recentlyDeleted = new Map<string, Deleted>();

export function rememberDeleted(m: Message | PartialMessage) {
  if (m.partial || !m.guildId || !m.author || m.author.bot || !m.content) return false;
  recentlyDeleted.set(m.id, { channelId: m.channelId, name: m.member?.displayName ?? m.author.username, avatar: m.author.displayAvatarURL(), content: m.content.slice(0, 2000), at: Date.now() });
  if (recentlyDeleted.size > 500) recentlyDeleted.delete(recentlyDeleted.keys().next().value!);
  return true;
}

export const repostRow = (messageId: string) => [new ActionRowBuilder<ButtonBuilder>().addComponents(new ButtonBuilder().setCustomId(`repost:${messageId}`).setLabel("Repost it").setEmoji("↩️").setStyle(ButtonStyle.Secondary))];

export async function handleRepostButton(i: ButtonInteraction) {
  if (!i.inCachedGuild()) return;
  if (!i.memberPermissions.has(F.ManageMessages)) {
    await i.reply({ content: "You need Manage Messages to repost.", ephemeral: true });
    return;
  }
  const id = i.customId.split(":")[1];
  let d = recentlyDeleted.get(id);
  if (!d) {
    const copy = await getSaved(id);
    if (copy?.content && !copy.authorBot) d = { channelId: copy.channelId, name: copy.authorName, avatar: copy.authorAvatar ?? "", content: copy.content.slice(0, 2000), at: Date.now() };
  }
  if (!d) {
    await i.reply({ content: "That message isn't saved any more (it was too long ago). Copy the text from the log instead.", ephemeral: true });
    return;
  }
  const ch = i.guild.channels.cache.get(d.channelId);
  if (!ch) {
    await i.reply({ content: "That channel is gone.", ephemeral: true });
    return;
  }
  const hook = await moverHook(ch);
  const files = [...i.message.attachments.values()].map((a) => ({ attachment: a.url, name: a.name })); // copies the log saved
  const ok = hook
    ? await hook.hook.send({ content: d.content, username: d.name.slice(0, 80), avatarURL: d.avatar || undefined, threadId: hook.threadId, files, allowedMentions: { parse: [] } }).then(() => true).catch(() => false)
    : false;
  if (!ok) {
    await i.reply({ content: "Couldn't repost it. Spartacus needs Manage Webhooks in that channel.", ephemeral: true });
    return;
  }
  recentlyDeleted.delete(id);
  await i.update({ components: [] });
  await i.followUp({ content: `↩️ Reposted in <#${d.channelId}> by <@${i.user.id}>.`, allowedMentions: { parse: [] } });
}

// ---- Find and replace in Spartacus's posts ----

export interface BotPostHit {
  channelId: string;
  messageId: string;
}

export async function findBotPosts(guild: Guild, find: string, maxChannels = 80): Promise<BotPostHit[]> {
  const me = guild.client.user.id;
  const hits: BotPostHit[] = [];
  const channels = [...guild.channels.cache.values()].filter((c) => (c.type === ChannelType.GuildText || c.type === ChannelType.GuildAnnouncement) && c.viewable).slice(0, maxChannels);
  const needle = find.toLowerCase();
  for (const ch of channels) {
    if (!("messages" in ch)) continue;
    const msgs = await ch.messages.fetch({ limit: 100 }).catch(() => null);
    for (const m of msgs?.values() ?? []) {
      if (m.author.id !== me) continue;
      const text = [m.content, ...m.embeds.flatMap((e) => [e.title, e.description, e.url, e.footer?.text, ...e.fields.flatMap((f) => [f.name, f.value])])].filter(Boolean).join("\n").toLowerCase();
      if (text.includes(needle)) hits.push({ channelId: ch.id, messageId: m.id });
    }
  }
  return hits;
}

const swap = (s: string | null | undefined, find: string, to: string) => (s ? s.split(find).join(to) : s);

export async function replaceInBotPosts(guild: Guild, hits: BotPostHit[], find: string, to: string) {
  let done = 0;
  for (const h of hits) {
    const ch = guild.channels.cache.get(h.channelId);
    const m = ch && "messages" in ch ? await ch.messages.fetch(h.messageId).catch(() => null) : null;
    if (!m) continue;
    const embeds = m.embeds.map((e) => {
      const b = EmbedBuilder.from(e);
      if (e.title) b.setTitle(swap(e.title, find, to)!.slice(0, 256));
      if (e.description) b.setDescription(swap(e.description, find, to)!.slice(0, 4096));
      if (e.url) {
        const u = swap(e.url, find, to)!;
        if (/^https?:\/\//.test(u)) b.setURL(u);
      }
      if (e.footer) b.setFooter({ text: swap(e.footer.text, find, to)!.slice(0, 2048), iconURL: e.footer.iconURL ?? undefined });
      if (e.fields.length) b.setFields(e.fields.map((f) => ({ name: swap(f.name, find, to)!.slice(0, 256), value: swap(f.value, find, to)!.slice(0, 1024), inline: f.inline })));
      return b;
    });
    // Link buttons change too.
    const components = m.components.map((row) => {
      const json = row.toJSON() as { components?: { url?: string }[] };
      for (const c of json.components ?? []) if (c.url) c.url = swap(c.url, find, to)!;
      return json;
    });
    const ok = await m
      .edit({ content: m.content ? swap(m.content, find, to)!.slice(0, 2000) : undefined, embeds, components: components as never, allowedMentions: { parse: [] } })
      .then(() => true)
      .catch(() => false);
    if (ok) done++;
  }
  return done;
}
