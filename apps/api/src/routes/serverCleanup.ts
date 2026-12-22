import { Router } from "express";
import { requireAuth } from "../middleware/requireAuth";
import { requireGuildOwner, requireGuildPermission } from "../middleware/requireGuildPermission";
import { CLEANUP_GUILDS, applyCleanup, previewCleanup } from "../lib/serverCleanup";

// The one-time server clean-up picked from the snapshot review. Check shows
// each step and whether it's still to do; Apply (server owner only) does them
// in the background, and the page asks for the result until it's finished.
const router = Router();
const jobs = new Map<string, { running: boolean; log: string[]; blockers: string[]; error?: string; finishedAt?: string }>();

router.get("/guilds/:guildId/cleanup", requireAuth, requireGuildPermission, async (req, res) => {
  const guildId = req.params.guildId;
  if (!CLEANUP_GUILDS.has(guildId)) return res.json({ available: false });
  const job = jobs.get(guildId) ?? null;
  if (job?.running) return res.json({ available: true, job, steps: [], blockers: [] });
  const p = await previewCleanup(guildId);
  if (typeof p === "string") return res.status(502).json({ error: p });
  res.json({ available: true, job, ...p });
});

router.post("/guilds/:guildId/cleanup/apply", requireAuth, requireGuildPermission, requireGuildOwner, async (req, res) => {
  const guildId = req.params.guildId;
  if (!CLEANUP_GUILDS.has(guildId)) return res.status(404).json({ error: "There's no clean-up plan for this server." });
  if (jobs.get(guildId)?.running) return res.status(409).json({ error: "The clean-up is already running." });
  const job = { running: true, log: [] as string[], blockers: [] as string[] } as { running: boolean; log: string[]; blockers: string[]; error?: string; finishedAt?: string };
  jobs.set(guildId, job);
  res.status(202).json({ started: true });
  try {
    const r = await applyCleanup(guildId, job.log);
    if (typeof r === "string") job.error = r;
    else job.blockers = r.blockers;
  } catch (e) {
    job.error = e instanceof Error ? e.message : "The clean-up stopped with an error.";
  } finally {
    job.running = false;
    job.finishedAt = new Date().toISOString();
  }
});

export default router;
