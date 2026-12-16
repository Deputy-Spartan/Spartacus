import {
  ActionRowBuilder,
  ChannelType,
  ModalBuilder,
  PermissionFlagsBits as F,
  SlashCommandBuilder,
  TextInputBuilder,
  TextInputStyle,
  type GuildBasedChannel,
  type ModalSubmitInteraction,
} from "discord.js";
import { fillTemplate, parseWhen, templateBlanks } from "@spartacus/shared";
import type { CommandModule } from "../types";
import { tool } from "../../lib/toolSettings";
import { prisma } from "../../lib/prisma";
import { postAnnouncement, rememberBroadcast, submitDraft } from "../../modules/tools/announceTools";

const POSTABLE = [ChannelType.GuildText, ChannelType.GuildAnnouncement] as const;
const pendingBroadcasts = new Map<string, { channelIds: string[]; readButton: boolean; translateButton: boolean }>();

function textModal(customId: string, title: string, label = "Message", value = "") {
  const input = new TextInputBuilder().setCustomId("text").setLabel(label).setStyle(TextInputStyle.Paragraph).setMaxLength(2000).setRequired(true);
  if (value) input.setValue(value.slice(0, 2000));
  return new ModalBuilder().setCustomId(customId).setTitle(title.slice(0, 45)).addComponents(new ActionRowBuilder<TextInputBuilder>().addComponents(input));
}

const canPostIn = (ch: GuildBasedChannel | undefined | null, member: Parameters<GuildBasedChannel["permissionsFor"]>[0]) =>
  !!ch && "send" in ch && !!ch.permissionsFor(member)?.has(F.SendMessages);

const command: CommandModule = {
  data: new SlashCommandBuilder()
    .setName("announce")
    .setDescription("Announcement tools: templates, drafts for approval, post to many channels, schedule")
    .addSubcommand((s) =>
      s
        .setName("template")
        .setDescription("Post a saved announcement, filling in its blanks")
        .addStringOption((o) => o.setName("name").setDescription("Which template").setRequired(true).setAutocomplete(true))
        .addChannelOption((o) => o.setName("channel").setDescription("Post somewhere else this time").addChannelTypes(...POSTABLE)),
    )
    .addSubcommand((s) =>
      s
        .setName("draft")
        .setDescription("Write an announcement for an approver to check before it posts")
        .addChannelOption((o) => o.setName("channel").setDescription("Where it should post").setRequired(true).addChannelTypes(...POSTABLE))
        .addBooleanOption((o) => o.setName("read_button").setDescription('Add an "I read this" button'))
        .addBooleanOption((o) => o.setName("translate_button").setDescription("Add a Translate button")),
    )
    .addSubcommand((s) =>
      s
        .setName("broadcast")
        .setDescription("Post one message to several channels at once")
        .addStringOption((o) => o.setName("channels").setDescription("Type # and pick each channel, e.g. #apex #cod #r6").setRequired(true).setMaxLength(1000))
        .addBooleanOption((o) => o.setName("read_button").setDescription('Add an "I read this" button'))
        .addBooleanOption((o) => o.setName("translate_button").setDescription("Add a Translate button")),
    )
    .addSubcommand((s) =>
      s
        .setName("schedule")
        .setDescription("Write it now, and it posts itself later")
        .addChannelOption((o) => o.setName("channel").setDescription("Where it posts").setRequired(true).addChannelTypes(...POSTABLE))
        .addStringOption((o) => o.setName("when").setDescription('e.g. "Fri 6 PM", "tomorrow 9am", "in 2h"').setRequired(true).setMaxLength(40)),
    )
    .setDefaultMemberPermissions(F.ManageMessages) as unknown as SlashCommandBuilder,

  async autocomplete(i) {
    if (!i.guildId) return;
    const { templates } = await tool(i.guildId, "announceTemplates");
    const q = String(i.options.getFocused()).toLowerCase();
    await i.respond(templates.filter((t) => t.name.toLowerCase().includes(q)).slice(0, 25).map((t) => ({ name: t.name.slice(0, 100), value: t.id })));
  },

  async execute(i) {
    if (!i.inCachedGuild()) return;
    const sub = i.options.getSubcommand();

    if (sub === "template") {
      const { templates } = await tool(i.guildId, "announceTemplates");
      const t = templates.find((x) => x.id === i.options.getString("name", true) || x.name === i.options.getString("name", true));
      if (!t) {
        await i.reply({ content: "No template with that name. Make templates on the Announcement Tools page.", ephemeral: true });
        return;
      }
      const override = i.options.getChannel("channel");
      const channelId = override?.id ?? t.channelId ?? i.channelId;
      if (!canPostIn(i.guild.channels.cache.get(channelId), i.member)) {
        await i.reply({ content: `You can't post in <#${channelId}>.`, ephemeral: true });
        return;
      }
      const blanks = templateBlanks(t.text);
      if (!blanks.length) {
        const ch = i.guild.channels.cache.get(channelId);
        if (!ch || !("send" in ch)) return;
        const msg = await postAnnouncement(ch, t.text, t).catch(() => null);
        await i.reply({ content: msg ? `📢 Posted "${t.name}" in ${ch}.` : `Spartacus can't post in ${ch}.`, ephemeral: true });
        return;
      }
      const modal = new ModalBuilder().setCustomId(`ann:tpl:${t.id}:${channelId}`).setTitle(t.name.slice(0, 45));
      for (const [n, b] of blanks.entries()) {
        modal.addComponents(new ActionRowBuilder<TextInputBuilder>().addComponents(new TextInputBuilder().setCustomId(`b${n}`).setLabel(b.slice(0, 45)).setStyle(TextInputStyle.Short).setMaxLength(300).setRequired(true)));
      }
      await i.showModal(modal);
      return;
    }

    if (sub === "draft") {
      const cfg = await tool(i.guildId, "announceApproval");
      if (!cfg.enabled) {
        await i.reply({ content: "Announcement approval is switched off. Turn it on on the Announcement Tools page.", ephemeral: true });
        return;
      }
      const ch = i.options.getChannel("channel", true);
      const flags = `${i.options.getBoolean("read_button") ? "r" : ""}${i.options.getBoolean("translate_button") ? "t" : ""}`;
      await i.showModal(textModal(`ann:draft:${ch.id}:${flags || "-"}`, "Draft announcement"));
      return;
    }

    if (sub === "broadcast") {
      const ids = [...new Set([...i.options.getString("channels", true).matchAll(/<#(\d{15,21})>/g)].map((m) => m[1]))].slice(0, 10);
      const ok = ids.filter((id) => canPostIn(i.guild.channels.cache.get(id), i.member));
      if (!ok.length) {
        await i.reply({ content: "Type # and pick at least one channel you can post in (up to 10).", ephemeral: true });
        return;
      }
      const key = i.id;
      pendingBroadcasts.set(key, { channelIds: ok, readButton: !!i.options.getBoolean("read_button"), translateButton: !!i.options.getBoolean("translate_button") });
      setTimeout(() => pendingBroadcasts.delete(key), 15 * 60_000).unref?.();
      await i.showModal(textModal(`ann:bc:${key}`, `Post to ${ok.length} channel${ok.length === 1 ? "" : "s"}`));
      return;
    }

    // schedule
    const ch = i.options.getChannel("channel", true);
    if (!canPostIn(i.guild.channels.cache.get(ch.id), i.member)) {
      await i.reply({ content: `You can't post in ${ch}.`, ephemeral: true });
      return;
    }
    const { timeZone } = await tool(i.guildId, "serverClock");
    const when = parseWhen(i.options.getString("when", true), new Date(), timeZone);
    if (!when || when.getTime() > Date.now() + 365 * 86_400_000) {
      await i.reply({ content: 'I couldn\'t read that time. Try "Fri 6 PM", "tomorrow 9am", "21:30" or "in 2h".', ephemeral: true });
      return;
    }
    await i.showModal(textModal(`ann:sch:${ch.id}:${Math.floor(when.getTime() / 1000)}`, "Scheduled announcement"));
  },
};

export async function handleAnnounceModal(i: ModalSubmitInteraction) {
  if (!i.inCachedGuild()) return;
  const parts = i.customId.split(":");
  const kind = parts[1];

  if (kind === "tpl") {
    const { templates } = await tool(i.guildId, "announceTemplates");
    const t = templates.find((x) => x.id === parts[2]);
    const ch = i.guild.channels.cache.get(parts[3]);
    if (!t || !ch || !("send" in ch)) {
      await i.reply({ content: "That template or channel is gone.", ephemeral: true });
      return;
    }
    const values = Object.fromEntries(templateBlanks(t.text).map((b, n) => [b, i.fields.getTextInputValue(`b${n}`)]));
    const msg = await postAnnouncement(ch, fillTemplate(t.text, values), t).catch(() => null);
    await i.reply({ content: msg ? `📢 Posted "${t.name}" in ${ch}.` : `Spartacus can't post in ${ch}.`, ephemeral: true });
    return;
  }

  const text = i.fields.getTextInputValue("text");

  if (kind === "draft") {
    const flags = parts[3] ?? "";
    // Approvers' own drafts go to the review channel too, so a second person checks them.
    const r = await submitDraft(i.guild, { authorId: i.user.id, channelId: parts[2], text, readButton: flags.includes("r"), translateButton: flags.includes("t") });
    await i.reply({ content: r, ephemeral: true });
    return;
  }

  if (kind === "bc") {
    const pending = pendingBroadcasts.get(parts[2]);
    if (!pending) {
      await i.reply({ content: "That took too long. Run /announce broadcast again.", ephemeral: true });
      return;
    }
    pendingBroadcasts.delete(parts[2]);
    await i.deferReply({ ephemeral: true });
    const copies: { channelId: string; messageId: string }[] = [];
    for (const id of pending.channelIds) {
      const ch = i.guild.channels.cache.get(id);
      if (!ch || !("send" in ch)) continue;
      const msg = await postAnnouncement(ch, text, pending).catch(() => null);
      if (msg) copies.push({ channelId: id, messageId: msg.id });
    }
    if (copies.length > 1) await rememberBroadcast(i.guildId, copies);
    await i.editReply(`📢 Sent to ${copies.length} channel(s): ${copies.map((c) => `<#${c.channelId}>`).join(" ")}${copies.length > 1 ? "\nEdit one copy from the Announcement Tools page and all copies update." : ""}`);
    return;
  }

  if (kind === "sch") {
    const at = new Date(Number(parts[3]) * 1000);
    const row = await prisma.announcement
      .create({ data: { guildId: i.guildId, channelId: parts[2], content: text, scheduledFor: at } })
      .catch(() => null);
    await i.reply({
      content: row ? `🗓️ Scheduled for <t:${parts[3]}:F> (<t:${parts[3]}:R>) in <#${parts[2]}>. Edit or cancel it on the Announcements page.` : "Couldn't save it. Try again in a minute.",
      ephemeral: true,
    });
  }
}

export default command;
