import { SlashCommandBuilder } from "discord.js";
import type { CommandModule } from "../types";
import { findMessage, memberTools } from "../../modules/community/memberTools";

const command: CommandModule = {
  moduleKey: "MEMBER_TOOLS",
  data: new SlashCommandBuilder().setName("find").setDescription("Find the right channel for what you need"),

  async execute(i) {
    const s = await memberTools(i.guildId!);
    if (!s.findOn) return void (await i.reply({ content: "Find a channel is turned off in this server.", ephemeral: true }));
    await i.reply({ ...findMessage(i.guildId!, s), ephemeral: true });
  },
};

export default command;
