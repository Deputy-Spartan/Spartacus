import cron from "node-cron";
import { ActionRowBuilder, ButtonBuilder, ButtonStyle, Client } from "discord.js";
import { prisma } from "../lib/prisma";
import { isSendableChannel } from "../lib/channels";
import { isModuleEnabled } from "../lib/moduleGate";
import { renderPollEmbed } from "../modules/engagement/pollVotes";
import { shouldLook } from "../lib/quietPoll";
import { canTryPost, postFailed, postWorked } from "../lib/postBackoff";

// Picks up polls created via the dashboard (messageId still null) and posts
// them — our own embed + reaction-based voting, tracked in
// modules/engagement/pollVotes.ts matched by messageId.
export function startPollPosterJob(client: Client) {
  cron.schedule("*/5 * * * * *", async () => {
    if (!shouldLook("polls")) return;
    const pending = await prisma.poll.findMany({ where: { messageId: null, closed: false }, take: 20 });

    for (const poll of pending) {
      if (!(await isModuleEnabled(poll.guildId, "POLLS"))) continue;
      if (poll.options.length === 0 || poll.emojis.length !== poll.options.length) continue;
      const key = `poll:${poll.id}`;
      if (!canTryPost(key, poll.channelId)) continue;

      const channel = await client.channels.fetch(poll.channelId).catch(() => null);
      if (!isSendableChannel(channel)) {
        postFailed(key, { guildId: poll.guildId, what: "poll", channelId: poll.channelId, mark: poll.channelId });
        continue;
      }

      const embed = await renderPollEmbed(poll);
      const buttons: ButtonBuilder[] = [];
      if (poll.allowWriteIn) {
        buttons.push(new ButtonBuilder().setCustomId(`poll:writein:${poll.id}`).setLabel("✍️ Write In").setStyle(ButtonStyle.Secondary));
      }
      if (poll.allowLockIn) {
        buttons.push(new ButtonBuilder().setCustomId(`poll:lockin:${poll.id}`).setLabel("🔒 Lock In").setStyle(ButtonStyle.Danger));
      }
      const components = buttons.length ? [new ActionRowBuilder<ButtonBuilder>().addComponents(buttons)] : [];
      const message = await channel.send({ embeds: [embed], components }).catch((err) => {
        postFailed(key, { guildId: poll.guildId, what: "poll", channelId: poll.channelId, err, mark: poll.channelId });
        return null;
      });
      if (!message) continue;
      postWorked(key);

      for (const emoji of poll.emojis) {
        await message.react(emoji).catch(() => null);
      }

      await prisma.poll.update({ where: { id: poll.id }, data: { messageId: message.id } });
    }
  });
}
