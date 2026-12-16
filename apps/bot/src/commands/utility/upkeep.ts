import { ActionRowBuilder, ButtonBuilder, ButtonStyle, EmbedBuilder, PermissionFlagsBits as F, SlashCommandBuilder, type ButtonInteraction } from "discord.js";
import type { CommandModule } from "../types";
import { fixHealth, healthCheck, namingCheck, namingFix } from "../../modules/tools/upkeep";

export const healthCommand: CommandModule = {
  data: new SlashCommandBuilder()
    .setName("health")
    .setDescription("Find problems: deleted channels or roles in settings, missing permissions, and more")
    .setDefaultMemberPermissions(F.ManageGuild) as unknown as SlashCommandBuilder,
  async execute(i) {
    if (!i.inCachedGuild()) return;
    await i.deferReply({ ephemeral: true });
    const { issues, fixable } = await healthCheck(i.guild);
    const embed = new EmbedBuilder()
      .setColor(issues.length ? 0xf59e0b : 0x22c55e)
      .setTitle(issues.length ? `🩺 Found ${issues.length} issue${issues.length === 1 ? "" : "s"}` : "🩺 All good")
      .setDescription(issues.length ? issues.slice(0, 30).map((x) => `• ${x.text}`).join("\n").slice(0, 4000) : "No problems found.");
    await i.editReply({
      embeds: [embed],
      components: fixable
        ? [new ActionRowBuilder<ButtonBuilder>().addComponents(new ButtonBuilder().setCustomId("upk:health").setLabel(`Fix ${fixable} setting${fixable === 1 ? "" : "s"}`).setStyle(ButtonStyle.Primary))]
        : [],
    });
  },
};

export const upkeepCommand: CommandModule = {
  data: new SlashCommandBuilder()
    .setName("upkeep")
    .setDescription("Server upkeep: old invites, naming style")
    .addSubcommand((s) =>
      s
        .setName("invites")
        .setDescription("Delete invites nobody used")
        .addIntegerOption((o) => o.setName("older_than_days").setDescription("Only invites at least this old (default 7)").setMinValue(0).setMaxValue(365)),
    )
    .addSubcommand((s) => s.setName("names").setDescription("Channels and roles that don't match your naming style"))
    .setDefaultMemberPermissions(F.ManageGuild) as unknown as SlashCommandBuilder,
  async execute(i) {
    if (!i.inCachedGuild()) return;
    await i.deferReply({ ephemeral: true });
    if (i.options.getSubcommand() === "invites") {
      const days = i.options.getInteger("older_than_days") ?? 7;
      const invites = await i.guild.invites.fetch().catch(() => null);
      if (!invites) {
        await i.editReply("Couldn't read invites. Spartacus needs Manage Server.");
        return;
      }
      const old = invites.filter((v) => (v.uses ?? 0) === 0 && Date.now() - (v.createdTimestamp ?? 0) >= days * 86_400_000 && !v.inviter?.bot);
      let n = 0;
      for (const v of old.values()) if (await v.delete("Unused invite cleanup").then(() => true, () => false)) n++;
      await i.editReply(`🧹 Deleted ${n} unused invite${n === 1 ? "" : "s"}. ${invites.size - n} left.`);
      return;
    }
    const list = await namingCheck(i.guild);
    if (!list.length) {
      await i.editReply("✅ Every channel and role matches your naming style.");
      return;
    }
    const fixable = list.filter((x) => !x.needsEmoji).length;
    const lines = list.slice(0, 25).map((x) => (x.needsEmoji ? `• ${x.kind === "role" ? "@" : "#"}${x.name} → needs an emoji at the start` : `• ${x.kind === "role" ? "@" : "#"}${x.name} → ${x.fixed}`));
    await i.editReply({
      content: `${list.length} don't match your style (set it on the Upkeep page):\n${lines.join("\n")}${list.length > 25 ? `\n…and ${list.length - 25} more` : ""}`.slice(0, 2000),
      components: fixable ? [new ActionRowBuilder<ButtonBuilder>().addComponents(new ButtonBuilder().setCustomId("upk:names").setLabel(`Fix ${fixable}`).setStyle(ButtonStyle.Primary))] : [],
    });
  },
};

export async function handleUpkeepButton(i: ButtonInteraction) {
  if (!i.inCachedGuild()) return;
  if (!i.memberPermissions.has(F.ManageGuild)) {
    await i.reply({ content: "You need Manage Server.", ephemeral: true });
    return;
  }
  await i.update({ components: [] });
  if (i.customId === "upk:health") {
    const n = await fixHealth(i.guild);
    await i.followUp({ content: `✅ Removed ${n} deleted channel/role${n === 1 ? "" : "s"} from settings.`, ephemeral: true });
  } else {
    const n = await namingFix(i.guild);
    await i.followUp({ content: `✅ Renamed ${n}.`, ephemeral: true });
  }
}
