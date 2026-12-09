import { Client } from "discord.js";
import { logError } from "@spartacus/db";
import { prisma } from "../lib/prisma";
import { isSendableChannel } from "../lib/channels";
import { isModuleEnabled } from "../lib/moduleGate";
import { isLeader } from "../lib/leader";
import { closePrivateVoiceIfDone, createPrivateVoice, voiceChannelName } from "../lib/privateVoice";

// Events with "private voice channel" on: at the start time the bot makes a
// locked voice channel only the people coming can join, pings them, and
// removes it once everyone's left. "Coming" = any sign-up except Absent.

async function openEventVoice(client: Client, eventId: string) {
  const claimed = await prisma.event.updateMany({ where: { id: eventId, vcCreatedAt: null }, data: { vcCreatedAt: new Date() } });
  if (claimed.count !== 1) return; // another bot copy got it
  const event = await prisma.event.findUnique({ where: { id: eventId }, include: { signups: true } });
  if (!event || !(await isModuleEnabled(event.guildId, "EVENTS"))) return;
  const guild = client.guilds.cache.get(event.guildId);
  if (!guild) return;

  const coming = event.signups.filter((s) => s.role !== "ABSENT").map((s) => s.userId);
  const vc = await createPrivateVoice(client, guild, {
    name: voiceChannelName(event.title, "Event"),
    categoryId: event.vcCategoryId,
    members: coming,
    reason: "Event starting",
  });
  const channel = await client.channels.fetch(event.channelId).catch(() => null);
  if (!vc) {
    await prisma.event.update({ where: { id: eventId }, data: { vcClosedAt: new Date() } });
    if (isSendableChannel(channel)) await channel.send("⚠️ I couldn't make the event voice channel. Give Spartacus the **Manage Channels** permission.").catch(() => null);
    return;
  }
  await prisma.event.update({ where: { id: eventId }, data: { vcChannelId: vc.id } });

  if (isSendableChannel(channel) && coming.length) {
    await channel
      .send({
        content: `🔊 **${event.title}** voice is open: <#${vc.id}>\n${coming.map((id) => `<@${id}>`).join(" ")}`,
        reply: event.messageId ? { messageReference: event.messageId, failIfNotExists: false } : undefined,
      })
      .catch(() => null);
  }
}

let running = false;
export function startEventVoiceJob(client: Client) {
  setInterval(async () => {
    if (running || !isLeader()) return;
    running = true;
    try {
      const due = await prisma.event.findMany({
        where: {
          vcEnabled: true,
          vcCreatedAt: null,
          status: { not: "CANCELLED" },
          startTime: { lte: new Date() },
        },
        select: { id: true },
        take: 10,
      });
      for (const e of due) await openEventVoice(client, e.id);

      const open = await prisma.event.findMany({
        where: { vcChannelId: { not: null }, vcClosedAt: null },
        select: { id: true, vcChannelId: true, vcCreatedAt: true, startTime: true },
        take: 50,
      });
      for (const e of open) {
        if (await closePrivateVoiceIfDone(client, e.vcChannelId!, e.vcCreatedAt, e.startTime)) {
          await prisma.event.update({ where: { id: e.id }, data: { vcClosedAt: new Date() } });
        }
      }
    } catch (err) {
      logError("bot", err);
    } finally {
      running = false;
    }
  }, 15_000);
}
