import { Router } from "express";
import { prisma } from "@spartacus/db";
import { TIMER_MAX_MINUTES, TIMER_MAX_RUNNING, cleanGameIntel, cleanTimerInput } from "@spartacus/shared";
import { requireAuth } from "../middleware/requireAuth";
import { requireGuildPermission } from "../middleware/requireGuildPermission";
import { getBotClient } from "../lib/botClient";
import { getGuildChannels } from "../lib/discordRest";

// Posts & Stats › Timers. Posting saves the timer and the bot posts it;
// the bot's minute job keeps the clock fresh and posts "time's up".
const router = Router();
const P = "/guilds/:guildId/timers";

async function list(guildId: string) {
  const rows = await prisma.timerPost.findMany({ where: { guildId }, orderBy: { createdAt: "desc" }, take: 30 });
  const running = rows.filter((r) => r.status === "running").sort((a, b) => a.endsAt.getTime() - b.endsAt.getTime());
  const finished = rows.filter((r) => r.status !== "running").slice(0, 10);
  return { timers: [...running, ...finished] };
}

router.get(P, requireAuth, requireGuildPermission, async (req, res) => {
  res.json(await list(req.params.guildId));
});

router.post(P, requireAuth, requireGuildPermission, async (req, res) => {
  const guildId = req.params.guildId;
  const input = cleanTimerInput((req.body ?? {}) as Record<string, unknown>);
  if (typeof input === "string") return res.status(400).json({ error: input });
  const client = getBotClient();
  if (!client) return res.status(503).json({ error: "The bot is restarting. Try again in a minute." });
  const channels = await getGuildChannels(guildId);
  if (!channels.some((c) => c.id === input.channelId)) return res.status(400).json({ error: "That channel isn't in this server." });
  const running = await prisma.timerPost.count({ where: { guildId, status: "running" } });
  if (running >= TIMER_MAX_RUNNING) return res.status(400).json({ error: `You already have ${TIMER_MAX_RUNNING} timers running. Stop one first.` });

  // Following the ROB RUN clan server: start from when it opened.
  let clanServerId: number | null = null;
  if (input.followClan) {
    const cfg = await prisma.gameIntelConfig.findUnique({ where: { guildId } });
    const { clanServerStart } = await import("@spartacus/bot");
    const srv = await clanServerStart(cleanGameIntel((cfg ?? {}) as unknown as Record<string, unknown>).clanServer).catch(() => null);
    if (!srv) return res.status(400).json({ error: "Pick your clan server first (Game Tools › ROB RUN), or MetaForge didn't answer. Try again in a minute." });
    input.startsAt = new Date(srv.startTs).toISOString();
    clanServerId = srv.id;
  }

  const row = await prisma.timerPost.create({ data: { guildId, ...input, clanServerId, channelId: input.channelId!, startsAt: input.startsAt ? new Date(input.startsAt) : null, endsAt: new Date(input.endsAt) } });
  const { postTimer } = await import("@spartacus/bot");
  const error = await postTimer(client, row.id).catch((e: Error) => e.message);
  if (error) {
    await prisma.timerPost.delete({ where: { id: row.id } }).catch(() => null);
    return res.status(502).json({ error });
  }
  res.status(201).json(await list(guildId));
});

// Add (or take away) minutes. The post is edited, so nobody is pinged.
router.post(`${P}/:id/extend`, requireAuth, requireGuildPermission, async (req, res) => {
  const { guildId, id } = req.params;
  const minutes = Math.round(Number((req.body as { minutes?: unknown })?.minutes));
  if (!Number.isFinite(minutes) || minutes === 0 || Math.abs(minutes) > 1440) return res.status(400).json({ error: "Pick how many minutes to add." });
  const t = await prisma.timerPost.findFirst({ where: { id, guildId, status: "running" } });
  if (!t) return res.status(404).json({ error: "That timer isn't running." });
  if (t.mode === "up") return res.status(400).json({ error: "Count-up timers have no end time to change." });
  const endsAt = new Date(t.endsAt.getTime() + minutes * 60_000);
  if (endsAt.getTime() < Date.now() + 30_000) return res.status(400).json({ error: "That would end it in the past." });
  if (endsAt.getTime() > Date.now() + TIMER_MAX_MINUTES * 60_000) return res.status(400).json({ error: "Timers can run for 30 days at most." });
  await prisma.timerPost.update({ where: { id }, data: { endsAt } });
  const client = getBotClient();
  if (client) {
    const { refreshTimer } = await import("@spartacus/bot");
    await refreshTimer(client, id).catch(() => null);
  }
  res.json(await list(guildId));
});

// Stop early: the post is removed and no "time's up" message is sent.
router.post(`${P}/:id/stop`, requireAuth, requireGuildPermission, async (req, res) => {
  const { guildId, id } = req.params;
  const t = await prisma.timerPost.findFirst({ where: { id, guildId } });
  if (!t) return res.status(404).json({ error: "That timer is gone." });
  const client = getBotClient();
  if (client) {
    const { stopTimer } = await import("@spartacus/bot");
    await stopTimer(client, id).catch(() => null);
  } else {
    await prisma.timerPost.update({ where: { id }, data: { status: "stopped" } });
  }
  res.json(await list(guildId));
});

// Take a finished timer off the list (the Discord messages stay).
router.delete(`${P}/:id`, requireAuth, requireGuildPermission, async (req, res) => {
  const { guildId, id } = req.params;
  await prisma.timerPost.deleteMany({ where: { id, guildId, status: { not: "running" } } });
  res.json(await list(guildId));
});

export default router;
