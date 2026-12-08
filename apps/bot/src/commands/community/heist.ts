import { SlashCommandBuilder } from "discord.js";
import { findHeist, matchNames, shortCash } from "@spartacus/shared";
import type { CommandModule } from "../types";
import { robRunHeists } from "../../lib/robRunData";
import { creditRow, heistEmbed } from "../../modules/community/robRun";

const command: CommandModule = {
  moduleKey: "ROB_RUN",
  data: new SlashCommandBuilder()
    .setName("heist")
    .setDescription("ROB RUN: what to bring, security and loot for a heist")
    .addStringOption((o) => o.setName("name").setDescription("Start typing a heist, like bank or police").setRequired(true).setAutocomplete(true)) as SlashCommandBuilder,

  async autocomplete(i) {
    const heists = await robRunHeists().catch(() => []);
    const sorted = [...heists].sort((a, b) => (b.potential ?? 0) - (a.potential ?? 0));
    await i.respond(matchNames(sorted, String(i.options.getFocused())).map((h) => ({ name: `${h.name}${h.potential ? ` · up to ${shortCash(h.potential)}` : ""}`.slice(0, 100), value: h.slug.slice(0, 100) }))).catch(() => null);
  },

  async execute(i) {
    await i.deferReply();
    const heists = await robRunHeists().catch(() => null);
    if (!heists?.length) return void (await i.editReply("MetaForge didn't answer. Try again in a minute."));
    const typed = i.options.getString("name", true);
    const h = heists.find((x) => x.slug === typed) ?? findHeist(heists, typed);
    if (!h) return void (await i.editReply(`I couldn't find a heist called **${typed.slice(0, 80)}**. Start typing and pick one from the list.`));
    await i.editReply({ embeds: [heistEmbed(h)], components: [creditRow()] });
  },
};

export default command;
