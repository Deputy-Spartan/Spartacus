import cron from "node-cron";
import { Client } from "discord.js";
import { prisma } from "../lib/prisma";
import { logError } from "@spartacus/db";
import { buildEventPayload } from "../lib/eventRender";
import { isSendableChannel } from "../lib/channels";
import { isModuleEnabled } from "../lib/moduleGate";
import { canTryPost, postFailed, postWorked } from "../lib/postBackoff";

// Dashboard-created/edited events only write to the database — this is
// what actually turns that into a real Discord message. Runs every 15s so
// dashboard changes show up almost immediately without needing the bot
// and API to share a process or talk to each other directly.
export function startEventSyncJob(client: Client) {
  cron.schedule("*/15 * * * * *", async () => {
    let loggedThisTick = 0;
    const pending = await prisma.event.findMany({ where: { needsSync: true }, include: { signups: true }, take: 50 });

    for (const event of pending) {
      if (!(await isModuleEnabled(event.guildId, "EVENTS"))) continue;
      const key = `event:${event.id}`;
      if (!canTryPost(key, event.channelId)) continue;
      const channel = await client.channels.fetch(event.channelId).catch(() => null);
      if (!isSendableChannel(channel)) {
        await prisma.event.update({ where: { id: event.id }, data: { needsSync: false } }).catch(() => null);
        continue;
      }

      const payload = await buildEventPayload(event, event.signups);

      if (event.messageId) {
        const existing = await channel.messages.fetch(event.messageId).catch(() => null);
        if (existing) {
          await existing.edit(payload).catch((err) => {
            if (loggedThisTick < 5) { logError("bot", err, event.guildId); loggedThisTick++; }
            return null;
          });
          await prisma.event.update({ where: { id: event.id }, data: { needsSync: false } }).catch(() => null);
          continue;
        }
      }

      const posted = await channel.send(payload).catch((err) => {
        postFailed(key, { guildId: event.guildId, what: "event", channelId: event.channelId, err, mark: event.channelId });
        return null;
      });
      if (posted) {
        postWorked(key);
        await prisma.event.update({ where: { id: event.id }, data: { messageId: posted.id, needsSync: false } }).catch(() => null);
      }
    }
  });
}
