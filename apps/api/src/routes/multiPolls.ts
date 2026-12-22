import { Router } from "express";
import { Prisma, prisma } from "@spartacus/db";
import { MP_MAX, cleanMpInput } from "@spartacus/shared";
import { requireAuth } from "../middleware/requireAuth";
import { requireGuildPermission } from "../middleware/requireGuildPermission";
import { getBotClient } from "../lib/botClient";
import { getGuildChannels } from "../lib/discordRest";

// Posts & Stats › Multi-part Polls. Posting saves it and the bot posts it;
// closing, results and removed votes edit the same message.
const router = Router();
const P = "/guilds/:guildId/multi-polls";

async function list(guildId: string) {
  const rows = await prisma.multiPoll.findMany({
    where: { guildId },
    orderBy: { createdAt: "desc" },
    take: MP_MAX,
    include: { votes: { orderBy: { updatedAt: "desc" } } },
  });
  return {
    polls: rows.map((p) => ({ ...p, votes: p.votes.map((v) => ({ id: v.id, userId: v.userId, name: v.name, answers: v.answers, at: v.updatedAt })) })),
  };
}

async function sync(id: string): Promise<string | null> {
  const client = getBotClient();
  if (!client) return "The bot is restarting, so Discord wasn't updated yet. Try again in a minute.";
  const { syncMultiPoll } = await import("@spartacus/bot");
  return syncMultiPoll(client, id).catch((e: Error) => e.message);
}

router.get(P, requireAuth, requireGuildPermission, async (req, res) => {
  res.json(await list(req.params.guildId));
});

router.post(P, requireAuth, requireGuildPermission, async (req, res) => {
  const guildId = req.params.guildId;
  const input = cleanMpInput((req.body ?? {}) as Record<string, unknown>);
  if (typeof input === "string") return res.status(400).json({ error: input });
  if (!getBotClient()) return res.status(503).json({ error: "The bot is restarting. Try again in a minute." });
  const channels = await getGuildChannels(guildId);
  if (!channels.some((c) => c.id === input.channelId)) return res.status(400).json({ error: "That channel isn't in this server." });
  const count = await prisma.multiPoll.count({ where: { guildId } });
  if (count >= MP_MAX) return res.status(400).json({ error: `You have ${MP_MAX} multi-part polls. Delete an old one first.` });

  const { closeHours, parts, pingRoleIds, ...rest } = input;
  const row = await prisma.multiPoll.create({
    data: {
      guildId,
      ...rest,
      parts: parts as unknown as Prisma.InputJsonValue,
      pingRoleIds,
      closesAt: closeHours ? new Date(Date.now() + closeHours * 3_600_000) : null,
    },
  });
  const error = await sync(row.id);
  if (error) {
    await prisma.multiPoll.delete({ where: { id: row.id } }).catch(() => null);
    return res.status(502).json({ error });
  }
  res.status(201).json({ ...(await list(guildId)), id: row.id });
});

// Close / reopen, results, names, changing votes. An empty change just brings the message up to date.
router.patch(`${P}/:id`, requireAuth, requireGuildPermission, async (req, res) => {
  const { guildId, id } = req.params;
  const b = (req.body ?? {}) as Record<string, unknown>;
  const p = await prisma.multiPoll.findFirst({ where: { id, guildId } });
  if (!p) return res.status(404).json({ error: "That poll is gone." });
  const data: { open?: boolean; change?: boolean; names?: boolean; results?: string; closesAt?: null } = {};
  for (const k of ["open", "change", "names"] as const) if (typeof b[k] === "boolean") data[k] = b[k] as boolean;
  if (b.results === "live" || b.results === "closed" || b.results === "staff") data.results = b.results;
  // Reopening by hand clears the close time, so it doesn't shut again straight away.
  if (data.open === true && p.closesAt && p.closesAt <= new Date()) data.closesAt = null;
  await prisma.multiPoll.update({ where: { id }, data });
  const error = await sync(id);
  res.json({ ...(await list(guildId)), ...(error ? { warning: error } : {}) });
});

// Take one person's vote off (the results update).
router.delete(`${P}/:id/votes/:voteId`, requireAuth, requireGuildPermission, async (req, res) => {
  const { guildId, id, voteId } = req.params;
  const p = await prisma.multiPoll.findFirst({ where: { id, guildId } });
  if (!p) return res.status(404).json({ error: "That poll is gone." });
  await prisma.multiPollVote.deleteMany({ where: { id: voteId, pollId: id } });
  const error = await sync(id);
  res.json({ ...(await list(guildId)), ...(error ? { warning: error } : {}) });
});

// Delete it: its message in Discord, its votes, and the row.
router.delete(`${P}/:id`, requireAuth, requireGuildPermission, async (req, res) => {
  const { guildId, id } = req.params;
  const p = await prisma.multiPoll.findFirst({ where: { id, guildId } });
  if (!p) return res.json(await list(guildId));
  const client = getBotClient();
  if (client) {
    const { removeMultiPoll } = await import("@spartacus/bot");
    await removeMultiPoll(client, id).catch(() => null);
  }
  await prisma.multiPoll.delete({ where: { id } }).catch(() => null);
  res.json(await list(guildId));
});

export default router;