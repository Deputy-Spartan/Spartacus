import cron from "node-cron";
import { Client, EmbedBuilder, type MessageCreateOptions, type MessageMentionOptions } from "discord.js";
import type { TimerPost } from "@prisma/client";
import { timerEndMessage, timerMessage } from "@spartacus/shared";
import { logError } from "@spartacus/db";
import { prisma } from "../../lib/prisma";
import { isSendableChannel } from "../../lib/channels";
import { withLock } from "../../lib/lock";

// Timers posted from the dashboard (Posts & Stats › Timers). One message is
// posted; Discord's time codes count down by themselves, and the big clock
// is edited once a minute. Edits never notify, so pings only happen on the
// first post and, if asked, on the "time's up" post.

function mentions(ping: string | null): MessageMentionOptions {
  if (ping === "everyone" || ping === "here") return { parse: ["everyone"] };
  if (ping) return { roles: [ping] };
  return { parse: [] };
}

function payload(t: TimerPost, now = Date.now()) {
  const m = timerMessage(t, now);
  const embeds = m.embed
    ? [
        (() => {
          const e = new EmbedBuilder().setColor(parseInt(m.embed.color.slice(1), 16)).setFooter({ text: m.embed.footer }).setTimestamp(new Date(m.embed.timestamp));
          if (m.embed.title) e.setTitle(m.embed.title);
          if (m.embed.description) e.setDescription(m.embed.description);
          return e;
        })(),
      ]
    : [];
  return { content: m.content ?? "", embeds, clock: m.clock };
}

async function channelOf(client: Client, id: string) {
  const channel = await client.channels.fetch(id).catch(() => null);
  return isSendableChannel(channel) ? channel : null;
}

/** Posts a saved timer. Returns an error sentence, or null when it worked. */
export async function postTimer(client: Client, id: string): Promise<string | null> {
  const t = await prisma.timerPost.findUnique({ where: { id } });
  if (!t) return "That timer is gone.";
  const channel = await channelOf(client, t.channelId);
  if (!channel) return "Spartacus can't post in that channel. Check it can see the channel and send messages there.";
  const { clock, ...body } = payload(t);
  const sent = await channel.send({ ...body, allowedMentions: mentions(t.ping) } as MessageCreateOptions).catch((e: Error) => e);
  if (sent instanceof Error) return `Discord said no: ${sent.message}`;
  await prisma.timerPost.update({ where: { id }, data: { messageId: sent.id, lastClock: clock } });
  armTimer(client, t);
  return null;
}

/** Edits the post so it shows the current clock and end time. Never pings. */
export async function refreshTimer(client: Client, id: string): Promise<void> {
  await withLock(`timer:${id}`, async () => {
    const t = await prisma.timerPost.findUnique({ where: { id } });
    if (!t?.messageId || t.status !== "running") return;
    const channel = await channelOf(client, t.channelId);
    if (!channel) return;
    const { clock, ...body } = payload(t);
    await channel.messages.edit(t.messageId, { ...body, allowedMentions: { parse: [] } });
    await prisma.timerPost.update({ where: { id }, data: { lastClock: clock } });
    armTimer(client, t);
  });
}

/** Time's up: post the end message, then delete or settle the timer post. */
export async function finishTimer(client: Client, id: string): Promise<void> {
  await withLock(`timer:${id}`, async () => {
    // Claim it first, so two ticks can't both finish it.
    const claimed = await prisma.timerPost.updateMany({ where: { id, status: "running", endsAt: { lte: new Date(Date.now() + 1000) } }, data: { status: "done" } });
    if (!claimed.count) return;
    const t = await prisma.timerPost.findUnique({ where: { id } });
    if (!t) return;
    const channel = await channelOf(client, t.channelId);
    if (!channel) return;
    if (t.messageId) {
      if (t.deleteWhenDone) await channel.messages.delete(t.messageId).catch(() => null);
      else {
        const { clock: _clock, ...body } = payload(t);
        await channel.messages.edit(t.messageId, { ...body, allowedMentions: { parse: [] } }).catch(() => null);
      }
    }
    if (t.endOn) {
      await channel.send({ content: timerEndMessage(t), allowedMentions: t.rePing ? mentions(t.ping) : { parse: [] } }).catch((e) => logError("bot", e, t.guildId));
    }
  });
}

/** Stop early: remove the post, no end message. */
export async function stopTimer(client: Client, id: string): Promise<void> {
  await withLock(`timer:${id}`, async () => {
    const t = await prisma.timerPost.findUnique({ where: { id } });
    if (!t || t.status !== "running") return;
    await prisma.timerPost.update({ where: { id }, data: { status: "stopped" } });
    if (!t.messageId) return;
    const channel = await channelOf(client, t.channelId);
    await channel?.messages.delete(t.messageId).catch(() => null);
  });
}

// A timer that ends before the next minute tick gets its own exact wake-up,
// so "time's up" lands on time instead of up to a minute late.
const armed = new Map<string, NodeJS.Timeout>();
function armTimer(client: Client, t: Pick<TimerPost, "id" | "endsAt">) {
  const wait = t.endsAt.getTime() - Date.now();
  if (wait > 70_000) return;
  clearTimeout(armed.get(t.id));
  armed.set(
    t.id,
    setTimeout(() => {
      armed.delete(t.id);
      finishTimer(client, t.id).catch(() => null);
    }, Math.max(0, wait)),
  );
}

export function startTimerPostsJob(client: Client) {
  cron.schedule("* * * * *", async () => {
    try {
      const now = Date.now();
      const due = await prisma.timerPost.findMany({ where: { status: "running", endsAt: { lte: new Date(now) } }, select: { id: true, guildId: true }, take: 50 });
      for (const t of due) await finishTimer(client, t.id).catch((e) => logError("bot", e, t.guildId));

      const running = await prisma.timerPost.findMany({ where: { status: "running", messageId: { not: null }, endsAt: { gt: new Date(now) } }, take: 300 });
      for (const t of running) {
        armTimer(client, t);
        if (!t.bigClock) continue;
        if (payload(t, now).clock === t.lastClock) continue;
        await refreshTimer(client, t.id).catch((e) => logError("bot", e, t.guildId));
      }
    } catch (err) {
      logError("bot", err);
    }
  });
}
