import { Router } from "express";
import multer from "multer";
import { prisma } from "@spartacus/db";
import { cleanImageGuard } from "@spartacus/shared";
import { requireAuth } from "../middleware/requireAuth";
import { requireGuildPermission } from "../middleware/requireGuildPermission";
import { getBotClient } from "../lib/botClient";
import { imageKind } from "./uploads";

// Image Guard settings, plus Test a picture: runs the bot's real check on an
// uploaded picture without posting anything.
const router = Router();
const P = "/guilds/:guildId/image-guard";
const upload = multer({ storage: multer.memoryStorage(), limits: { fileSize: 8 * 1024 * 1024 } });

router.get(P, requireAuth, requireGuildPermission, async (req, res) => {
  const row = await prisma.imageGuardConfig.findUnique({ where: { guildId: req.params.guildId } });
  res.json(cleanImageGuard(row?.settings ?? {}));
});

router.put(P, requireAuth, requireGuildPermission, async (req, res) => {
  const guildId = req.params.guildId;
  const settings = cleanImageGuard(req.body ?? {});
  await prisma.imageGuardConfig.upsert({
    where: { guildId },
    create: { guildId, settings: settings as unknown as object },
    update: { settings: settings as unknown as object },
  });
  const bot = await import("@spartacus/bot").catch(() => null);
  bot?.forgetImageGuard(guildId);
  res.json(settings);
});

router.post(
  `${P}/test`,
  requireAuth,
  requireGuildPermission,
  (req, res, next) => {
    upload.single("file")(req, res, (err: unknown) => {
      if (err) return res.status(400).json({ error: err instanceof multer.MulterError && err.code === "LIMIT_FILE_SIZE" ? "That picture is too big. The limit is 8 MB." : "The upload didn't work. Try again." });
      next();
    });
  },
  async (req, res) => {
    if (!req.file) return res.status(400).json({ error: "No picture was received." });
    if (!imageKind(req.file.buffer)) return res.status(400).json({ error: "Use a PNG, JPG, GIF or WEBP picture." });
    const bot = await import("@spartacus/bot").catch(() => null);
    if (!bot) return res.status(503).json({ error: "The bot isn't running right now. Try again in a minute." });
    try {
      res.json(await bot.testImageGuard(req.params.guildId, req.file.buffer, getBotClient()));
    } catch (err) {
      console.error("[image-guard] test failed:", err instanceof Error ? err.message : err);
      res.status(400).json({ error: "That picture couldn't be read. Try a different file." });
    }
  }
);

export default router;
