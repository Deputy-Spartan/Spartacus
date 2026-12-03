import { ChannelType, PermissionFlagsBits, SlashCommandBuilder } from "discord.js";
import { prisma } from "../../lib/prisma";
import { isSendableChannel } from "../../lib/channels";
import { buildStickyPayload } from "../../lib/stickyRender";
import type { CommandModule } from "../types";

// /sticky make's "stop_after" picks: [shown name, minutes].
const STOP_CHOICES: Array<[string, string]> = [
  ["30 minutes", "30"],
  ["1 hour", "60"],
  ["3 hours", "180"],
  ["6 hours", "360"],
  ["12 hours", "720"],
  ["1 day", "1440"],
  ["2 days", "2880"],
  ["3 days", "4320"],
  ["1 week", "10080"],
  ["2 weeks", "20160"],
  ["Never", "0"],
];

const command: CommandModule = {
  moduleKey: "STICKY_MESSAGES",
  data: new SlashCommandBuilder()
    .setName("sticky")
    .setDescription("Manage sticky messages for this server")
    .setDefaultMemberPermissions(PermissionFlagsBits.ManageGuild)
    .addSubcommand((sub) =>
      sub
        .setName("set")
        .setDescription("Set (or replace) the sticky message for a channel")
        .addChannelOption((o) =>
          o.setName("channel").setDescription("Channel to sticky in").addChannelTypes(ChannelType.GuildText).setRequired(true)
        )
        .addStringOption((o) => o.setName("message").setDescription("The sticky message text").setRequired(true))
    )
    .addSubcommand((sub) =>
      sub
        .setName("remove")
        .setDescription("Remove the sticky message from a channel")
        .addChannelOption((o) =>
          o.setName("channel").setDescription("Channel to remove the sticky from").addChannelTypes(ChannelType.GuildText).setRequired(true)
        )
    )
    .addSubcommand((sub) =>
      sub
        .setName("make")
        .setDescription("Turn a message into this channel's sticky (only you see the reply)")
        .addStringOption((o) =>
          o.setName("message").setDescription("Message link or ID. Leave empty for the newest message in this channel")
        )
        .addIntegerOption((o) =>
          o.setName("every").setDescription("Repost after this many messages (1 = every message)").setMinValue(1).setMaxValue(100)
        )
        .addStringOption((o) =>
          o
            .setName("stop_after")
            .setDescription("Remove the sticky after this long (default: never)")
            .addChoices(...STOP_CHOICES.map(([name, value]) => ({ name, value })))
        )
    )
    .addSubcommand((sub) => sub.setName("list").setDescription("List all sticky messages in this server"))
    .addSubcommand((sub) =>
      sub
        .setName("preview")
        .setDescription("Post the current sticky for a channel here, without saving it as the active sticky")
        .addChannelOption((o) =>
          o.setName("channel").setDescription("Channel whose sticky to preview").addChannelTypes(ChannelType.GuildText).setRequired(true)
        )
    ) as SlashCommandBuilder,

  async execute(interaction) {
    if (!interaction.guildId) return;
    const sub = interaction.options.getSubcommand();

    if (sub === "set") {
      const channel = interaction.options.getChannel("channel", true);
      const message = interaction.options.getString("message", true);

      await prisma.stickyMessage.upsert({
        where: { channelId: channel.id },
        create: { guildId: interaction.guildId, channelId: channel.id, content: message },
        update: { content: message, embedEnabled: false, embedTitle: null, embedDescription: null, embedColor: null, buttons: [] },
      });

      await interaction.reply({ content: `📌 Sticky message set for <#${channel.id}>.`, ephemeral: true });
      return;
    }

    if (sub === "make") {
      const raw = interaction.options.getString("message")?.trim() ?? "";
      // A message link (…/channels/<guild>/<channel>/<message>) or a bare ID from this channel.
      const link = /channels\/(\d+)\/(\d+)\/(\d+)/.exec(raw);
      const channelId = link ? link[2] : interaction.channelId;
      if (link && link[1] !== interaction.guildId) {
        await interaction.reply({ content: "That message link is from a different server.", ephemeral: true });
        return;
      }
      const ch = await interaction.guild?.channels.fetch(channelId).catch(() => null);
      if (!ch || !isSendableChannel(ch)) {
        await interaction.reply({ content: "I can't post in that channel.", ephemeral: true });
        return;
      }
      let target = null;
      if (link || /^\d{15,25}$/.test(raw)) {
        target = await ch.messages.fetch(link ? link[3] : raw).catch(() => null);
      } else if (!raw) {
        // Newest message here that isn't the current sticky post.
        const current = await prisma.stickyMessage.findUnique({ where: { channelId } });
        const recent = await ch.messages.fetch({ limit: 10 }).catch(() => null);
        target = recent?.find((m) => m.id !== current?.lastMessageId) ?? null;
      }
      if (!target) {
        await interaction.reply({
          content: "Couldn't find that message. Long-press it → **Copy Message Link**, then paste the link into `message`.",
          ephemeral: true,
        });
        return;
      }
      const { makeStickyFrom } = await import("../../modules/community/makeSticky");
      const minutes = Number(interaction.options.getString("stop_after") ?? "0");
      await makeStickyFrom(interaction, target, {
        repostAfter: interaction.options.getInteger("every") ?? undefined,
        stopAt: minutes > 0 ? new Date(Date.now() + minutes * 60_000) : null,
      });
      return;
    }

    if (sub === "remove") {
      const channel = interaction.options.getChannel("channel", true);
      const existing = await prisma.stickyMessage.findUnique({ where: { channelId: channel.id } });
      if (!existing) {
        await interaction.reply({ content: `No sticky message is set for <#${channel.id}>.`, ephemeral: true });
        return;
      }

      if (existing.lastMessageId) {
        const ch = await interaction.guild?.channels.fetch(channel.id).catch(() => null);
        if (ch && isSendableChannel(ch)) {
          const old = await ch.messages.fetch(existing.lastMessageId).catch(() => null);
          await old?.delete().catch(() => null);
        }
      }

      await prisma.stickyMessage.delete({ where: { channelId: channel.id } });
      await interaction.reply({ content: `🗑️ Sticky message removed from <#${channel.id}>.`, ephemeral: true });
      return;
    }

    if (sub === "list") {
      const stickies = await prisma.stickyMessage.findMany({ where: { guildId: interaction.guildId } });
      if (stickies.length === 0) {
        await interaction.reply({ content: "No sticky messages are set up in this server yet.", ephemeral: true });
        return;
      }

      const lines = stickies.map((s) => `• <#${s.channelId}> — ${s.label ? `**${s.label}**` : s.savedEmbedId || s.embedEnabled ? "embed sticky" : "text sticky"}`);
      await interaction.reply({ content: `📌 ${stickies.length} sticky message(s) set up:\n${lines.join("\n")}`, ephemeral: true });
      return;
    }

    if (sub === "preview") {
      const channel = interaction.options.getChannel("channel", true);
      const sticky = await prisma.stickyMessage.findUnique({ where: { channelId: channel.id } });
      if (!sticky) {
        await interaction.reply({ content: `No sticky message is set for <#${channel.id}>.`, ephemeral: true });
        return;
      }

      await interaction.reply({ ...(await buildStickyPayload(sticky)), ephemeral: true });
    }
  },
};

export default command;
