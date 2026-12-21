import { PermissionFlagsBits, SlashCommandBuilder } from "discord.js";
import type { CommandModule } from "../types";
import { logCase } from "../../lib/cases";
import { moderationBlock } from "../../lib/moderationGuard";
import { parseDuration } from "../../lib/duration";
import { saveTempBan } from "../../modules/guard/bans";

const command: CommandModule = {
  moduleKey: "MODERATION",
  data: new SlashCommandBuilder()
    .setName("ban")
    .setDescription("Ban a member from this server, for good or for a set time")
    .addUserOption((o) => o.setName("user").setDescription("Member to ban (works on people who left too: paste their user ID)").setRequired(true))
    .addStringOption((o) => o.setName("reason").setDescription("Reason for the ban"))
    .addStringOption((o) => o.setName("time").setDescription("Lift it by itself after this long, like 12h, 7d or 2w (max 90 days). Empty = for good").setMaxLength(10))
    .addBooleanOption((o) => o.setName("invite_back").setDescription("DM them an invite when a timed ban ends"))
    .setDefaultMemberPermissions(PermissionFlagsBits.BanMembers) as SlashCommandBuilder,

  async execute(interaction) {
    const user = interaction.options.getUser("user", true);
    const reason = interaction.options.getString("reason") ?? "No reason provided";
    const time = interaction.options.getString("time")?.trim() ?? "";
    const ms = time ? parseDuration(time) : null;
    if (time && !ms) {
      await interaction.reply({ content: "I didn't understand that time. Use a number and m, h, d or w, like `12h`, `7d` or `2w` (90 days at most).", ephemeral: true });
      return;
    }

    const guild = interaction.guild;
    if (!guild) {
      await interaction.reply({ content: "Use this in a server.", ephemeral: true });
      return;
    }

    // People who already left can still be banned (pick them, or paste their user ID).
    const member = await guild.members.fetch(user.id).catch(() => null);
    let blocked: string | null;
    if (member) {
      blocked = (await moderationBlock(interaction, member)) ?? (member.bannable ? null : "I can't ban that member. Drag my role above theirs.");
    } else if (user.id === interaction.user.id) blocked = "You can't do that to yourself.";
    else if (user.id === interaction.client.user.id) blocked = "I can't do that to myself.";
    else if (await guild.bans.fetch(user.id).then(() => true).catch(() => false)) blocked = `**${user.tag}** is already banned.`;
    else blocked = null;
    if (blocked) {
      await interaction.reply({ content: blocked, ephemeral: true });
      return;
    }

    if (ms && member) {
      await user.send(`You were banned from **${guild.name}** for ${time}: ${reason}`).catch(() => null);
    }
    const ok = await guild.bans
      .create(user.id, { reason: ms ? `${reason} (for ${time})` : reason })
      .then(() => true)
      .catch(() => false);
    if (!ok) {
      await interaction.reply({ content: "Discord refused the ban. Check Spartacus has the Ban Members permission.", ephemeral: true });
      return;
    }
    const until = ms
      ? await saveTempBan({ guildId: interaction.guildId!, userId: user.id, moderatorId: interaction.user.id, reason, ms, dmInvite: interaction.options.getBoolean("invite_back") ?? false })
      : null;
    await logCase({
      guildId: interaction.guildId as string,
      userId: user.id,
      action: "BAN",
      reason: ms ? `${reason} (for ${time})` : reason,
      moderatorId: interaction.user.id,
      client: interaction.client,
    });
    const gone = member ? "" : "\n-# They had already left; the ban stops them coming back.";
    await interaction.reply(
      (until ? `🔨 Banned **${user.tag}** for **${time}** — ${reason}\nUnbans on its own <t:${Math.floor(until.getTime() / 1000)}:F>.` : `🔨 Banned **${user.tag}** — ${reason}`) + gone,
    );
  },
};

export default command;
