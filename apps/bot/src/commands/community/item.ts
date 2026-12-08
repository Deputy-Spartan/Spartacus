import { SlashCommandBuilder } from "discord.js";
import { matchNames } from "@spartacus/shared";
import type { CommandModule } from "../types";
import { robRunItems, robRunWeapons } from "../../lib/robRunData";
import { creditRow, itemEmbed } from "../../modules/community/robRun";

const command: CommandModule = {
  moduleKey: "ROB_RUN",
  data: new SlashCommandBuilder()
    .setName("item")
    .setDescription("ROB RUN: an item's prices, rarity and stats")
    .addStringOption((o) => o.setName("name").setDescription("Start typing an item, like gold or keycard").setRequired(true).setAutocomplete(true)) as SlashCommandBuilder,

  async autocomplete(i) {
    const data = await robRunItems().catch(() => null);
    const items = data?.items ?? [];
    await i
      .respond(matchNames(items, String(i.options.getFocused())).map((x) => ({ name: `${x.name}${x.category && data?.categories[x.category] ? ` · ${data.categories[x.category]}` : ""}`.slice(0, 100), value: x.slug.slice(0, 100) })))
      .catch(() => null);
  },

  async execute(i) {
    await i.deferReply();
    const [data, weapons] = await Promise.all([robRunItems().catch(() => null), robRunWeapons().catch(() => [])]);
    if (!data?.items.length) return void (await i.editReply("MetaForge didn't answer. Try again in a minute."));
    const typed = i.options.getString("name", true);
    const x = data.items.find((it) => it.slug === typed) ?? matchNames(data.items, typed, 1)[0];
    if (!x) return void (await i.editReply(`I couldn't find an item called **${typed.slice(0, 80)}**. Start typing and pick one from the list.`));
    const w = weapons.find((wp) => wp.slug === x.slug || wp.name.toLowerCase() === x.name.toLowerCase());
    await i.editReply({ embeds: [itemEmbed(x, w, data.categories)], components: [creditRow()] });
  },
};

export default command;
