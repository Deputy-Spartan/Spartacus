import { SlashCommandBuilder, type SlashCommandSubcommandBuilder } from "discord.js";
import { ACHIEVEMENT_MAX, ADDABLE_STATS, CHARGE_MAX, GAME_STATS } from "@spartacus/shared";
import type { CommandModule } from "../types";
import { runStatsCommand, statsAutocomplete } from "../../modules/leveling/gameStats";

// /stats: log your own game stats for your profile card (Game Stats).
const game = (s: SlashCommandSubcommandBuilder, required = true) =>
  s.addStringOption((o) => o.setName("game").setDescription("Which game").setRequired(required).setAutocomplete(true));

const command: CommandModule = {
  moduleKey: "PROFILE_CARDS",
  data: new SlashCommandBuilder()
    .setName("stats")
    .setDescription("Log your game stats for your profile card")
    .addSubcommand((s) =>
      game(s.setName("match").setDescription("Log a match"))
        .addIntegerOption((o) => o.setName("kills").setDescription("Kills").setRequired(true).setMinValue(0).setMaxValue(999))
        .addIntegerOption((o) => o.setName("deaths").setDescription("Deaths").setRequired(true).setMinValue(0).setMaxValue(999))
        .addBooleanOption((o) => o.setName("won").setDescription("Did you win?"))
        .addAttachmentOption((o) => o.setName("proof").setDescription("A screenshot (needed for big matches)"))
    )
    .addSubcommand((s) => game(s.setName("kill").setDescription("Add kills")).addIntegerOption((o) => o.setName("amount").setDescription("How many (default 1)").setMinValue(1).setMaxValue(50)))
    .addSubcommand((s) => game(s.setName("death").setDescription("Add deaths")).addIntegerOption((o) => o.setName("amount").setDescription("How many (default 1)").setMinValue(1).setMaxValue(50)))
    .addSubcommand((s) =>
      game(s.setName("jail").setDescription("Log prison time (roleplay games)"))
        .addIntegerOption((o) => o.setName("years").setDescription("Years").setMinValue(0).setMaxValue(99))
        .addIntegerOption((o) => o.setName("months").setDescription("Months (0-11)").setMinValue(0).setMaxValue(11))
        .addStringOption((o) => o.setName("charge").setDescription("What for").setMaxLength(CHARGE_MAX))
    )
    .addSubcommand((s) => game(s.setName("achievement").setDescription("Add an achievement to your card")).addStringOption((o) => o.setName("text").setDescription("What you did").setRequired(true).setMaxLength(ACHIEVEMENT_MAX)))
    .addSubcommand((s) =>
      game(s.setName("screenshot").setDescription("Add a screenshot"))
        .addAttachmentOption((o) => o.setName("image").setDescription("The picture").setRequired(true))
        .addStringOption((o) => o.setName("note").setDescription("A short note").setMaxLength(ACHIEVEMENT_MAX))
    )
    .addSubcommand((s) =>
      game(s.setName("add").setDescription("Add to another stat (wins, raids, arrests…)"))
        .addStringOption((o) => o.setName("stat").setDescription("Which stat").setRequired(true).addChoices(...ADDABLE_STATS.map((k) => ({ name: k === "headshot" ? "Headshot % (sets it)" : GAME_STATS[k].name, value: k }))))
        .addIntegerOption((o) => o.setName("amount").setDescription("How many (or your headshot %)").setRequired(true).setMinValue(0).setMaxValue(9999))
    )
    .addSubcommand((s) =>
      game(s.setName("view").setDescription("See game stats"), false).addUserOption((o) => o.setName("user").setDescription("Whose stats (default: yours)"))
    ) as unknown as SlashCommandBuilder,
  execute: runStatsCommand,
  autocomplete: statsAutocomplete,
};

export default command;
