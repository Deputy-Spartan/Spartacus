import {
  ActionRowBuilder,
  ButtonBuilder,
  ButtonStyle,
  ChannelType,
  EmbedBuilder,
  ModalBuilder,
  PermissionFlagsBits as F,
  TextInputBuilder,
  TextInputStyle,
  type ButtonInteraction,
  type Guild,
  type GuildMember,
  type Message,
  type MessageActionRowComponentBuilder,
  type ModalSubmitInteraction,
  type PartialMessage,
  type SendableChannels,
} from "discord.js";
import { randomUUID } from "crypto";
import { prisma } from "../../lib/prisma";
import { deleteState, readState, tool, writeState } from "../../lib/toolSettings";
import { isLeader } from "../../lib/leader";
import { askClaude } from "../../lib/ai";
import { recordAiTool } from "../../lib/aiUsage";
import { addMessageAction } from "./messageTools";

// Announcement tools: auto-publish, the archive, ping guard, "I read this"
// and Translate buttons, approval drafts and posting to many channels.

const isAnnouncementChannel = (m: Message) => m.channel.type === ChannelType.GuildAnnouncement;

// ---- Auto-publish + archive + ping guard (every new message) ----

export async function onMessageAnnounce(message: Message) {
  if (!message.inGuild() || message.system || !isLeader()) return;
  if (isAnnouncementChannel(message)) {
    const pub = await tool(message.guildId, "autoPublish");
    if (pub.enabled && (!pub.channelIds.length || pub.channelIds.includes(message.channelId)) && (pub.includeBots || !message.author.bot) && !message.webhookId) {
      await message.crosspost().catch(() => null);
    }
    const arc = await tool(message.guildId, "announceArchive");
    if (arc.enabled && (!arc.channelIds.length || arc.channelIds.includes(message.channelId))) await archiveMessage(message);
  }
  if (!message.author.bot) await pingGuard(message);
}

async function archiveMessage(m: Message<true>) {
  await prisma.announcementArchive
    .upsert({
      where: { messageId: m.id },
      create: {
        guildId: m.guildId,
        channelId: m.channelId,
        messageId: m.id,
        authorId: m.author.id,
        authorName: m.member?.displayName ?? m.author.username,
        content: m.content.slice(0, 6000),
        embeds: m.embeds.map((e) => ({ title: e.title, description: e.description?.slice(0, 4000) ?? null, url: e.url, image: e.image?.url ?? null })),
        createdAt: m.createdAt,
      },
      update: {},
    })
    .catch(() => null);
}

export async function onMessageAnnounceEdit(_old: Message | PartialMessage, m: Message | PartialMessage) {
  if (!m.guildId || m.channel.type !== ChannelType.GuildAnnouncement) return;
  await prisma.announcementArchive
    .updateMany({ where: { messageId: m.id }, data: { content: (m.content ?? "").slice(0, 6000), editedAt: new Date(), ...(m.embeds ? { embeds: m.embeds.map((e) => ({ title: e.title, description: e.description?.slice(0, 4000) ?? null, url: e.url, image: e.image?.url ?? null })) } : {}) } })
    .catch(() => null);
}

export async function onMessageAnnounceDelete(m: Message | PartialMessage) {
  if (!m.guildId) return;
  await prisma.announcementArchive.updateMany({ where: { messageId: m.id, deletedAt: null }, data: { deletedAt: new Date() } }).catch(() => null);
}

type PingTimes = Record<string, number>; // "everyone" or a role id → last ping time

async function pingGuard(message: Message<true>) {
  const roles = message.mentions.roles;
  if (!message.mentions.everyone && !roles.size) return;
  const cfg = await tool(message.guildId, "pingGuard");
  if (!cfg.enabled) return;
  const member = message.member;
  if (!member || member.permissions.has(F.Administrator) || message.guild.ownerId === member.id || cfg.exemptRoleIds.some((r) => member.roles.cache.has(r))) return;
  const targets: { key: string; label: string }[] = [];
  if (message.mentions.everyone) targets.push({ key: "everyone", label: message.content.includes("@here") && !message.content.includes("@everyone") ? "@here" : "@everyone" });
  for (const r of roles.values()) if (r.members.size >= cfg.bigRole) targets.push({ key: r.id, label: `@${r.name}` });
  if (!targets.length) return;
  const times = await readState<PingTimes>(message.guildId, "pingGuard", {});
  const wait = cfg.cooldownMinutes * 60_000;
  const tooSoon = targets.find((t) => Date.now() - (times[t.key] ?? 0) < wait);
  if (tooSoon) {
    const left = Math.ceil((wait - (Date.now() - times[tooSoon.key])) / 60_000);
    await message.delete().catch(() => null);
    const note = await message.channel
      .send({ content: `⏳ <@${member.id}>, ${tooSoon.label} was pinged ${Math.round((Date.now() - times[tooSoon.key]) / 60_000)} minutes ago. You can ping it again in ${left} minute${left === 1 ? "" : "s"}. Your message was removed so people aren't pinged twice.`, allowedMentions: { users: [member.id] } })
      .catch(() => null);
    if (note) setTimeout(() => void note.delete().catch(() => null), 20_000).unref?.();
    return;
  }
  for (const t of targets) times[t.key] = Date.now();
  await writeState(message.guildId, "pingGuard", times);
}

// ---- "I read this" and Translate buttons ----

export function extraButtons(o: { readButton?: boolean; translateButton?: boolean; reads?: number }) {
  const row = new ActionRowBuilder<ButtonBuilder>();
  if (o.readButton) {
    row.addComponents(
      new ButtonBuilder().setCustomId("rd:yes").setLabel(`I read this${o.reads ? ` · ${o.reads}` : ""}`).setEmoji("✅").setStyle(ButtonStyle.Success),
      new ButtonBuilder().setCustomId("rd:who").setLabel("Who hasn't?").setStyle(ButtonStyle.Secondary),
    );
  }
  if (o.translateButton) row.addComponents(new ButtonBuilder().setCustomId("tr:go").setLabel("Translate").setEmoji("🌐").setStyle(ButtonStyle.Secondary));
  return row.components.length ? [row] : [];
}

const readKey = (messageId: string) => `reads:${messageId}`;

// Swaps our buttons on a message, keeping any others.
function withButtons(message: Message, row: ActionRowBuilder<ButtonBuilder>[]): ActionRowBuilder<MessageActionRowComponentBuilder>[] {
  const keep = message.components
    .filter((r) => "components" in r && !r.components.some((c) => "customId" in c && c.customId && /^(rd|tr):/.test(c.customId)))
    .map((r) => ActionRowBuilder.from(r as never) as ActionRowBuilder<MessageActionRowComponentBuilder>);
  return [...keep, ...row].slice(0, 5);
}

const hasButton = (m: Message, prefix: string) => m.components.some((r) => "components" in r && r.components.some((c) => "customId" in c && c.customId?.startsWith(prefix)));

export async function handleReadButton(i: ButtonInteraction) {
  if (!i.inCachedGuild()) return;
  const readers = await readState<string[]>(i.guildId, readKey(i.message.id), []);
  if (i.customId === "rd:who") {
    if (!i.memberPermissions.has(F.ManageMessages)) {
      await i.reply({ content: `✅ ${readers.length} member${readers.length === 1 ? " has" : "s have"} confirmed reading this.`, ephemeral: true });
      return;
    }
    await i.deferReply({ ephemeral: true });
    const members = await i.guild.members.fetch().catch(() => i.guild.members.cache);
    const seen = new Set(readers);
    const canSee = members.filter((m) => !m.user.bot && !seen.has(m.id) && i.channel !== null && "permissionsFor" in i.channel && !!i.channel.permissionsFor(m)?.has(F.ViewChannel));
    const names = [...canSee.values()].slice(0, 60).map((m) => m.displayName);
    await i.editReply(`✅ **${readers.length}** read it. **${canSee.size}** who can see this channel haven't yet${names.length ? `:\n${names.join(", ")}${canSee.size > names.length ? ` and ${canSee.size - names.length} more` : ""}` : "."}`);
    return;
  }
  if (readers.includes(i.user.id)) {
    await i.reply({ content: "You already confirmed this one. Thanks!", ephemeral: true });
    return;
  }
  readers.push(i.user.id);
  await writeState(i.guildId, readKey(i.message.id), readers);
  const translate = hasButton(i.message, "tr:");
  await i.update({ components: withButtons(i.message, extraButtons({ readButton: true, translateButton: translate, reads: readers.length })) });
}

const translations = new Map<string, string>();

export async function handleTranslateButton(i: ButtonInteraction) {
  if (!i.inCachedGuild()) return;
  const cfg = await tool(i.guildId, "translate");
  if (!cfg.enabled) {
    await i.reply({ content: "Translation is switched off in this server.", ephemeral: true });
    return;
  }
  const lang = new Intl.DisplayNames(["en"], { type: "language" }).of(i.locale.split("-")[0]) ?? "English";
  const text = [i.message.content, ...i.message.embeds.flatMap((e) => [e.title, e.description, ...e.fields.flatMap((f) => [f.name, f.value])])].filter(Boolean).join("\n\n").slice(0, 4000);
  if (!text) {
    await i.reply({ content: "There's no text to translate.", ephemeral: true });
    return;
  }
  const key = `${i.message.id}:${lang}:${i.message.editedTimestamp ?? 0}`;
  const hit = translations.get(key);
  if (hit) {
    await i.reply({ content: hit, ephemeral: true });
    return;
  }
  await i.deferReply({ ephemeral: true });
  const r = await askClaude(`Translate the Discord post into ${lang}. Keep Discord formatting, emoji, mentions like <@123> and links exactly as they are. Reply with only the translation.`, text, 1500);
  await recordAiTool(i.client, i.guildId, r.usage, !r.text);
  if (!r.text) {
    await i.editReply("Translation isn't available right now. Try again later.");
    return;
  }
  const out = `🌐 **${lang}** (only you see this)\n${r.text}`.slice(0, 2000);
  translations.set(key, out);
  if (translations.size > 500) translations.delete(translations.keys().next().value!);
  await i.editReply(out);
}

// Message tools menu: add the buttons to a message Spartacus posted.
addMessageAction({
  id: "readbtn",
  label: 'Add an "I read this" button',
  description: "Members confirm they read it. Only works on Spartacus's own messages",
  emoji: "✅",
  needs: F.ManageMessages,
  run: async (i, message) => {
    if (message.author.id !== i.client.user.id) {
      await i.update({ content: "Buttons can only be added to messages Spartacus posted. Post it with /announce template or /announce broadcast instead.", components: [] });
      return;
    }
    const reads = (await readState<string[]>(i.guildId, readKey(message.id), [])).length;
    await message.edit({ components: withButtons(message, extraButtons({ readButton: true, translateButton: hasButton(message, "tr:"), reads })) });
    await i.update({ content: '✅ Added the "I read this" button.', components: [] });
  },
});
addMessageAction({
  id: "trbtn",
  label: "Add a Translate button",
  description: "Shows the post in each reader's own language, only to them",
  emoji: "🌐",
  needs: F.ManageMessages,
  run: async (i, message) => {
    if (message.author.id !== i.client.user.id) {
      await i.update({ content: "Buttons can only be added to messages Spartacus posted.", components: [] });
      return;
    }
    const reads = (await readState<string[]>(i.guildId, readKey(message.id), [])).length;
    await message.edit({ components: withButtons(message, extraButtons({ readButton: hasButton(message, "rd:"), translateButton: true, reads })) });
    await i.update({ content: "🌐 Added the Translate button. Switch on translation on the Announcement Tools page if it isn't already.", components: [] });
  },
});

// ---- Posting ----

export interface PostOptions {
  pingRoleId?: string | null;
  readButton?: boolean;
  translateButton?: boolean;
}

export async function postAnnouncement(channel: SendableChannels, text: string, o: PostOptions = {}) {
  const content = `${o.pingRoleId ? `<@&${o.pingRoleId}> ` : ""}${text}`.slice(0, 2000);
  const msg = await channel.send({ content, components: extraButtons(o), allowedMentions: { roles: o.pingRoleId ? [o.pingRoleId] : [], parse: [] } });
  if (msg.channel.type === ChannelType.GuildAnnouncement) await msg.crosspost().catch(() => null);
  return msg;
}

// Posted to several channels at once: copies remembered so one edit updates all.
export async function rememberBroadcast(guildId: string, copies: { channelId: string; messageId: string }[]) {
  const index = await readState<Record<string, string>>(guildId, "broadcastIndex", {});
  const group = randomUUID().slice(0, 8);
  for (const c of copies) index[c.messageId] = group;
  const keys = Object.keys(index);
  for (const k of keys.slice(0, Math.max(0, keys.length - 1000))) delete index[k];
  await writeState(guildId, "broadcastIndex", index);
  await writeState(guildId, `broadcast:${group}`, copies);
}

export async function broadcastCopies(guildId: string, messageId: string) {
  const index = await readState<Record<string, string>>(guildId, "broadcastIndex", {});
  const group = index[messageId];
  return group ? readState<{ channelId: string; messageId: string }[]>(guildId, `broadcast:${group}`, []) : [];
}

// ---- Approval drafts ----

interface Draft {
  id: string;
  authorId: string;
  channelId: string;
  text: string;
  readButton: boolean;
  translateButton: boolean;
  reviewMessageId?: string;
  reviewChannelId?: string;
}

export async function canApprove(member: GuildMember) {
  const cfg = await tool(member.guild.id, "announceApproval");
  return member.permissions.has(F.ManageGuild) || cfg.approverRoleIds.some((r) => member.roles.cache.has(r));
}

export async function submitDraft(guild: Guild, d: Omit<Draft, "id">): Promise<string> {
  const cfg = await tool(guild.id, "announceApproval");
  const review = cfg.reviewChannelId ? guild.channels.cache.get(cfg.reviewChannelId) : null;
  if (!review || !("send" in review)) return "No review channel is set. Pick one on the Announcement Tools page.";
  const draft: Draft = { ...d, id: randomUUID().slice(0, 12) };
  const msg = await review
    .send({
      content: cfg.approverRoleIds.length ? cfg.approverRoleIds.map((r) => `<@&${r}>`).join(" ") : undefined,
      embeds: [new EmbedBuilder().setColor(0xf1c40f).setTitle("📝 Announcement waiting for approval").setDescription(draft.text.slice(0, 4000)).addFields({ name: "From", value: `<@${draft.authorId}>`, inline: true }, { name: "Posts in", value: `<#${draft.channelId}>`, inline: true })],
      components: [
        new ActionRowBuilder<ButtonBuilder>().addComponents(
          new ButtonBuilder().setCustomId(`apv:ok:${draft.id}`).setLabel("Approve and post").setStyle(ButtonStyle.Success),
          new ButtonBuilder().setCustomId(`apv:back:${draft.id}`).setLabel("Send back").setStyle(ButtonStyle.Secondary),
        ),
      ],
      allowedMentions: { roles: cfg.approverRoleIds },
    })
    .catch(() => null);
  if (!msg) return "Spartacus can't post in the review channel.";
  draft.reviewMessageId = msg.id;
  draft.reviewChannelId = msg.channelId;
  await writeState(guild.id, `draft:${draft.id}`, draft);
  return `📝 Sent for approval in ${review}. You'll get a DM if it's sent back.`;
}

export async function handleApprovalComponent(i: ButtonInteraction | ModalSubmitInteraction) {
  if (!i.inCachedGuild()) return;
  const [, action, id] = i.customId.split(":");
  const draft = await readState<Draft | null>(i.guildId, `draft:${id}`, null);
  if (!draft) {
    await i.reply({ content: "This draft was already handled.", ephemeral: true });
    return;
  }
  if (!(await canApprove(i.member))) {
    await i.reply({ content: "Only approvers can do that.", ephemeral: true });
    return;
  }
  if (action === "back" && i.isButton()) {
    await i.showModal(
      new ModalBuilder()
        .setCustomId(`apv:why:${id}`)
        .setTitle("Send back")
        .addComponents(new ActionRowBuilder<TextInputBuilder>().addComponents(new TextInputBuilder().setCustomId("why").setLabel("What should they change?").setStyle(TextInputStyle.Paragraph).setMaxLength(1000).setRequired(true))),
    );
    return;
  }
  const done = async (line: string) => {
    await deleteState(i.guildId, `draft:${id}`);
    const ch = draft.reviewChannelId ? i.guild.channels.cache.get(draft.reviewChannelId) : null;
    const msg = ch && "messages" in ch && draft.reviewMessageId ? await ch.messages.fetch(draft.reviewMessageId).catch(() => null) : null;
    if (msg) await msg.edit({ components: [], embeds: [EmbedBuilder.from(msg.embeds[0]).setColor(0x95a5a6).addFields({ name: "Result", value: line })] }).catch(() => null);
  };
  if (action === "why" && i.isModalSubmit()) {
    const why = i.fields.getTextInputValue("why");
    const author = await i.client.users.fetch(draft.authorId).catch(() => null);
    await author?.send(`📝 Your announcement in **${i.guild.name}** was sent back by ${i.user.username}:\n> ${why.replace(/\n/g, "\n> ")}\n\nYour text:\n${draft.text.slice(0, 1500)}`).catch(() => null);
    await done(`↩️ Sent back by <@${i.user.id}>: ${why.slice(0, 900)}`);
    await i.reply({ content: "Sent back. They got a DM with your note.", ephemeral: true });
    return;
  }
  if (action === "ok") {
    const target = i.guild.channels.cache.get(draft.channelId);
    if (!target || !("send" in target)) {
      await i.reply({ content: "That channel is gone.", ephemeral: true });
      return;
    }
    const msg = await postAnnouncement(target, draft.text, { readButton: draft.readButton, translateButton: draft.translateButton }).catch(() => null);
    if (!msg) {
      await i.reply({ content: `Spartacus can't post in ${target}.`, ephemeral: true });
      return;
    }
    await done(`✅ Approved by <@${i.user.id}> and [posted](${msg.url}).`);
    await i.reply({ content: `Posted in ${target}.`, ephemeral: true });
  }
}
