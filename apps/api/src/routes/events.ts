import { Router } from "express";
import { Prisma, prisma } from "@spartacus/db";
import { sanitizeRsvpOptions } from "@spartacus/shared";
import { requireAuth } from "../middleware/requireAuth";
import { requireGuildPermission } from "../middleware/requireGuildPermission";
import {
  deleteChannelMessage,
  getGuildChannels,
  createGuildScheduledEvent,
  updateGuildScheduledEvent,
  deleteGuildScheduledEvent,
} from "../lib/discordRest";

const NATIVE_EVENT_DURATION_MS = 2 * 60 * 60 * 1000; // Discord requires an end time for EXTERNAL events; the dashboard has no end-time field, so default to a 2h block

async function channelLocation(guildId: string, channelId: string): Promise<string> {
  const channels = await getGuildChannels(guildId).catch(() => []);
  const channel = channels.find((c) => c.id === channelId);
  return channel ? `#${channel.name}` : "Discord";
}

const router = Router();

const VALID_ROLES = new Set(["TANK", "DPS", "HEALER", "ATTENDING", "ABSENT"]);

function sanitizeButtons(input: unknown): Prisma.InputJsonValue {
  if (!Array.isArray(input)) return [];
  return input
    .filter((b): b is { label: string; url: string } => typeof b?.label === "string" && typeof b?.url === "string")
    .slice(0, 5)
    .map((b) => ({ label: b.label.slice(0, 80), url: b.url }));
}

function sanitizeRoles(input: unknown): Prisma.InputJsonValue {
  if (!Array.isArray(input)) return ["TANK", "DPS", "HEALER", "ATTENDING", "ABSENT"];
  const filtered = input.filter((r): r is string => typeof r === "string" && VALID_ROLES.has(r));
  return filtered.length > 0 ? filtered : [];
}

router.get("/guilds/:guildId/events", requireAuth, requireGuildPermission, async (req, res) => {
  const events = await prisma.event.findMany({
    where: { guildId: req.params.guildId },
    include: { signups: true },
    orderBy: { startTime: "asc" },
  });
  res.json(events);
});

router.post("/guilds/:guildId/events", requireAuth, requireGuildPermission, async (req: any, res) => {
  const { guildId } = req.params;
  const { title, description, channelId, startTime, reminderMinutesBefore, embedEnabled, embedColor, buttons, enabledRoles, rsvpOptions, embedExtra, savedEmbedId } =
    req.body;

  const settings = await prisma.eventSettings.findUnique({ where: { guildId } });

  const event = await prisma.event.create({
    data: {
      guildId,
      title,
      description,
      channelId: channelId || settings?.defaultChannelId || undefined,
      startTime: new Date(startTime),
      reminderMinutesBefore: reminderMinutesBefore ?? settings?.defaultReminder ?? 15,
      embedEnabled: embedEnabled ?? true,
      embedColor: embedColor ?? "#00E5FF",
      buttons: sanitizeButtons(buttons),
      enabledRoles: sanitizeRoles(enabledRoles),
      rsvpOptions: sanitizeRsvpOptions(rsvpOptions) as unknown as Prisma.InputJsonValue,
      embedExtra: (embedExtra ?? Prisma.JsonNull) as Prisma.InputJsonValue,
      savedEmbedId: typeof savedEmbedId === "string" && savedEmbedId ? savedEmbedId : null,
      createdById: req.user.id,
      needsSync: true, // the bot's eventSync job (runs every 15s) picks this up and posts it
    },
  });

  const nativeEvent = await createGuildScheduledEvent(guildId, {
    name: event.title,
    description: event.description ?? undefined,
    scheduledStartTime: event.startTime.toISOString(),
    scheduledEndTime: new Date(event.startTime.getTime() + NATIVE_EVENT_DURATION_MS).toISOString(),
    location: await channelLocation(guildId, event.channelId),
  });
  if (nativeEvent.id) {
    await prisma.event.update({ where: { id: event.id }, data: { discordEventId: nativeEvent.id } });
  }

  res.status(201).json(event);
});

router.put("/guilds/:guildId/events/:id", requireAuth, requireGuildPermission, async (req, res) => {
  const existing = await prisma.event.findUnique({ where: { id: req.params.id } });
  if (!existing || existing.guildId !== req.params.guildId) {
    return res.status(404).json({ error: "Event not found" });
  }

  const { title, description, startTime, reminderMinutesBefore, embedEnabled, embedColor, buttons, enabledRoles, rsvpOptions, embedExtra, savedEmbedId, channelId } = req.body;

  // Moving to another channel: take the old post down; the sync job posts it
  // again in the new channel with everyone's sign-ups, which live on the event.
  const moved = typeof channelId === "string" && /^\d{15,25}$/.test(channelId) && channelId !== existing.channelId;
  if (moved && existing.messageId) await deleteChannelMessage(existing.channelId, existing.messageId).catch(() => null);

  const event = await prisma.event.update({
    where: { id: req.params.id },
    data: {
      ...(moved ? { channelId, messageId: null } : {}),
      title,
      description,
      startTime: startTime ? new Date(startTime) : undefined,
      reminderMinutesBefore,
      embedEnabled,
      embedColor,
      buttons: buttons !== undefined ? sanitizeButtons(buttons) : undefined,
      enabledRoles: enabledRoles !== undefined ? sanitizeRoles(enabledRoles) : undefined,
      rsvpOptions: rsvpOptions !== undefined ? (sanitizeRsvpOptions(rsvpOptions) as unknown as Prisma.InputJsonValue) : undefined,
      embedExtra: embedExtra !== undefined ? ((embedExtra ?? Prisma.JsonNull) as Prisma.InputJsonValue) : undefined,
      savedEmbedId: savedEmbedId !== undefined ? (typeof savedEmbedId === "string" && savedEmbedId ? savedEmbedId : null) : undefined,
      needsSync: true, // re-sync the already-posted message with the new content
    },
  });

  if (existing.discordEventId) {
    await updateGuildScheduledEvent(req.params.guildId, existing.discordEventId, {
      name: event.title,
      description: event.description ?? undefined,
      scheduledStartTime: event.startTime.toISOString(),
      scheduledEndTime: new Date(event.startTime.getTime() + NATIVE_EVENT_DURATION_MS).toISOString(),
      ...(moved ? { location: await channelLocation(req.params.guildId, event.channelId) } : {}),
    });
  }

  res.json(event);
});

router.delete("/guilds/:guildId/events/:id", requireAuth, requireGuildPermission, async (req, res) => {
  const existing = await prisma.event.findUnique({ where: { id: req.params.id } });
  if (!existing || existing.guildId !== req.params.guildId) {
    return res.status(404).json({ error: "Event not found" });
  }

  if (existing.messageId) {
    await deleteChannelMessage(existing.channelId, existing.messageId);
  }
  if (existing.discordEventId) {
    await deleteGuildScheduledEvent(req.params.guildId, existing.discordEventId);
  }

  await prisma.event.delete({ where: { id: req.params.id } });
  res.status(204).send();
});

export default router;
