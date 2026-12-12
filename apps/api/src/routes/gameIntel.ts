import { Router } from "express";
import { Prisma, prisma } from "@spartacus/db";
import { cleanGameIntel, type GameIntelSettings } from "@spartacus/shared";
import { requireAuth } from "../middleware/requireAuth";
import { requireGuildPermission } from "../middleware/requireGuildPermission";
import { getBotClient } from "../lib/botClient";
import { deleteChannelMessage } from "../lib/discordRest";

// Game Intel settings. Saving never posts; the post / panel / players calls do.
const router = Router();
const P = "/guilds/:guildId/game-intel";
type Panels = Record<string, { channelId: string; messageId: string } | undefined>;

async function view(guildId: string, panelError: string | null = null) {
  const row = await prisma.gameIntelConfig.findUnique({ where: { guildId } });
  const settings: GameIntelSettings = cleanGameIntel((row ?? {}) as unknown as Record<string, unknown>);
  const panels = (row?.panels ?? {}) as Panels;
  // Live ROB RUN numbers for the preview. MetaForge being slow never blocks the page.
  const bot = await import("@spartacus/bot").catch(() => null);
  const quick = <T>(p: Promise<T> | undefined) => Promise.race([p ?? Promise.resolve(null), new Promise<null>((ok) => setTimeout(() => ok(null), 4000))]).catch(() => null);
  const [players, heists] = await Promise.all([quick(bot?.robRunPlayers()), quick(bot?.robRunHeists())]);
  const top = (heists ?? [])
    .slice()
    .sort((a, b) => (b.potential ?? 0) - (a.potential ?? 0))
    .slice(0, 40)
    .map((h) => ({ name: h.name, slug: h.slug }));
  return {
    settings,
    posted: !!row?.boardMessageId,
    panels: Object.fromEntries(Object.entries(panels).map(([id, x]) => [id, !!x?.messageId])) as Record<string, boolean>,
    panelError,
    players: players ?? null,
    heists: top,
  };
}

router.get(P, requireAuth, requireGuildPermission, async (req, res) => {
  res.json(await view(req.params.guildId));
});

router.put(P, requireAuth, requireGuildPermission, async (req, res) => {
  const guildId = req.params.guildId;
  const s = cleanGameIntel((req.body ?? {}) as Record<string, unknown>);
  const before = await prisma.gameIntelConfig.findUnique({ where: { guildId } });
  const moved = (before?.boardChannelId ?? null) !== s.boardChannelId;
  if (moved && before?.boardChannelId && before.boardMessageId) await deleteChannelMessage(before.boardChannelId, before.boardMessageId).catch(() => null);
  // A panel whose game was turned off, or whose channel changed, is taken down.
  const panels = { ...((before?.panels ?? {}) as Panels) };
  for (const [id, p] of Object.entries(panels)) {
    const g = s.games[id];
    if (p && (!g?.on || g.panelChannelId !== p.channelId)) {
      await deleteChannelMessage(p.channelId, p.messageId).catch(() => null);
      delete panels[id];
    }
  }
  const data = {
    games: s.games as unknown as object,
    panels,
    boardChannelId: s.boardChannelId,
    boardRegion: s.boardRegion,
    boardShow: s.boardShow,
    playersChannelId: s.playersChannelId,
    playersFormat: s.playersFormat,
    alertGear: s.alertGear,
    clanServer: s.clanServer ? (s.clanServer as unknown as Prisma.InputJsonValue) : Prisma.JsonNull,
    serverPings: s.serverPings as unknown as Prisma.InputJsonValue,
    ...(moved ? { boardMessageId: null } : {}),
  };
  await prisma.gameIntelConfig.upsert({ where: { guildId }, create: { guildId, ...data }, update: data });
  res.json(await view(guildId));
});

// Every ROB RUN server in a region, for picking the clan server.
router.get(`${P}/servers`, requireAuth, requireGuildPermission, async (req, res) => {
  const region = req.query.region === "na" ? "na" : "eu";
  const bot = await import("@spartacus/bot").catch(() => null);
  const data = bot ? await Promise.race([bot.robRunServers(region), new Promise<null>((ok) => setTimeout(() => ok(null), 25_000))]).catch(() => null) : null;
  if (!data) return res.json({ region, servers: [], error: "MetaForge didn't answer. Try again in a minute." });
  const servers = data.servers.map((s) => ({ id: s.id, name: s.name, occupancy: s.occupancy, startTs: s.startTs, vet: s.vet })).sort((a, b) => a.name.localeCompare(b.name));
  res.json({ region, servers, error: null });
});

// Posts a game's drop-down panel, or updates it.
router.post(`${P}/panel/:game`, requireAuth, requireGuildPermission, async (req, res) => {
  const guildId = req.params.guildId;
  const client = getBotClient();
  if (!client) return res.status(503).json({ error: "The bot is restarting. Try again in a minute." });
  const { postIntelPanel } = await import("@spartacus/bot");
  const panelError = await postIntelPanel(client, guildId, String(req.params.game)).catch((e: Error) => e.message);
  res.json(await view(guildId, panelError));
});

// Posts the ROB RUN server board, or updates it now.
router.post(`${P}/post`, requireAuth, requireGuildPermission, async (req, res) => {
  const guildId = req.params.guildId;
  const client = getBotClient();
  if (!client) return res.status(503).json({ error: "The bot is restarting. Try again in a minute." });
  const { syncRobRunBoard } = await import("@spartacus/bot");
  const panelError = await syncRobRunBoard(client, guildId, true).catch((e: Error) => e.message);
  res.json(await view(guildId, panelError));
});

// New server pings: a test ping (nobody is pinged), or the 🔔 Notify me post.
router.post(`${P}/server-pings/:what`, requireAuth, requireGuildPermission, async (req, res) => {
  const guildId = req.params.guildId;
  const client = getBotClient();
  if (!client) return res.status(503).json({ error: "The bot is restarting. Try again in a minute." });
  const bot = await import("@spartacus/bot");
  const call = req.params.what === "optin" ? bot.postServerPingOptIn : bot.sendServerPingTest;
  const panelError = await call(client, guildId).catch((e: Error) => e.message);
  res.json(await view(guildId, panelError));
});

// Renames the ROB RUN players channel now, or makes one first (?make=1).
router.post(`${P}/players`, requireAuth, requireGuildPermission, async (req, res) => {
  const guildId = req.params.guildId;
  const client = getBotClient();
  if (!client) return res.status(503).json({ error: "The bot is restarting. Try again in a minute." });
  const bot = await import("@spartacus/bot");
  const panelError = req.query.make === "1" ? await bot.createPlayersChannel(client, guildId).catch((e: Error) => e.message) : await bot.syncPlayersChannel(client, guildId).catch((e: Error) => e.message);
  res.json(await view(guildId, panelError));
});

export default router;
