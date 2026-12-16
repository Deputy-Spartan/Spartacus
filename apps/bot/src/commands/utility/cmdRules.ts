import { EmbedBuilder, PermissionFlagsBits as F, SlashCommandBuilder } from "discord.js";
import { TEMP_POWERS } from "@spartacus/shared";
import type { CommandModule } from "../types";
import { endPower, grantPower, listPowers, setDuty, whoCan } from "../../modules/tools/commandRules";
import { allCommandGroups } from "../../modules/utility/commandList";

export const whocanCommand: CommandModule = {
  data: new SlashCommandBuilder()
    .setName("whocan")
    .setDescription("See what a member or role can and can't do in a channel, and why")
    .addChannelOption((o) => o.setName("channel").setDescription("Which channel").setRequired(true))
    .addUserOption((o) => o.setName("member").setDescription("A member"))
    .addRoleOption((o) => o.setName("role").setDescription("Or a role"))
    .setDefaultMemberPermissions(F.ManageRoles) as unknown as SlashCommandBuilder,
  async execute(i) {
    if (!i.inCachedGuild()) return;
    const channel = i.guild.channels.cache.get(i.options.getChannel("channel", true).id);
    const user = i.options.getUser("member");
    const role = i.options.getRole("role");
    const target = user ? await i.guild.members.fetch(user.id).catch(() => null) : role;
    if (!channel || !target) {
      await i.reply({ content: "Pick a member or a role (and a channel).", ephemeral: true });
      return;
    }
    await i.reply({ embeds: [whoCan(target, channel)], ephemeral: true });
  },
};

export const dutyCommand: CommandModule = {
  data: new SlashCommandBuilder()
    .setName("duty")
    .setDescription("Go on or off duty (staff)")
    .addSubcommand((s) => s.setName("on").setDescription("Get the on-duty role and powers"))
    .addSubcommand((s) => s.setName("off").setDescription("Back to normal")) as unknown as SlashCommandBuilder,
  async execute(i) {
    if (!i.inCachedGuild()) return;
    await i.reply({ content: await setDuty(i.member, i.options.getSubcommand() === "on"), ephemeral: true, allowedMentions: { parse: [] } });
  },
};

export const grantCommand: CommandModule = {
  data: new SlashCommandBuilder()
    .setName("grant")
    .setDescription("Give someone a power for a while, like Move Members for an event")
    .addSubcommand((s) =>
      s
        .setName("power")
        .setDescription("Give a power for a set time")
        .addUserOption((o) => o.setName("user").setDescription("Who").setRequired(true))
        .addStringOption((o) =>
          o
            .setName("power")
            .setDescription("Which power")
            .setRequired(true)
            .addChoices(...Object.entries(TEMP_POWERS).map(([value, p]) => ({ name: p.label, value }))),
        )
        .addIntegerOption((o) => o.setName("hours").setDescription("How many hours").setRequired(true).setMinValue(1).setMaxValue(72)),
    )
    .addSubcommand((s) =>
      s
        .setName("end")
        .setDescription("Take temporary powers back now")
        .addUserOption((o) => o.setName("user").setDescription("Who").setRequired(true)),
    )
    .addSubcommand((s) => s.setName("list").setDescription("Who has temporary powers right now"))
    .setDefaultMemberPermissions(F.ManageRoles) as unknown as SlashCommandBuilder,
  async execute(i) {
    if (!i.inCachedGuild()) return;
    const sub = i.options.getSubcommand();
    if (sub === "list") {
      const list = await listPowers(i.guild);
      await i.reply({
        content: list.length ? list.map((g) => `• <@${g.userId}>: ${TEMP_POWERS[g.power]?.label ?? g.power} until <t:${Math.floor(g.until / 1000)}:t> (from <@${g.by}>)`).join("\n") : "Nobody has temporary powers right now.",
        ephemeral: true,
        allowedMentions: { parse: [] },
      });
      return;
    }
    const user = i.options.getUser("user", true);
    if (sub === "end") {
      const n = await endPower(i.guild, user.id);
      await i.reply({ content: n ? `Took back ${n} power${n === 1 ? "" : "s"} from <@${user.id}>.` : `<@${user.id}> has no temporary powers.`, ephemeral: true, allowedMentions: { parse: [] } });
      return;
    }
    const member = await i.guild.members.fetch(user.id).catch(() => null);
    if (!member) {
      await i.reply({ content: "They're not in the server.", ephemeral: true });
      return;
    }
    await i.reply({ content: await grantPower(i.member, member, i.options.getString("power", true), i.options.getInteger("hours", true)), allowedMentions: { parse: [] } });
  },
};

export const menuCommand: CommandModule = {
  data: new SlashCommandBuilder().setName("menu").setDescription("The commands you can use here") as unknown as SlashCommandBuilder,
  async execute(i) {
    if (!i.inCachedGuild()) return;
    await i.deferReply({ ephemeral: true });
    const staff = i.memberPermissions.has(F.ManageMessages);
    const groups = (await allCommandGroups(i.client, i.guild, { includeCustom: true, onlyEnabled: true }))
      .map((g) => ({ ...g, entries: g.entries.filter((e) => staff || !e.staff) }))
      .filter((g) => g.entries.length);
    const embeds: EmbedBuilder[] = [];
    let current = new EmbedBuilder().setColor(0xf97316).setTitle(staff ? "Your commands (staff included)" : "Your commands");
    let size = 0;
    for (const g of groups) {
      const value = g.entries.map((e) => `${e.mention} — ${e.description}`).join("\n");
      const chunks = value.match(/[\s\S]{1,1000}(?:\n|$)/g) ?? [value.slice(0, 1000)];
      for (const [n, chunk] of chunks.entries()) {
        if (size + chunk.length > 5500 || (current.data.fields?.length ?? 0) >= 25) {
          embeds.push(current);
          current = new EmbedBuilder().setColor(0xf97316);
          size = 0;
        }
        current.addFields({ name: `${g.emoji} ${g.name}${n ? " (more)" : ""}`, value: chunk });
        size += chunk.length;
      }
    }
    embeds.push(current);
    await i.editReply({ content: staff ? null : "Staff commands are hidden.", embeds: embeds.slice(0, 10) });
  },
};
