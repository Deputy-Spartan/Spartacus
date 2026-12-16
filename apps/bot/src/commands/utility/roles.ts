import {
  ActionRowBuilder,
  EmbedBuilder,
  PermissionFlagsBits as F,
  SlashCommandBuilder,
  StringSelectMenuBuilder,
  type StringSelectMenuInteraction,
} from "discord.js";
import { parseHexColor } from "@spartacus/shared";
import type { CommandModule } from "../types";
import { comparePermissions, dangerReport, removeColorRole, requestPing, roleCleanupReport, setColorRole } from "../../modules/tools/roleTools";

export const rolesCommand: CommandModule = {
  data: new SlashCommandBuilder()
    .setName("roles")
    .setDescription("Role checks: cleanup, risky permissions, compare two roles")
    .addSubcommand((s) => s.setName("cleanup").setDescription("Roles nobody has, and roles that look like duplicates"))
    .addSubcommand((s) => s.setName("danger").setDescription("Who can ban, kick, delete channels or has Admin"))
    .addSubcommand((s) =>
      s
        .setName("compare")
        .setDescription("Which permissions one role has that the other doesn't")
        .addRoleOption((o) => o.setName("a").setDescription("First role").setRequired(true))
        .addRoleOption((o) => o.setName("b").setDescription("Second role").setRequired(true)),
    )
    .setDefaultMemberPermissions(F.ManageRoles) as unknown as SlashCommandBuilder,

  async execute(i) {
    if (!i.inCachedGuild()) return;
    const sub = i.options.getSubcommand();
    if (sub === "compare") {
      const a = i.options.getRole("a", true);
      const b = i.options.getRole("b", true);
      const { onlyA, onlyB } = comparePermissions(a, b);
      const embed = new EmbedBuilder()
        .setColor(0x5865f2)
        .setTitle(`${a.name} vs ${b.name}`)
        .addFields(
          { name: `Only ${a.name} has (${onlyA.length})`.slice(0, 256), value: onlyA.join(", ").slice(0, 1024) || "Nothing extra" },
          { name: `Only ${b.name} has (${onlyB.length})`.slice(0, 256), value: onlyB.join(", ").slice(0, 1024) || "Nothing extra" },
        )
        .setFooter({ text: "Server-wide permissions only. Channel permission rules can change these per channel." });
      await i.reply({ embeds: [embed], ephemeral: true });
      return;
    }
    await i.deferReply({ ephemeral: true });
    if (sub === "danger") {
      const rows = await dangerReport(i.guild);
      const embed = new EmbedBuilder().setColor(0xe74c3c).setTitle("⚠️ Who has risky permissions");
      for (const r of rows) {
        embed.addFields({ name: `${r.name}: ${r.roles.length} role${r.roles.length === 1 ? "" : "s"}, ${r.people} people`, value: r.roles.map((x) => `${x}`).join(" ").slice(0, 1024) || "Nobody (just the owner)" });
      }
      embed.setFooter({ text: "People counts include anyone with Administrator, which allows everything." });
      await i.editReply({ embeds: [embed], allowedMentions: { parse: [] } });
      return;
    }
    const { empty, twins } = await roleCleanupReport(i.guild);
    const deletable = empty.filter((r) => r.editable);
    const embed = new EmbedBuilder()
      .setColor(0xf97316)
      .setTitle("🧹 Role cleanup")
      .addFields(
        { name: `Roles with 0 members (${empty.length})`, value: empty.map((r) => `${r}`).join(" ").slice(0, 1024) || "None" },
        { name: `Look like duplicates (${twins.length})`, value: twins.map((g) => g.map((r) => `${r}`).join(" / ")).join("\n").slice(0, 1024) || "None" },
      );
    const components = deletable.length
      ? [
          new ActionRowBuilder<StringSelectMenuBuilder>().addComponents(
            new StringSelectMenuBuilder()
              .setCustomId("rclean:del")
              .setPlaceholder("Delete empty roles…")
              .setMinValues(1)
              .setMaxValues(Math.min(25, deletable.length))
              .addOptions(deletable.slice(0, 25).map((r) => ({ label: r.name.slice(0, 100), value: r.id }))),
          ),
        ]
      : [];
    await i.editReply({ embeds: [embed], components, allowedMentions: { parse: [] } });
  },
};

export async function handleRoleCleanupSelect(i: StringSelectMenuInteraction) {
  if (!i.inCachedGuild()) return;
  if (!i.memberPermissions.has(F.ManageRoles)) {
    await i.reply({ content: "You need Manage Roles.", ephemeral: true });
    return;
  }
  await i.deferUpdate();
  let n = 0;
  for (const id of i.values) {
    const r = i.guild.roles.cache.get(id);
    if (r && r.editable && r.members.size === 0 && (await r.delete(`Role cleanup by ${i.user.tag}`).then(() => true).catch(() => false))) n++;
  }
  await i.editReply({ content: `🗑️ Deleted ${n} empty role(s). The Restore button in the logs can bring one back.`, embeds: [], components: [] });
}

export const colorCommand: CommandModule = {
  data: new SlashCommandBuilder()
    .setName("color")
    .setDescription("Pick your own name color (booster / VIP perk)")
    .addSubcommand((s) =>
      s
        .setName("set")
        .setDescription("Set your name color")
        .addStringOption((o) => o.setName("hex").setDescription("Like #ff7a00 (search 'color picker' to find one)").setRequired(true).setMaxLength(7)),
    )
    .addSubcommand((s) => s.setName("remove").setDescription("Go back to your normal name color")) as unknown as SlashCommandBuilder,

  async execute(i) {
    if (!i.inCachedGuild()) return;
    if (i.options.getSubcommand() === "remove") {
      const had = await removeColorRole(i.member);
      await i.reply({ content: had ? "Your custom color is gone." : "You don't have a custom color.", ephemeral: true });
      return;
    }
    const color = parseHexColor(i.options.getString("hex", true));
    if (color === null) {
      await i.reply({ content: "Use a hex color like #ff7a00.", ephemeral: true });
      return;
    }
    await i.deferReply({ ephemeral: true });
    await i.editReply({ content: await setColorRole(i.member, color), allowedMentions: { parse: [] } });
  },
};

export const pingCommand: CommandModule = {
  data: new SlashCommandBuilder()
    .setName("ping")
    .setDescription("Ask to ping a role, like an LFG role")
    .addRoleOption((o) => o.setName("role").setDescription("Which role").setRequired(true))
    .addStringOption((o) => o.setName("message").setDescription('e.g. "need 2 for ranked"').setRequired(true).setMaxLength(300)) as unknown as SlashCommandBuilder,

  async execute(i) {
    if (!i.inCachedGuild()) return;
    await i.deferReply({ ephemeral: true });
    const r = await requestPing(i.member, i.options.getRole("role", true).id, i.options.getString("message", true), i.channelId).catch(() => "Couldn't send that. Spartacus may be missing permission to post here.");
    await i.editReply({ content: r, allowedMentions: { parse: [] } });
  },
};
