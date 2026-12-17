import { Router } from "express";
import { prisma } from "@spartacus/db";
import { isOwner, requireAuth, type AuthedRequest } from "../middleware/requireAuth";
import { requireGuildPermission } from "../middleware/requireGuildPermission";

const router = Router();

// The bot's owner also sees errors that aren't tied to any server (a crash
// in a background job, a failed login), marked as such on the page.
const scope = (req: AuthedRequest) => (isOwner(req.user?.id) ? { OR: [{ guildId: req.params.guildId }, { guildId: null }] } : { guildId: req.params.guildId });

router.get("/guilds/:guildId/errors", requireAuth, requireGuildPermission, async (req: AuthedRequest, res) => {
  const rows = await prisma.errorLog.findMany({
    where: scope(req),
    orderBy: { createdAt: "desc" },
    take: 200,
  });
  res.json(rows);
});

router.delete("/guilds/:guildId/errors", requireAuth, requireGuildPermission, async (req: AuthedRequest, res) => {
  await prisma.errorLog.deleteMany({ where: scope(req) });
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
