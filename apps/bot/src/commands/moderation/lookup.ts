import { PermissionFlagsBits, SlashCommandBuilder } from "discord.js";
import type { CommandModule } from "../types";
import { lookupCard } from "../../modules/moderation/staffTools";

const command: CommandModule = {
  moduleKey: "STAFF_TOOLS",
  data: new SlashCommandBuilder()
    .setName("lookup")
    .setDescription("Everything about a member on one card (only you see it)")
    .addUserOption((o) => o.setName("member").setDescription("Who to look up").setRequired(true))
    .setDefaultMemberPermissions(PermissionFlagsBits.ModerateMembers) as SlashCommandBuilder,

  async execute(i) {
    const user = i.options.getUser("member", true);
    await i.deferReply({ ephemeral: true });
    await i.editReply(await lookupCard(i.guild!, user));
  },
};

export default command;
