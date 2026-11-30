import { Router } from "express";
import { prisma } from "@spartacus/db";
import { requireAuth } from "../middleware/requireAuth";
import { requireGuildPermission } from "../middleware/requireGuildPermission";

const router = Router();

router.get("/guilds/:guildId/errors", requireAuth, requireGuildPermission, async (req, res) => {
  const rows = await prisma.errorLog.findMany({
    where: { guildId: req.params.guildId },
    orderBy: { createdAt: "desc" },
    take: 100,
  });
  res.json(rows);
});

router.delete("/guilds/:guildId/errors", requireAuth, requireGuildPermission, async (req, res) => {
  await prisma.errorLog.deleteMany({ where: { guildId: req.params.guildId } });
  res.status(204).send();
});

// A dashboard page that crashed in someone's browser. Shown on the Errors
// page, so a crash can be fixed without needing a screenshot of the console.
const lastCrash = new Map<string, number>();
router.post("/guilds/:guildId/errors/page", requireAuth, requireGuildPermission, async (req, res) => {
  const body = (req.body ?? {}) as { message?: unknown; stack?: unknown; page?: unknown };
  const page = String(body.page ?? "").slice(0, 200);
  const message = `Dashboard page crashed${page ? ` (${page})` : ""}: ${String(body.message ?? "unknown error").slice(0, 500)}`;
  // The same crash from the same server is kept once a minute at most.
  const key = `${req.params.guildId}:${message}`;
  if (Date.now() - (lastCrash.get(key) ?? 0) > 60_000) {
    lastCrash.set(key, Date.now());
    if (lastCrash.size > 500) lastCrash.clear();
    await prisma.errorLog.create({ data: { guildId: req.params.guildId, source: "dashboard", message, stack: body.stack ? String(body.stack).slice(0, 4000) : null } });
  }
  res.status(204).send();
});

export default router;
