import { EmbedBuilder, SlashCommandBuilder } from "discord.js";
import { lootMoney, parseAmount, splitLoot } from "@spartacus/shared";
import type { CommandModule } from "../types";
import { memberTools } from "../../modules/community/memberTools";

// /split amount:250k [who:@a @b @c] [bank:10]
// No one named = everyone (not bots) in your voice channel.
const command: CommandModule = {
  moduleKey: "MEMBER_TOOLS",
  data: new SlashCommandBuilder()
    .setName("split")
    .setDescription("Split loot fairly between the people on a run")
    .addStringOption((o) => o.setName("amount").setDescription("How much, like 250000, 250k or 1.5m").setRequired(true))
    .addStringOption((o) => o.setName("who").setDescription("@ the people to split with (leave empty for your voice channel)"))
    .addIntegerOption((o) => o.setName("bank").setDescription("% kept for the clan bank first (leave empty for the server's setting)").setMinValue(0).setMaxValue(100)) as SlashCommandBuilder,

  async execute(i) {
    const s = await memberTools(i.guildId!);
    if (!s.splitOn) return void (await i.reply({ content: "Loot split is turned off in this server.", ephemeral: true }));
    const total = parseAmount(i.options.getString("amount", true));
    if (!total) return void (await i.reply({ content: "I couldn't read that amount. Try something like `250000`, `250k` or `1.5m`.", ephemeral: true }));

    let people = [...new Set((i.options.getString("who") ?? "").match(/\d{15,25}/g) ?? [])];
    let from = "";
    if (!people.length) {
      const member = await i.guild?.members.fetch(i.user.id).catch(() => null);
      const voice = member?.voice.channel;
      if (!voice) return void (await i.reply({ content: "Join a voice channel with your crew, or @ the people in **who**.", ephemeral: true }));
      people = [...voice.members.filter((m) => !m.user.bot).keys()];
      from = ` in ${voice.toString()}`;
    }
    if (people.length > 50) people = people.slice(0, 50);

    const cut = i.options.getInteger("bank") ?? s.splitCut;
    const r = splitLoot(total, people.length, cut);
    const money = (n: number) => lootMoney(n, s.currency);
    const lines = [`**${people.length}** ${people.length === 1 ? "person" : "people"}${from} · **${money(r.each)}** each`];
    if (r.bank) lines.push(`🏦 Clan bank: **${money(r.bank)}**${cut ? ` (${cut}%${r.left ? ` + ${money(r.left)} left over` : ""})` : " (left over)"}`);
    lines.push("", people.map((id) => `<@${id}> · ${money(r.each)}`).join("\n"));
    const embed = new EmbedBuilder()
      .setColor(0x2e7d46)
      .setTitle(`💰 Loot split: ${money(total)}`)
      .setDescription(lines.join("\n").slice(0, 4000))
      .setFooter({ text: `Split by ${i.user.displayName}` });
    await i.reply({ embeds: [embed], allowedMentions: { parse: [] } });
  },
};

export default command;
