import { Router } from "express";
import { prisma } from "@spartacus/db";
import { RAID_ALERT_DEFAULTS, cleanAlertRows, cleanRaidAlerts, type RaidAlertSettings } from "@spartacus/shared";
import { requireAuth } from "../middleware/requireAuth";
import { requireGuildPermission } from "../middleware/requireGuildPermission";
import { getBotClient } from "../lib/botClient";
import { deleteChannelMessage } from "../lib/discordRest";

// Alert Buttons (was Raid Alerts) settings. Saving never posts; "post" does.
const router = Router();
const P = "/guilds/:guildId/raid-alerts";

async function view(guildId: string, panelError: string | null = null) {
  const row = await prisma.raidAlertConfig.findUnique({ where: { guildId } });
  const settings: RaidAlertSettings = row ? cleanRaidAlerts(row as unknown as Record<string, unknown>) : { ...RAID_ALERT_DEFAULTS, rows: cleanAlertRows([]) };
  const recent = await prisma.raidAlert.count({ where: { guildId, createdAt: { gte: new Date(Date.now() - 7 * 86400_000) } } });
  return { settings, posted: !!row?.panelMessageId, panelError, recent };
}

router.get(P, requireAuth, requireGuildPermission, async (req, res) => {
  res.json(await view(req.params.guildId));
});

router.put(P, requireAuth, requireGuildPermission, async (req, res) => {
  const guildId = req.params.guildId;
  const body = (req.body ?? {}) as Record<string, unknown>;
  const s = cleanRaidAlerts({ ...body, rows: Array.isArray(body.rows) ? body.rows : [], presets: Array.isArray(body.presets) ? body.presets : undefined });
  const before = await prisma.raidAlertConfig.findUnique({ where: { guildId } });
  const moved = (before?.panelChannelId ?? null) !== s.panelChannelId;
  if (moved && before?.panelChannelId && before.panelMessageId) await deleteChannelMessage(before.panelChannelId, before.panelMessageId).catch(() => null);
  const { rows, presets, ...rest } = s;
  // The old single-row columns follow row 1, so older readers still see a working setup.
  const first = rows[0];
  const data = {
    ...rest,
    groups: rows as unknown as object[],
    presets: presets as unknown as object[],
    roleId: first.roleId,
    alertChannelId: first.alertChannelId,
    buttonColor: first.color,
    cooldownSeconds: first.cooldownSeconds,
    undo: first.undo,
    onMyWay: first.onMyWay,
    ...(moved ? { panelMessageId: null } : {}),
  };
  await prisma.raidAlertConfig.upsert({ where: { guildId }, create: { guildId, ...data }, update: data });
  res.json(await view(guildId));
});

// Posts the panel, or updates the posted one in place.
router.post(`${P}/post`, requireAuth, requireGuildPermission, async (req, res) => {
  const guildId = req.params.guildId;
  const client = getBotClient();
  if (!client) return res.status(503).json({ error: "The bot is restarting. Try again in a minute." });
  const { syncRaidAlertPanel } = await import("@spartacus/bot");
  const panelError = await syncRaidAlertPanel(client, guildId).catch((e: Error) => e.message);
  res.json(await view(guildId, panelError));
});

export default router;
