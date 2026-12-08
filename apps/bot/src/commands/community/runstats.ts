import { EmbedBuilder, SlashCommandBuilder } from "discord.js";
import { countRuns, monthStart } from "@spartacus/shared";
import type { CommandModule } from "../types";
import { prisma } from "../../lib/prisma";

// Run stats from Alert Buttons: an alert someone sent counts as a run they
// called, and tapping the join button (like "I'm in") counts as a run joined.

const PERIODS = { month: "This month", all: "All time" } as const;
type Period = keyof typeof PERIODS;

async function alertsSince(guildId: string, period: Period) {
  return prisma.raidAlert.findMany({
    where: { guildId, ...(period === "month" ? { createdAt: { gte: monthStart() } } : {}) },
    select: { reporterId: true, coming: true },
  });
}

const command: CommandModule = {
  moduleKey: "RAID_ALERTS",
  data: new SlashCommandBuilder()
    .setName("runstats")
    .setDescription("Runs called and joined from the alert buttons")
    .addSubcommand((s) =>
      s
        .setName("me")
        .setDescription("Your runs, or someone else's")
        .addUserOption((o) => o.setName("member").setDescription("Whose runs (leave empty for yours)")),
    )
    .addSubcommand((s) =>
      s
        .setName("top")
        .setDescription("The top 10 members by runs")
        .addStringOption((o) => o.setName("period").setDescription("Which time (default: this month)").addChoices({ name: "This month", value: "month" }, { name: "All time", value: "all" })),
    ) as unknown as SlashCommandBuilder,

  async execute(i) {
    const guildId = i.guildId!;
    await i.deferReply();
    if (i.options.getSubcommand() === "top") {
      const period = (i.options.getString("period") ?? "month") as Period;
      const top = countRuns(await alertsSince(guildId, period)).slice(0, 10);
      const medal = ["🥇", "🥈", "🥉"];
      const lines = top.map((c, n) => `${medal[n] ?? `**${n + 1}.**`} <@${c.userId}> · **${c.runs}** run${c.runs === 1 ? "" : "s"} (${c.called} called, ${c.joined} joined)`);
      const embed = new EmbedBuilder()
        .setColor(0xf26a1b)
        .setTitle(`🏆 Most runs · ${PERIODS[period]}`)
        .setDescription(lines.join("\n") || "No runs yet. Alerts from the alert buttons count here.")
        .setFooter({ text: "Sending an alert or tapping its join button counts as a run." });
      await i.editReply({ embeds: [embed], allowedMentions: { parse: [] } });
      return;
    }
    const user = i.options.getUser("member") ?? i.user;
    const [month, all] = await Promise.all([alertsSince(guildId, "month"), alertsSince(guildId, "all")]);
    const m = countRuns(month);
    const a = countRuns(all);
    const mine = (list: ReturnType<typeof countRuns>) => list.find((c) => c.userId === user.id) ?? { runs: 0, called: 0, joined: 0 };
    const place = m.findIndex((c) => c.userId === user.id);
    const mm = mine(m);
    const aa = mine(a);
    const embed = new EmbedBuilder()
      .setColor(0xf26a1b)
      .setAuthor({ name: user.displayName, iconURL: user.displayAvatarURL() })
      .setTitle("📊 Run stats")
      .addFields(
        { name: "This month", value: `**${mm.runs}** runs\n${mm.called} called · ${mm.joined} joined${place >= 0 ? `\n#${place + 1} in the server` : ""}`, inline: true },
        { name: "All time", value: `**${aa.runs}** runs\n${aa.called} called · ${aa.joined} joined`, inline: true },
      );
    await i.editReply({ embeds: [embed] });
  },
};

export default command;
