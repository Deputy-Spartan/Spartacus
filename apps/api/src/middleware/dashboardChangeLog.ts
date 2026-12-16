import type { NextFunction, Request, Response } from "express";
import { prisma } from "@spartacus/db";
import { getBotClient } from "../lib/botClient";
import { diffLines, pageName, thingName } from "../lib/dashboardDiff";
import type { AuthedRequest } from "./requireAuth";

// Logs every change made in the dashboard: who, which page, and each
// setting's old → new value. Before a save, the page's current settings are
// read the same way the dashboard reads them, then compared with what was
// saved. Pages that save as you type are gathered for a few seconds, so one
// edit is one log, not one per letter.

const QUIET_MS = 8000;
const pending = new Map<string, { guildId: string; userId: string; username: string; method: string; path: string; before: unknown; after: unknown; sent: Record<string, unknown>; timer: ReturnType<typeof setTimeout> }>();

const PORT = () => Number(process.env.PORT) || 3001;

async function readCurrent(req: Request) {
  try {
    const res = await fetch(`http://127.0.0.1:${PORT()}${req.originalUrl.split("?")[0]}`, {
      headers: { cookie: req.headers.cookie ?? "", authorization: req.headers.authorization ?? "" },
      signal: AbortSignal.timeout(3000),
    });
    if (!res.ok) return null;
    return await res.json();
  } catch {
    return null;
  }
}

const VERB: Record<string, string> = { POST: "Created or ran", PUT: "Changed", PATCH: "Changed", DELETE: "Deleted" };

function flush(key: string) {
  const p = pending.get(key);
  pending.delete(key);
  const client = getBotClient();
  if (!p || !client) return;
  const lines = p.method === "DELETE" ? [] : diffLines(p.before, p.after, p.sent);
  // A save that changed nothing isn't worth a log.
  if ((p.method === "PUT" || p.method === "PATCH") && p.before && !lines.length) return;
  const name = thingName(p.after, p.before, p.sent);
  const text = [
    `🖥️ **Dashboard: ${VERB[p.method] ?? p.method}** ${pageName(p.path)}${name ? `: ${name}` : ""}`,
    `By <@${p.userId}> (${p.username})`,
    lines.length ? "" : null,
    ...lines,
  ]
    .filter((l) => l !== null)
    .join("\n");
  void import("@spartacus/bot").then((m) => m.logDashboardChange(client, p.guildId, text)).catch(() => null);
}

export async function dashboardChangeLog(req: AuthedRequest, res: Response, next: NextFunction) {
  if (!["POST", "PUT", "PATCH", "DELETE"].includes(req.method)) return next();
  const m = req.path.match(/^\/guilds\/(\d{15,21})(\/.*)?$/);
  if (!m) return next();
  const guildId = m[1];
  const subPath = m[2] ?? "";
  const config = await prisma.loggingConfig.findUnique({ where: { guildId }, select: { logDashboardChanges: true } }).catch(() => null);
  if (!config?.logDashboardChanges || !getBotClient()) return next();

  const before = req.method === "POST" ? null : await readCurrent(req);
  let after: unknown = null;
  const json = res.json.bind(res);
  res.json = (body: unknown) => {
    after = body;
    return json(body);
  };

  res.on("finish", () => {
    if (res.statusCode >= 400 || !req.user) return;
    const key = `${guildId}|${req.user.id}|${req.method}|${subPath}`;
    const sent = req.body && typeof req.body === "object" && !Array.isArray(req.body) ? (req.body as Record<string, unknown>) : {};
    const p = pending.get(key);
    if (p) {
      clearTimeout(p.timer);
      p.after = after ?? p.after;
      p.sent = { ...p.sent, ...sent };
      p.timer = setTimeout(() => flush(key), QUIET_MS);
      return;
    }
    if (pending.size > 200) return;
    pending.set(key, {
      guildId,
      userId: req.user.id,
      username: req.user.username,
      method: req.method,
      path: subPath,
      before,
      after,
      sent,
      timer: setTimeout(() => flush(key), QUIET_MS),
    });
  });
  next();
}
