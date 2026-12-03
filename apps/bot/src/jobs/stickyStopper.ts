import cron from "node-cron";
import { Client } from "discord.js";
import { logError } from "@spartacus/db";
import { prisma } from "../lib/prisma";
import { isSendableChannel } from "../lib/channels";

// Every minute, stop any sticky whose "Stop after" time has passed: delete
// its post in Discord and remove it (same as /sticky remove).
export function startStickyStopperJob(client: Client) {
  cron.schedule("* * * * *", async () => {
    const due = await prisma.stickyMessage.findMany({ where: { stopAt: { lte: new Date() } }, take: 50 });
    for (const sticky of due) {
      try {
        if (sticky.lastMessageId) {
          const channel = await client.channels.fetch(sticky.channelId).catch(() => null);
          if (isSendableChannel(channel)) {
            const post = await channel.messages.fetch(sticky.lastMessageId).catch(() => null);
            await post?.delete().catch(() => null);
          }
        }
        await prisma.stickyMessage.delete({ where: { id: sticky.id } });
      } catch (err) {
        logError("bot", err, sticky.guildId);
      }
    }
  });
}
