import { ChannelType, PermissionFlagsBits as F, SlashCommandBuilder } from "discord.js";
import { parseWhen, POLL_TEMPLATES, splitOptions } from "@spartacus/shared";
import type { CommandModule } from "../types";
import { tool } from "../../lib/toolSettings";
import { createPoll, type OnWin } from "../../modules/tools/buttonPolls";

// "30m", "2h", "1d", "1w" → minutes
export function parseLength(s: string | null): number | null | "bad" {
  if (!s) return null;
  const m = s.trim().toLowerCase().match(/^(\d{1,4})\s*(m|min|mins|minutes?|h|hrs?|hours?|d|days?|w|weeks?)$/);
  if (!m) return "bad";
  const n = Number(m[1]) * ({ m: 1, h: 60, d: 1440, w: 10080 } as Record<string, number>)[m[2][0]];
  return n >= 1 && n <= 30 * 1440 ? n : "bad";
}

export const pollCommand: CommandModule = {
  data: new SlashCommandBuilder()
    .setName("poll")
    .setDescription("Start a button poll")
    .addStringOption((o) => o.setName("question").setDescription("What are you asking?").setRequired(true).setMaxLength(200))
    .addStringOption((o) =>
      o
        .setName("template")
        .setDescription("Ready-made options (or type your own below)")
        .addChoices(...Object.entries(POLL_TEMPLATES).map(([value, t]) => ({ name: t.label, value }))),
    )
    .addStringOption((o) => o.setName("options").setDescription("Your own options, split with commas (up to 10)").setMaxLength(900))
    .addStringOption((o) =>
      o
        .setName("type")
        .setDescription("How people vote")
        .addChoices({ name: "Pick one", value: "single" }, { name: "Pick several", value: "multi" }, { name: "Ranked (1st, 2nd, 3rd)", value: "ranked" }),
    )
    .addBooleanOption((o) => o.setName("anonymous").setDescription("Hide who voted, and hide results until it ends"))
    .addRoleOption((o) => o.setName("voters").setDescription("Only this role can vote"))
    .addStringOption((o) => o.setName("length").setDescription('How long it stays open, e.g. "2h", "1d"'))
    .addStringOption((o) => o.setName("suggest_first").setDescription('Let members suggest options first for this long, e.g. "1h"'))
    .addStringOption((o) =>
      o
        .setName("then")
        .setDescription("What happens with the winner")
        .addChoices({ name: "Make a Discord event", value: "event" }, { name: "Make a voice channel", value: "voice" }, { name: "Give voters of the winner a role", value: "role" }),
    )
    .addStringOption((o) => o.setName("event_time").setDescription('For "Make a Discord event": when, e.g. "Fri 8 PM"'))
    .addRoleOption((o) => o.setName("win_role").setDescription('For "Give a role": which role'))
    .addChannelOption((o) => o.setName("channel").setDescription("Post it somewhere else").addChannelTypes(ChannelType.GuildText, ChannelType.GuildAnnouncement))
    .setDefaultMemberPermissions(F.ManageMessages) as unknown as SlashCommandBuilder,

  async execute(i) {
    if (!i.inCachedGuild()) return;
    const template = i.options.getString("template");
    const suggest = parseLength(i.options.getString("suggest_first"));
    const length = parseLength(i.options.getString("length"));
    if (suggest === "bad" || length === "bad") {
      await i.reply({ content: 'I couldn\'t read that length. Use something like "30m", "2h", "1d" or "1w".', ephemeral: true });
      return;
    }
    let options = splitOptions(i.options.getString("options") ?? "");
    if (!options.length && template) {
      options = template === "pick-game" ? (await tool(i.guildId, "pollTools")).games.filter((g) => g.trim()).slice(0, 10) : POLL_TEMPLATES[template].options;
      if (!options.length) {
        await i.reply({ content: "Add your games on the Poll Tools page first, or type them in **options**.", ephemeral: true });
        return;
      }
    }
    if (!suggest && options.length < 2) {
      await i.reply({ content: "Give at least 2 options (split with commas), pick a template, or use **suggest_first** to let members add them.", ephemeral: true });
      return;
    }

    let onWin: OnWin | null = null;
    const then = i.options.getString("then") as OnWin["action"] | null;
    if (then === "role") {
      const role = i.options.getRole("win_role");
      if (!role) {
        await i.reply({ content: 'Pick the role in **win_role** for "Give voters of the winner a role".', ephemeral: true });
        return;
      }
      onWin = { action: "role", roleId: role.id };
    } else if (then === "event") {
      const raw = i.options.getString("event_time");
      const { timeZone } = await tool(i.guildId, "serverClock");
      const at = raw ? parseWhen(raw, new Date(), timeZone) : null;
      if (raw && !at) {
        await i.reply({ content: 'I couldn\'t read that event time. Try "Fri 8 PM" or "tomorrow 9pm".', ephemeral: true });
        return;
      }
      onWin = { action: "event", eventAt: at?.toISOString() };
    } else if (then === "voice") onWin = { action: "voice" };

    const channel = i.options.getChannel("channel") ?? i.channel;
    if (!channel) return;
    await i.deferReply({ ephemeral: true });
    const voters = i.options.getRole("voters");
    const r = await createPoll({
      guild: i.guild,
      channelId: channel.id,
      question: i.options.getString("question", true),
      options,
      kind: (i.options.getString("type") as "single" | "multi" | "ranked" | null) ?? "single",
      anonymous: i.options.getBoolean("anonymous") ?? false,
      voterRoleIds: voters ? [voters.id] : [],
      minutes: length,
      suggestMinutes: suggest,
      onWin,
      createdBy: i.user.id,
    });
    await i.editReply("error" in r ? r.error : `📊 Poll posted: ${r.url}`);
  },
};
