import { Router } from "express";
import { prisma } from "@spartacus/db";
import { QN_MAX_OPEN, cleanQnInput } from "@spartacus/shared";
import { requireAuth } from "../middleware/requireAuth";
import { requireGuildPermission } from "../middleware/requireGuildPermission";
import { getBotClient } from "../lib/botClient";
import { getGuildChannels } from "../lib/discordRest";

// Posts & Stats › Questionnaires. Posting saves it and the bot posts it; every
// change (show / hide, lock, stop, a removed answer) edits the same messages.
const router = Router();
const P = "/guilds/:guildId/questionnaires";

async function list(guildId: string) {
  const rows = await prisma.questionnaire.findMany({
    where: { guildId },
    orderBy: { createdAt: "desc" },
    take: QN_MAX_OPEN,
    include: { answers: { orderBy: { createdAt: "asc" } } },
  });
  return {
    questionnaires: rows.map((q) => ({
      ...q,
      answers: q.answers.map((a) => ({ id: a.id, userId: a.userId, name: a.name, texts: Array.isArray(a.texts) ? a.texts : [], edited: a.edited, at: a.updatedAt })),
    })),
  };
}

async function sync(id: string): Promise<string | null> {
  const client = getBotClient();
  if (!client) return "The bot is restarting, so Discord wasn't updated yet. Try again in a minute.";
  const { syncQuestionnaire } = await import("@spartacus/bot");
  return syncQuestionnaire(client, id).catch((e: Error) => e.message);
}

router.get(P, requireAuth, requireGuildPermission, async (req, res) => {
  res.json(await list(req.params.guildId));
});

router.post(P, requireAuth, requireGuildPermission, async (req, res) => {
  const guildId = req.params.guildId;
  const input = cleanQnInput((req.body ?? {}) as Record<string, unknown>);
  if (typeof input === "string") return res.status(400).json({ error: input });
  if (!getBotClient()) return res.status(503).json({ error: "The bot is restarting. Try again in a minute." });
  const channels = await getGuildChannels(guildId);
  if (!channels.some((c) => c.id === input.channelId)) return res.status(400).json({ error: "That channel isn't in this server." });
  if (input.staffChannelId && !channels.some((c) => c.id === input.staffChannelId)) return res.status(400).json({ error: "The staff channel isn't in this server." });
  const count = await prisma.questionnaire.count({ where: { guildId } });
  if (count >= QN_MAX_OPEN) return res.status(400).json({ error: `You have ${QN_MAX_OPEN} questionnaires. Delete an old one first.` });

  const row = await prisma.questionnaire.create({ data: { guildId, ...input, questions: input.questions as unknown as object[], pingRoleIds: input.pingRoleIds } });
  const error = await sync(row.id);
  if (error) {
    const { removeQuestionnaire } = await import("@spartacus/bot");
    const client = getBotClient();
    if (client) await removeQuestionnaire(client, row.id).catch(() => null);
    await prisma.questionnaire.delete({ where: { id: row.id } }).catch(() => null);
    return res.status(502).json({ error });
  }
  res.status(201).json({ ...(await list(guildId)), id: row.id });
});

// Show / hide answers, lock / unlock, stop / restart taking answers.
router.patch(`${P}/:id`, requireAuth, requireGuildPermission, async (req, res) => {
  const { guildId, id } = req.params;
  const b = (req.body ?? {}) as Record<string, unknown>;
  const q = await prisma.questionnaire.findFirst({ where: { id, guildId } });
  if (!q) return res.status(404).json({ error: "That questionnaire is gone." });
  // An empty change just brings the messages up to date (Update now).
  const data: { show?: string; locked?: boolean; open?: boolean; live?: boolean } = {};
  if (b.show === "everyone" || b.show === "hidden") data.show = b.show;
  if (typeof b.locked === "boolean") data.locked = b.locked;
  if (typeof b.open === "boolean") data.open = b.open;
  if (typeof b.live === "boolean") data.live = b.live;
  await prisma.questionnaire.update({ where: { id }, data });
  const error = await sync(id);
  res.json({ ...(await list(guildId)), ...(error ? { warning: error } : {}) });
});

// Take one answer off (the embeds update).
router.delete(`${P}/:id/answers/:answerId`, requireAuth, requireGuildPermission, async (req, res) => {
  const { guildId, id, answerId } = req.params;
  const q = await prisma.questionnaire.findFirst({ where: { id, guildId } });
  if (!q) return res.status(404).json({ error: "That questionnaire is gone." });
  await prisma.questionnaireAnswer.deleteMany({ where: { id: answerId, questionnaireId: id } });
  const error = await sync(id);
  res.json({ ...(await list(guildId)), ...(error ? { warning: error } : {}) });
});

// Delete it: its messages in Discord, its answers, and the row.
router.delete(`${P}/:id`, requireAuth, requireGuildPermission, async (req, res) => {
  const { guildId, id } = req.params;
  const q = await prisma.questionnaire.findFirst({ where: { id, guildId } });
  if (!q) return res.json(await list(guildId));
  const client = getBotClient();
  if (client) {
    const { removeQuestionnaire } = await import("@spartacus/bot");
    await removeQuestionnaire(client, id).catch(() => null);
  }
  await prisma.questionnaire.delete({ where: { id } }).catch(() => null);
  res.json(await list(guildId));
});

export default router;
