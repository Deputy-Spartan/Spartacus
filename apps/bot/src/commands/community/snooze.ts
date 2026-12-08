import { SlashCommandBuilder } from "discord.js";
import { SNOOZE_CHOICES } from "@spartacus/shared";
import type { CommandModule } from "../types";
import { snoozeCommand } from "../../modules/community/alertSnooze";

const command: CommandModule = {
  moduleKey: "RAID_ALERTS",
  data: new SlashCommandBuilder()
    .setName("snooze")
    .setDescription("Stop alert button pings for a while")
    .addStringOption((o) =>
      o
        .setName("for")
        .setDescription("How long (leave empty to see your snooze)")
        .addChoices(...SNOOZE_CHOICES.map((c) => ({ name: c.label, value: c.id })), { name: "Wake me now", value: "wake" }),
    ) as SlashCommandBuilder,
  execute: snoozeCommand,
};

export default command;
