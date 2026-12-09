import { Router } from "express";
import { Prisma, prisma } from "@spartacus/db";
import { sanitizeRsvpOptions } from "@spartacus/shared";
import { requireAuth } from "../middleware/requireAuth";
import { requireGuildPermission } from "../middleware/requireGuildPermission";
import { getBotClient } from "../lib/botClient";

// Squad Sign-ups (Events page). The bot posts and updates them (needsSync),
// handles the button presses, and opens the squad voice channel.
const router = Router();

function toData(body: Record<string, unknown>) {
  const rsvp = sanitizeRsvpOptions(body.rsvpOptions);
  const max = Number(body.maxSignups);
  const starts = typeof body.startsAt === "string" && body.startsAt ? new Date(body.startsAt) : null;
  const startsAt = starts && !Number.isNaN(starts.getTime()) ? starts : null;
  return {
    channelId: String(body.channelId ?? ""),
    creatorData: body.creatorData ? (body.creatorData as Prisma.InputJsonValue) : Prisma.JsonNull,
    savedEmbedId: typeof body.savedEmbedId === "string" && body.savedEmbedId ? body.savedEmbedId : null,
    rsvpOptions: rsvp as unknown as Prisma.InputJsonValue,
    maxSignups: Number.isInteger(max) && max >= 1 && max <= 250 ? max : null,
    startsAt,
    vcEnabled: Boolean(body.vcEnabled) && Boolean(startsAt),
    vcCategoryId: typeof body.vcCategoryId === "string" && /^\d{15,25}$/.test(body.vcCategoryId) ? body.vcCategoryId : null,
  };
}

function check(data: ReturnType<typeof toData>): string | null {
  if (!/^\d{15,25}$/.test(data.channelId)) return "Pick a channel to post in.";
  if ((data.rsvpOptions as unknown[]).length === 0) return "Add at least one sign-up button.";
  return null;
}

router.get("/guilds/:guildId/squads", requireAuth, requireGuildPermission, async (req, res) => {
  const rows = await prisma.squadPost.findMany({
    where: { guildId: req.params.guildId },
    orderBy: { createdAt: "desc" },
    take: 100,
    include: { signups: { select: { userId: true, choice: true } } },
  });
  res.json(rows);
});

router.post("/guilds/:guildId/squads", requireAuth, requireGuildPermission, async (req: any, res) => {
  const data = toData(req.body);
  const bad = check(data);
  if (bad) return res.status(400).json({ error: bad });
  const row = await prisma.squadPost.create({ data: { guildId: req.params.guildId, ...data, createdById: req.user?.id ?? null, needsSync: true } });
  res.status(201).json(row);
});

// Saving changes redraws the live post. A new start time can open the
// squad voice again only if it hasn't been made yet.
router.patch("/guilds/:guildId/squads/:id", requireAuth, requireGuildPermission, async (req, res) => {
  const existing = await prisma.squadPost.findUnique({ where: { id: req.params.id } });
  if (!existing || existing.guildId !== req.params.guildId) return res.status(404).json({ error: "Not found" });
  const data = toData(req.body);
  const bad = check(data);
  if (bad) return res.status(400).json({ error: bad });
  // Moving channels: take the old post down; the bot posts it fresh.
  if (data.channelId !== existing.channelId && existing.messageId) {
    const client = getBotClient();
    const old = client ? await client.channels.fetch(existing.channelId).catch(() => null) : null;
    if (old && "messages" in old) await old.messages.delete(existing.messageId).catch(() => null);
  }
  const row = await prisma.squadPost.update({
    where: { id: existing.id },
    data: { ...data, needsSync: true, messageId: data.channelId !== existing.channelId ? null : existing.messageId },
  });
  res.json(row);
});

// Brings back the squad voice after it closed: the bot makes a new one within
// about 15 seconds with everyone who has a spot.
router.post("/guilds/:guildId/squads/:id/reopen-voice", requireAuth, requireGuildPermission, async (req, res) => {
  const existing = await prisma.squadPost.findUnique({ where: { id: req.params.id } });
  if (!existing || existing.guildId !== req.params.guildId) return res.status(404).json({ error: "Not found" });
  if (existing.vcChannelId && !existing.vcClosedAt) return res.status(400).json({ error: "The squad voice is already open." });
  if (!existing.startsAt || existing.startsAt.getTime() > Date.now()) return res.status(400).json({ error: "It opens on its own at the start time." });
  const row = await prisma.squadPost.update({
    where: { id: existing.id },
    data: { vcEnabled: true, vcCreatedAt: null, vcChannelId: null, vcClosedAt: null, needsSync: true },
  });
  res.json(row);
});
// Removes the post in Discord and the squad voice channel too.
router.delete("/guilds/:guildId/squads/:id", requireAuth, requireGuildPermission, async (req, res) => {
  const existing = await prisma.squadPost.findUnique({ where: { id: req.params.id } });
  if (!existing || existing.guildId !== req.params.guildId) return res.status(404).json({ error: "Not found" });
  const client = getBotClient();
  if (client) {
    if (existing.messageId) {
      const ch = await client.channels.fetch(existing.channelId).catch(() => null);
      if (ch && "messages" in ch) await ch.messages.delete(existing.messageId).catch(() => null);
    }
    if (existing.vcChannelId && !existing.vcClosedAt) {
      const vc = await client.channels.fetch(existing.vcChannelId).catch(() => null);
      if (vc) await vc.delete("Squad Sign-up removed").catch(() => null);
    }
  }
  await prisma.squadPost.delete({ where: { id: existing.id } });
  res.status(204).send();
});

export default router;
