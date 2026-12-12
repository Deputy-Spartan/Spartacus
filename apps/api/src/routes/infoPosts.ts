import { Router } from "express";
import { prisma } from "@spartacus/db";
import { INFO_POSTS_MAX, cleanGameIntel, cleanInfoPost } from "@spartacus/shared";
import { requireAuth } from "../middleware/requireAuth";
import { requireGuildPermission } from "../middleware/requireGuildPermission";
import { getBotClient } from "../lib/botClient";
import { getGuildChannels } from "../lib/discordRest";

// Info Board (Posts & Stats › Info Board). Saving posts the board, or updates
// the posted one. People with a picked role update the words from Discord.
const router = Router();
const P = "/guilds/:guildId/info-posts";

const list = async (guildId: string) => ({ posts: await prisma.infoPost.findMany({ where: { guildId }, orderBy: { createdAt: "asc" }, take: INFO_POSTS_MAX }) });

router.get(P, requireAuth, requireGuildPermission, async (req, res) => {
  res.json(await list(req.params.guildId));
});

// New (no id) or changed (id): saved, then posted or the post is edited.
router.put(`${P}/:id?`, requireAuth, requireGuildPermission, async (req, res) => {
  const { guildId, id } = req.params;
  const input = cleanInfoPost((req.body ?? {}) as Record<string, unknown>);
  if (typeof input === "string") return res.status(400).json({ error: input });
  const client = getBotClient();
  if (!client) return res.status(503).json({ error: "The bot is restarting. Try again in a minute." });
  const channels = await getGuildChannels(guildId);
  if (!channels.some((c) => c.id === input.channelId)) return res.status(400).json({ error: "That channel isn't in this server." });
  const { syncInfoPost, removeInfoPost, clanServerStart } = await import("@spartacus/bot");
  // A timer that follows the ROB RUN clan server starts from when it opened.
  let timerClanId: number | null = null;
  if (input.timer.followClan) {
    const cfg = await prisma.gameIntelConfig.findUnique({ where: { guildId } });
    const srv = await clanServerStart(cleanGameIntel((cfg ?? {}) as unknown as Record<string, unknown>).clanServer).catch(() => null);
    if (!srv) return res.status(400).json({ error: "Pick your clan server first (Game Tools › ROB RUN), or MetaForge didn't answer. Try again in a minute." });
    input.timer.at = new Date(srv.startTs).toISOString();
    timerClanId = srv.id;
  }
  const data = { ...input, fields: input.fields as unknown as object, editRoleIds: input.editRoleIds as unknown as object, timer: input.timer as unknown as object, timerClanId, lastClock: null, updatedAt: new Date() };

  let rowId = id;
  if (id) {
    const old = await prisma.infoPost.findFirst({ where: { id, guildId } });
    if (!old) return res.status(404).json({ error: "That post is gone." });
    // Moved to another channel: take the old post down and post again.
    if (old.channelId !== input.channelId) {
      await removeInfoPost(client, id).catch(() => null);
      await prisma.infoPost.update({ where: { id }, data: { messageId: null } });
    }
    await prisma.infoPost.update({ where: { id }, data });
  } else {
    if ((await prisma.infoPost.count({ where: { guildId } })) >= INFO_POSTS_MAX) return res.status(400).json({ error: `You can have ${INFO_POSTS_MAX} info posts. Delete one first.` });
    rowId = (await prisma.infoPost.create({ data: { guildId, ...data } })).id;
  }
  const error = await syncInfoPost(client, rowId!).catch((e: Error) => e.message);
  res.json({ ...(await list(guildId)), error });
});

// Delete: the Discord post is taken down too.
router.delete(`${P}/:id`, requireAuth, requireGuildPermission, async (req, res) => {
  const { guildId, id } = req.params;
  const row = await prisma.infoPost.findFirst({ where: { id, guildId } });
  if (row) {
    const client = getBotClient();
    if (client) {
      const { removeInfoPost } = await import("@spartacus/bot");
      await removeInfoPost(client, id).catch(() => null);
    }
    await prisma.infoPost.delete({ where: { id } });
  }
  res.json(await list(guildId));
});

export default router;
