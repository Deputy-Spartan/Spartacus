import { Router } from "express";
import { prisma } from "@spartacus/db";
import { cleanRobRun, type RobRunSettings } from "@spartacus/shared";
import { requireAuth } from "../middleware/requireAuth";
import { requireGuildPermission } from "../middleware/requireGuildPermission";
import { getBotClient } from "../lib/botClient";
import { deleteChannelMessage } from "../lib/discordRest";

// ROB RUN Intel settings. Saving never posts; post / players do.
const router = Router();
const P = "/guilds/:guildId/rob-run";

async function view(guildId: string, panelError: string | null = null) {
  const row = await prisma.robRunConfig.findUnique({ where: { guildId } });
  const settings: RobRunSettings = cleanRobRun((row ?? {}) as unknown as Record<string, unknown>);
  // Live numbers for the preview. MetaForge being slow never blocks the page.
  const bot = await import("@spartacus/bot").catch(() => null);
  const quick = <T>(p: Promise<T> | undefined) => Promise.race([p ?? Promise.resolve(null), new Promise<null>((ok) => setTimeout(() => ok(null), 4000))]).catch(() => null);
  const [players, heists] = await Promise.all([quick(bot?.robRunPlayers()), quick(bot?.robRunHeists())]);
  const top = (heists ?? [])
    .slice()
    .sort((a, b) => (b.potential ?? 0) - (a.potential ?? 0))
    .slice(0, 40)
    .map((h) => ({ name: h.name, slug: h.slug, potential: h.potential ?? null, gear: (h.gear ?? []).map((g) => ({ name: g.name, why: g.why ?? null })), cameras: h.security?.cameras ?? 0, alarms: h.security?.alarms ?? 0, usb: h.usb ?? 0, best: h.bestFind?.name ?? null }));
  return { settings, posted: !!row?.boardMessageId, panelError, players: players ?? null, heists: top };
}

router.get(P, requireAuth, requireGuildPermission, async (req, res) => {
  res.json(await view(req.params.guildId));
});

router.put(P, requireAuth, requireGuildPermission, async (req, res) => {
  const guildId = req.params.guildId;
  const s = cleanRobRun((req.body ?? {}) as Record<string, unknown>);
  const before = await prisma.robRunConfig.findUnique({ where: { guildId } });
  const moved = (before?.boardChannelId ?? null) !== s.boardChannelId;
  if (moved && before?.boardChannelId && before.boardMessageId) await deleteChannelMessage(before.boardChannelId, before.boardMessageId).catch(() => null);
  const data = { ...s, ...(moved ? { boardMessageId: null } : {}) };
  await prisma.robRunConfig.upsert({ where: { guildId }, create: { guildId, ...data }, update: data });
  res.json(await view(guildId));
});

// Posts the server board, or updates it now.
router.post(`${P}/post`, requireAuth, requireGuildPermission, async (req, res) => {
  const guildId = req.params.guildId;
  const client = getBotClient();
  if (!client) return res.status(503).json({ error: "The bot is restarting. Try again in a minute." });
  const { syncRobRunBoard } = await import("@spartacus/bot");
  const panelError = await syncRobRunBoard(client, guildId, true).catch((e: Error) => e.message);
  res.json(await view(guildId, panelError));
});

// Renames the players channel now, or makes one first (?make=1).
router.post(`${P}/players`, requireAuth, requireGuildPermission, async (req, res) => {
  const guildId = req.params.guildId;
  const client = getBotClient();
  if (!client) return res.status(503).json({ error: "The bot is restarting. Try again in a minute." });
  const bot = await import("@spartacus/bot");
  const panelError = req.query.make === "1" ? await bot.createPlayersChannel(client, guildId).catch((e: Error) => e.message) : await bot.syncPlayersChannel(client, guildId).catch((e: Error) => e.message);
  res.json(await view(guildId, panelError));
});

export default router;
