import {
  ActionRowBuilder,
  ButtonBuilder,
  ButtonStyle,
  ChannelType,
  PermissionFlagsBits as F,
  SlashCommandBuilder,
  type AutocompleteInteraction,
  type ButtonInteraction,
} from "discord.js";
import { parseWhen } from "@spartacus/shared";
import type { CommandModule } from "../types";
import { tool } from "../../lib/toolSettings";
import { prisma } from "../../lib/prisma";
import { findBotPosts, messageFromLink, quoteEmbed, replaceInBotPosts, type BotPostHit } from "../../modules/tools/msgTools";

const POSTABLE = [ChannelType.GuildText, ChannelType.GuildAnnouncement] as const;

// Find and replace jobs wait here for the Confirm button.
const pending = new Map<string, { guildId: string; userId: string; find: string; to: string; hits: BotPostHit[] }>();

export const msgCommand: CommandModule = {
  data: new SlashCommandBuilder()
    .setName("msg")
    .setDescription("Message tools: send later, quote, find and replace in Spartacus posts")
    .addSubcommand((s) =>
      s
        .setName("later")
        .setDescription("Send a message at a set time")
        .addChannelOption((o) => o.setName("channel").setDescription("Where to post").setRequired(true).addChannelTypes(...POSTABLE))
        .addStringOption((o) => o.setName("when").setDescription('e.g. "Fri 6 PM", "tomorrow 9am", "in 2h"').setRequired(true))
        .addStringOption((o) => o.setName("text").setDescription("The message").setRequired(true).setMaxLength(2000)),
    )
    .addSubcommand((s) =>
      s
        .setName("quote")
        .setDescription("Show a message as a neat quote card")
        .addStringOption((o) => o.setName("link").setDescription("The message link (right-click › Copy Message Link)").setRequired(true)),
    )
    .addSubcommand((s) =>
      s
        .setName("replace")
        .setDescription("Change words in every recent Spartacus post (shows how many first)")
        .addStringOption((o) => o.setName("find").setDescription("Text to find, e.g. an old link").setRequired(true).setMaxLength(200))
        .addStringOption((o) => o.setName("with").setDescription("What to put instead").setRequired(true).setMaxLength(200)),
    )
    .setDefaultMemberPermissions(F.ManageMessages) as unknown as SlashCommandBuilder,

  async execute(i) {
    if (!i.inCachedGuild()) return;
    const sub = i.options.getSubcommand();

    if (sub === "quote") {
      const m = await messageFromLink(i.guild, i.options.getString("link", true));
      if (!m) {
        await i.reply({ content: "I couldn't find that message. Paste a message link from this server.", ephemeral: true });
        return;
      }
      await i.reply(quoteEmbed(m));
      return;
    }

    if (sub === "later") {
      const channel = i.options.getChannel("channel", true);
      const { timeZone } = await tool(i.guildId, "serverClock");
      const when = parseWhen(i.options.getString("when", true), new Date(), timeZone);
      if (!when || when.getTime() > Date.now() + 365 * 86_400_000) {
        await i.reply({ content: 'I couldn\'t read that time. Try "Fri 6 PM", "tomorrow 9am", "21:30" or "in 2h".', ephemeral: true });
        return;
      }
      const row = await prisma.announcement
        .create({ data: { guildId: i.guildId, channelId: channel.id, content: i.options.getString("text", true), scheduledFor: when } })
        .catch(() => null);
      const t = Math.floor(when.getTime() / 1000);
      await i.reply({
        content: row ? `🗓️ Will post in <#${channel.id}> <t:${t}:F> (<t:${t}:R>). Change or cancel it on the Announcements page.` : "Couldn't save it. Try again in a minute.",
        ephemeral: true,
      });
      return;
    }

    // replace
    const find = i.options.getString("find", true);
    const to = i.options.getString("with", true);
    if (find === to) {
      await i.reply({ content: "Those are the same.", ephemeral: true });
      return;
    }
    await i.deferReply({ ephemeral: true });
    const hits = await findBotPosts(i.guild, find);
    if (!hits.length) {
      await i.editReply(`No Spartacus posts have **${find}** in them (it checks the last 100 messages in each channel).`);
      return;
    }
    const key = i.id;
    pending.set(key, { guildId: i.guildId, userId: i.user.id, find, to, hits });
    setTimeout(() => pending.delete(key), 10 * 60_000);
    const where = [...new Set(hits.map((h) => `<#${h.channelId}>`))].slice(0, 15).join(" ");
    await i.editReply({
      content: `Found **${hits.length}** Spartacus post${hits.length === 1 ? "" : "s"} with **${find}** in: ${where}\nChange it to **${to}** in all of them?`,
      components: [
        new ActionRowBuilder<ButtonBuilder>().addComponents(
          new ButtonBuilder().setCustomId(`msgrep:go:${key}`).setLabel(`Change ${hits.length}`).setStyle(ButtonStyle.Primary),
          new ButtonBuilder().setCustomId(`msgrep:no:${key}`).setLabel("Cancel").setStyle(ButtonStyle.Secondary),
        ),
      ],
    });
  },
};

export async function handleReplaceButton(i: ButtonInteraction) {
  if (!i.inCachedGuild()) return;
  const [, act, key] = i.customId.split(":");
  const job = pending.get(key);
  if (!job || job.userId !== i.user.id) {
    await i.update({ content: "That ran out. Run /msg replace again.", components: [] });
    return;
  }
  pending.delete(key);
  if (act === "no") {
    await i.update({ content: "Cancelled. Nothing changed.", components: [] });
    return;
  }
  await i.update({ content: `Changing ${job.hits.length} posts…`, components: [] });
  const done = await replaceInBotPosts(i.guild, job.hits, job.find, job.to);
  await i.editReply(`✅ Changed **${done}** of ${job.hits.length} posts.`);
}

export const tagCommand: CommandModule = {
  data: new SlashCommandBuilder()
    .setName("tag")
    .setDescription("Post a saved reply")
    .addStringOption((o) => o.setName("name").setDescription("Which saved reply").setRequired(true).setAutocomplete(true))
    .addUserOption((o) => o.setName("for").setDescription("Mention someone with it")) as unknown as SlashCommandBuilder,

  async autocomplete(i: AutocompleteInteraction) {
    if (!i.guildId) return;
    const { replies } = await tool(i.guildId, "savedReplies");
    const q = String(i.options.getFocused()).toLowerCase();
    await i.respond(replies.filter((r) => r.name.includes(q)).slice(0, 25).map((r) => ({ name: `${r.name} — ${r.text.replace(/\s+/g, " ")}`.slice(0, 100), value: r.name })));
  },

  async execute(i) {
    if (!i.inCachedGuild()) return;
    const { replies } = await tool(i.guildId, "savedReplies");
    const name = i.options.getString("name", true).toLowerCase();
    const reply = replies.find((r) => r.name === name);
    if (!reply) {
      await i.reply({ content: replies.length ? `No saved reply called **${name}**. Pick one from the list.` : "No saved replies yet. Add them on the Message Tools page.", ephemeral: true });
      return;
    }
    const who = i.options.getUser("for");
    await i.reply({ content: `${who ? `<@${who.id}> ` : ""}${reply.text}`.slice(0, 2000), allowedMentions: { users: who ? [who.id] : [] } });
  },
};
