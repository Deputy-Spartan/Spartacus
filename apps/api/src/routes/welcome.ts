import { Router } from "express";
import { Prisma, prisma } from "@spartacus/db";
import { requireAuth, type AuthedRequest } from "../middleware/requireAuth";
import { requireGuildPermission } from "../middleware/requireGuildPermission";
import { ownedByGuild } from "../middleware/ownedByGuild";
import { getBotClient } from "../lib/botClient";

const router = Router();

function sanitizeButtons(input: unknown): Prisma.InputJsonValue {
  if (!Array.isArray(input)) return [];
  return input
    .filter((b): b is { label: string; url: string } => typeof b?.label === "string" && typeof b?.url === "string")
    .slice(0, 5)
    .map((b) => ({ label: b.label.slice(0, 80), url: b.url }));
}

router.get("/guilds/:guildId/welcome", requireAuth, requireGuildPermission, async (req, res) => {
  const config = await prisma.welcomeConfig.findUnique({ where: { guildId: req.params.guildId } });
  res.json(
    config ?? {
      guildId: req.params.guildId,
      channelId: null,
      leaveChannelId: null,
      pingAboveEmbed: true,
      leaveEnabled: true,
      waveLabel: null,
      wavePost: false,
      waveCount: true,
      waveDm: true,
      waveReact: false,
      welcomeText: "Welcome to {server}, {user}!",
      goodbyeText: "{user} has left {server}.",
      embedColor: "#00E5FF",
      embedEnabled: false,
      embedTitle: null,
      buttons: [],
    }
  );
});

router.put("/guilds/:guildId/welcome", requireAuth, requireGuildPermission, async (req, res) => {
  const { wavePost, waveCount, waveDm, waveReact, leaveEnabled, waveLabel, channelId, leaveChannelId, pingAboveEmbed, welcomeText, goodbyeText, embedColor, embedEnabled, embedTitle, buttons, embedExtra, savedEmbedId, goodbyeSavedEmbedId } = req.body as {
    goodbyeSavedEmbedId?: string | null;
    wavePost?: boolean;
    waveCount?: boolean;
    waveDm?: boolean;
    waveReact?: boolean;
    leaveEnabled?: boolean;
    waveLabel?: string | null;
    channelId?: string;
    leaveChannelId?: string | null;
    pingAboveEmbed?: boolean;
    welcomeText?: string;
    goodbyeText?: string;
    embedColor?: string;
    embedEnabled?: boolean;
    embedTitle?: string;
    buttons?: unknown;
    embedExtra?: Prisma.InputJsonValue;
    savedEmbedId?: string | null;
  };

  const data = {
    channelId,
    leaveChannelId: leaveChannelId || null,
    pingAboveEmbed: pingAboveEmbed !== false,
    leaveEnabled: leaveEnabled !== false,
    waveLabel: typeof waveLabel === "string" && waveLabel.trim() ? waveLabel.trim().slice(0, 80) : null,
    // Left out of an older save = keep what's stored.
    wavePost: typeof wavePost === "boolean" ? wavePost : undefined,
    waveCount: typeof waveCount === "boolean" ? waveCount : undefined,
    waveDm: typeof waveDm === "boolean" ? waveDm : undefined,
    waveReact: typeof waveReact === "boolean" ? waveReact : undefined,
    welcomeText,
    goodbyeText,
    embedColor,
    embedEnabled: Boolean(embedEnabled),
    embedTitle: embedTitle || null,
    buttons: sanitizeButtons(buttons),
    embedExtra: embedExtra ?? Prisma.JsonNull,
    savedEmbedId: savedEmbedId || null,
    goodbyeSavedEmbedId: goodbyeSavedEmbedId || null,
  };

  const config = await prisma.welcomeConfig.upsert({
    where: { guildId: req.params.guildId },
    create: { guildId: req.params.guildId, ...data },
    update: data,
  });

  res.json(config);
});

// Posts a real welcome/goodbye message to the configured channel right now,
// standing in the clicking admin's own account for the member — lets staff
// see exactly what members will see (pings included) without waiting for a
// real join/leave, and without needing a throwaway test account.
router.post("/guilds/:guildId/welcome/send-test", requireAuth, requireGuildPermission, async (req: AuthedRequest, res) => {
  const { kind } = req.body as { kind?: "welcome" | "goodbye" };
  if (kind !== "welcome" && kind !== "goodbye") return res.status(400).json({ error: "kind must be 'welcome' or 'goodbye'" });

  const client = getBotClient();
  if (!client) return res.status(503).json({ error: "Bot isn't connected right now." });
  if (!req.user) return res.status(401).json({ error: "Not authenticated" });

  const { sendWelcomeTest } = await import("@spartacus/bot");
  const result = await sendWelcomeTest(client, req.params.guildId, req.user.id, kind);
  if (!result.ok) return res.status(400).json({ error: result.error ?? "Failed to send test message." });
  res.json({ ok: true });
});

// ---- Greetings (random join-message pool with a wave button) ----

router.get("/guilds/:guildId/welcome-greetings", requireAuth, requireGuildPermission, async (req, res) => {
  const rows = await prisma.welcomeGreeting.findMany({ where: { guildId: req.params.guildId }, orderBy: { sortOrder: "asc" } });
  res.json(rows);
});

router.post("/guilds/:guildId/welcome-greetings", requireAuth, requireGuildPermission, async (req, res) => {
  const { text, buttonLabel } = req.body as { text?: string; buttonLabel?: string };
  const count = await prisma.welcomeGreeting.count({ where: { guildId: req.params.guildId } });
  const row = await prisma.welcomeGreeting.create({
    data: {
      guildId: req.params.guildId,
      text: text || "Welcome to {server}, {user}!",
      buttonLabel: buttonLabel || "👋 Wave to say hi!",
      sortOrder: count,
    },
  });
  res.status(201).json(row);
});

router.patch("/guilds/:guildId/welcome-greetings/:id", requireAuth, requireGuildPermission, ownedByGuild("welcomeGreeting"), async (req, res) => {
  const fields = ["text", "buttonLabel", "enabled", "sortOrder"];
  const data: Record<string, unknown> = {};
  for (const f of fields) if (req.body[f] !== undefined) data[f] = req.body[f];
  const row = await prisma.welcomeGreeting.update({ where: { id: req.params.id }, data });
  res.json(row);
});

router.delete("/guilds/:guildId/welcome-greetings/:id", requireAuth, requireGuildPermission, ownedByGuild("welcomeGreeting"), async (req, res) => {
  await prisma.welcomeGreeting.delete({ where: { id: req.params.id } });
  res.status(204).send();
});

export default router;
