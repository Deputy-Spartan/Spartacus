import { Router } from "express";
import { prisma } from "@spartacus/db";
import { ALERT_PANELS_MAX, RAID_ALERT_DEFAULTS, cleanAlertRow, cleanAlertRows, cleanRaidAlerts, defaultAlertPresets, type RaidAlertSettings } from "@spartacus/shared";
import { requireAuth } from "../middleware/requireAuth";
import { requireGuildPermission } from "../middleware/requireGuildPermission";
import { getBotClient } from "../lib/botClient";
import { deleteChannelMessage } from "../lib/discordRest";

// Alert Buttons (was Raid Alerts). A server can have several panels; each is
// one RaidAlertConfig row. ?panel=<id> picks one (none = the first). Saving
// never posts; "post" does. Presets are shared by all panels.
const router = Router();
const P = "/guilds/:guildId/raid-alerts";

const panelParam = (q: unknown) => (typeof q === "string" && /^[a-z0-9]{10,40}$/i.test(q) ? q : null);
const findPanel = (guildId: string, id: string | null) =>
  id ? prisma.raidAlertConfig.findFirst({ where: { id, guildId } }) : prisma.raidAlertConfig.findFirst({ where: { guildId }, orderBy: { createdAt: "asc" } });

async function presetsOf(guildId: string) {
  const row = await prisma.alertButtonPresetList.findUnique({ where: { guildId } });
  return cleanRaidAlerts({ presets: row?.presets ?? null }).presets;
}

async function view(guildId: string, panelId: string | null, panelError: string | null = null) {
  const [row, panels, presets, recent] = await Promise.all([
    findPanel(guildId, panelId),
    prisma.raidAlertConfig.findMany({ where: { guildId }, orderBy: { createdAt: "asc" }, select: { id: true, name: true, panelMessageId: true } }),
    presetsOf(guildId),
    prisma.raidAlert.count({ where: { guildId, createdAt: { gte: new Date(Date.now() - 7 * 86400_000) } } }),
  ]);
  const settings: RaidAlertSettings = row ? { ...cleanRaidAlerts(row as unknown as Record<string, unknown>), presets } : { ...RAID_ALERT_DEFAULTS, rows: cleanAlertRows([]), presets };
  return {
    settings,
    panelId: row?.id ?? null,
    panels: panels.map((p) => ({ id: p.id, name: p.name, posted: !!p.panelMessageId })),
    posted: !!row?.panelMessageId,
    panelError,
    recent,
  };
}

// The columns a panel saves, from cleaned settings.
function panelData(s: RaidAlertSettings) {
  const { rows } = s;
  const first = rows[0];
  return {
    name: s.name,
    style: s.style,
    panelChannelId: s.panelChannelId,
    panelTitle: s.panelTitle,
    panelText: s.panelText,
    embedColor: s.embedColor,
    savedEmbedId: s.savedEmbedId,
    pressRoleId: s.pressRoleId,
    snooze: s.snooze,
    groups: rows as unknown as object[],
    // The old single-row columns follow row 1.
    roleId: first.roleId,
    alertChannelId: first.alertChannelId,
    buttonColor: first.color,
    cooldownSeconds: first.cooldownSeconds,
    undo: first.undo,
    onMyWay: first.onMyWay,
  };
}

router.get(P, requireAuth, requireGuildPermission, async (req, res) => {
  res.json(await view(req.params.guildId, panelParam(req.query.panel)));
});

// Saves one panel (made if the server has none yet) and the shared presets.
router.put(P, requireAuth, requireGuildPermission, async (req, res) => {
  const guildId = req.params.guildId;
  const body = (req.body ?? {}) as Record<string, unknown>;
  const s = cleanRaidAlerts({ ...body, rows: Array.isArray(body.rows) ? body.rows : [], presets: Array.isArray(body.presets) ? body.presets : undefined });
  if (Array.isArray(body.presets)) {
    const presets = s.presets as unknown as object[];
    await prisma.alertButtonPresetList.upsert({ where: { guildId }, create: { guildId, presets }, update: { presets } });
  }
  const before = await findPanel(guildId, panelParam(req.query.panel));
  if (!before && panelParam(req.query.panel)) return res.status(404).json({ error: "That panel was deleted." });
  const data = panelData(s);
  if (!before) {
    const made = await prisma.raidAlertConfig.create({ data: { guildId, ...data } });
    return res.json(await view(guildId, made.id));
  }
  const moved = (before.panelChannelId ?? null) !== s.panelChannelId;
  if (moved && before.panelChannelId && before.panelMessageId) await deleteChannelMessage(before.panelChannelId, before.panelMessageId).catch(() => null);
  await prisma.raidAlertConfig.update({ where: { id: before.id }, data: { ...data, ...(moved ? { panelMessageId: null } : {}) } });
  res.json(await view(guildId, before.id));
});

// A new panel, starting with one row from the first preset.
router.post(`${P}/panels`, requireAuth, requireGuildPermission, async (req, res) => {
  const guildId = req.params.guildId;
  const count = await prisma.raidAlertConfig.count({ where: { guildId } });
  if (count >= ALERT_PANELS_MAX) return res.status(400).json({ error: `That's the most: ${ALERT_PANELS_MAX} panels.` });
  const presets = await presetsOf(guildId);
  const name = typeof req.body?.name === "string" && req.body.name.trim() ? req.body.name.trim().slice(0, 60) : `Panel ${count + 1}`;
  const firstRow = cleanAlertRow(presets[0] ?? defaultAlertPresets()[0]);
  const s = cleanRaidAlerts({ ...RAID_ALERT_DEFAULTS, name, rows: [firstRow] });
  const made = await prisma.raidAlertConfig.create({ data: { guildId, ...panelData(s) } });
  res.json(await view(guildId, made.id));
});

// Deletes a panel and its message in Discord.
router.delete(`${P}/panels/:panelId`, requireAuth, requireGuildPermission, async (req, res) => {
  const guildId = req.params.guildId;
  const panel = await findPanel(guildId, panelParam(req.params.panelId));
  if (!panel) return res.status(404).json({ error: "That panel was already deleted." });
  if (panel.panelChannelId && panel.panelMessageId) await deleteChannelMessage(panel.panelChannelId, panel.panelMessageId).catch(() => null);
  await prisma.raidAlertConfig.delete({ where: { id: panel.id } });
  res.json(await view(guildId, null));
});

// Posts the panel, or updates the posted one in place.
router.post(`${P}/post`, requireAuth, requireGuildPermission, async (req, res) => {
  const guildId = req.params.guildId;
  const client = getBotClient();
  if (!client) return res.status(503).json({ error: "The bot is restarting. Try again in a minute." });
  const panel = await findPanel(guildId, panelParam(req.query.panel));
  if (!panel) return res.json(await view(guildId, null, "Set the panel up first."));
  const { syncRaidAlertPanel } = await import("@spartacus/bot");
  const panelError = await syncRaidAlertPanel(client, guildId, panel.id).catch((e: Error) => e.message);
  res.json(await view(guildId, panel.id, panelError));
});

export default router;
