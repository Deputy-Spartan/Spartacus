import { Router } from "express";
import { prisma } from "@spartacus/db";
import { WIP_MAX, WIP_TOP, cleanWipInput, wipRoot } from "@spartacus/shared";
import { requireAuth } from "../middleware/requireAuth";
import { requireGuildPermission } from "../middleware/requireGuildPermission";
import { getBotClient } from "../lib/botClient";
import { getGuildChannels } from "../lib/discordRest";

// Posts & Stats › Write-in Polls. Posting saves it and the bot posts it; every
// change (close, hide results, merge answers, a removed answer) edits the same message.
const router = Router();
const P = "/guilds/:guildId/write-in-polls";

async function list(guildId: string) {
  const rows = await prisma.writeInPoll.findMany({
    where: { guildId },
    orderBy: { createdAt: "desc" },
    take: WIP_MAX,
    include: { votes: { orderBy: { createdAt: "asc" } } },
  });
  return {
    polls: rows.map((p) => ({
      ...p,
      merges: p.merges && typeof p.merges === "object" && !Array.isArray(p.merges) ? p.merges : {},
      votes: p.votes.map((v) => ({ id: v.id, userId: v.userId, name: v.name, key: v.key, label: v.label, zone: v.zone, at: v.updatedAt })),
    })),
  };
}

async function sync(id: string): Promise<string | null> {
  const client = getBotClient();
  if (!client) return "The bot is restarting, so Discord wasn't updated yet. Try again in a minute.";
  const { syncWriteInPoll } = await import("@spartacus/bot");
  return syncWriteInPoll(client, id).catch((e: Error) => e.message);
}

router.get(P, requireAuth, requireGuildPermission, async (req, res) => {
  res.json(await list(req.params.guildId));
});

router.post(P, requireAuth, requireGuildPermission, async (req, res) => {
  const guildId = req.params.guildId;
  const input = cleanWipInput((req.body ?? {}) as Record<string, unknown>);
  if (typeof input === "string") return res.status(400).json({ error: input });
  if (!getBotClient()) return res.status(503).json({ error: "The bot is restarting. Try again in a minute." });
  const channels = await getGuildChannels(guildId);
  if (!channels.some((c) => c.id === input.channelId)) return res.status(400).json({ error: "That channel isn't in this server." });
  const count = await prisma.writeInPoll.count({ where: { guildId } });
  if (count >= WIP_MAX) return res.status(400).json({ error: `You have ${WIP_MAX} write-in polls. Delete an old one first.` });

  const row = await prisma.writeInPoll.create({ data: { guildId, ...input, pingRoleIds: input.pingRoleIds } });
  const error = await sync(row.id);
  if (error) {
    await prisma.writeInPoll.delete({ where: { id: row.id } }).catch(() => null);
    return res.status(502).json({ error });
  }
  res.status(201).json({ ...(await list(guildId)), id: row.id });
});

// Close / reopen, hide / show results, live updates, names, how many shown.
router.patch(`${P}/:id`, requireAuth, requireGuildPermission, async (req, res) => {
  const { guildId, id } = req.params;
  const b = (req.body ?? {}) as Record<string, unknown>;
  const p = await prisma.writeInPoll.findFirst({ where: { id, guildId } });
  if (!p) return res.status(404).json({ error: "That poll is gone." });
  // An empty change just brings the message up to date (Update now).
  const data: { open?: boolean; hideResults?: boolean; live?: boolean; names?: boolean; top?: number } = {};
  for (const k of ["open", "hideResults", "live", "names"] as const) if (typeof b[k] === "boolean") data[k] = b[k] as boolean;
  if (WIP_TOP.includes(Number(b.top) as (typeof WIP_TOP)[number])) data.top = Number(b.top);
  await prisma.writeInPoll.update({ where: { id }, data });
  const error = await sync(id);
  res.json({ ...(await list(guildId)), ...(error ? { warning: error } : {}) });
});

// Merge answers that mean the same thing: their votes add together under the first one.
router.post(`${P}/:id/merge`, requireAuth, requireGuildPermission, async (req, res) => {
  const { guildId, id } = req.params;
  const p = await prisma.writeInPoll.findFirst({ where: { id, guildId } });
  if (!p) return res.status(404).json({ error: "That poll is gone." });
  const merges = { ...((p.merges && typeof p.merges === "object" && !Array.isArray(p.merges) ? p.merges : {}) as Record<string, string>) };
  const keys = (Array.isArray(req.body?.keys) ? (req.body.keys as unknown[]) : []).map(String).map((k) => wipRoot(k, merges));
  const unique = keys.filter((k, i) => k && keys.indexOf(k) === i).slice(0, 25);
  if (unique.length < 2) return res.status(400).json({ error: "Pick at least two different answers to merge." });
  const [into, ...rest] = unique;
  for (const k of rest) merges[k] = into;
  await prisma.writeInPoll.update({ where: { id }, data: { merges } });
  const error = await sync(id);
  res.json({ ...(await list(guildId)), ...(error ? { warning: error } : {}) });
});

// Undo every merge.
router.delete(`${P}/:id/merge`, requireAuth, requireGuildPermission, async (req, res) => {
  const { guildId, id } = req.params;
  const p = await prisma.writeInPoll.findFirst({ where: { id, guildId } });
  if (!p) return res.status(404).json({ error: "That poll is gone." });
  await prisma.writeInPoll.update({ where: { id }, data: { merges: {} } });
  const error = await sync(id);
  res.json({ ...(await list(guildId)), ...(error ? { warning: error } : {}) });
});

// Take one answer off (the results update).
router.delete(`${P}/:id/votes/:voteId`, requireAuth, requireGuildPermission, async (req, res) => {
  const { guildId, id, voteId } = req.params;
  const p = await prisma.writeInPoll.findFirst({ where: { id, guildId } });
  if (!p) return res.status(404).json({ error: "That poll is gone." });
  await prisma.writeInVote.deleteMany({ where: { id: voteId, pollId: id } });
  const error = await sync(id);
  res.json({ ...(await list(guildId)), ...(error ? { warning: error } : {}) });
});

// Delete it: its message in Discord, its answers, and the row.
router.delete(`${P}/:id`, requireAuth, requireGuildPermission, async (req, res) => {
  const { guildId, id } = req.params;
  const p = await prisma.writeInPoll.findFirst({ where: { id, guildId } });
  if (!p) return res.json(await list(guildId));
  const client = getBotClient();
  if (client) {
    const { removeWriteInPoll } = await import("@spartacus/bot");
    await removeWriteInPoll(client, id).catch(() => null);
  }
  await prisma.writeInPoll.delete({ where: { id } }).catch(() => null);
  res.json(await list(guildId));
});

export default router;
