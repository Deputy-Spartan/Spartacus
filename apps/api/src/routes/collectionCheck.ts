import { Router, type NextFunction, type Request, type Response } from "express";
import jwt from "jsonwebtoken";
import fetch from "node-fetch";
import { prisma } from "@spartacus/db";
import { requireAuthOnly, isOwner } from "../middleware/requireAuth";
import { requireOwner } from "../middleware/requireOwner";
import { sendDirectMessage } from "../lib/discordRest";

// Collection Check: the owner's ROB RUN desktop overlay, shared with people the
// owner lets in. People sign in with Discord from the app; the owner turns
// each person on or off on the dashboard (Collection Check page). The app's
// item data is only served to people who are turned on.
//
// Sign-in: the app opens /cc/login in the browser with a local port + nonce.
// Discord sends the user back to the normal callback (auth.ts) with
// state "cc.<port>.<nonce>", which hands off to ccLoginCallback below; that
// redirects to http://127.0.0.1:<port>/cc-done with an app token.
//
// App tokens are signed with a key derived from NEXTAUTH_SECRET but different
// from it, so an app token can never be used as a dashboard session.

const router = Router();
const DISCORD_API = "https://discord.com/api/v10";
const APP_TOKEN_LIFETIME = "180d";

const appKey = () => `${process.env.NEXTAUTH_SECRET as string}::collection-check-app`;

interface CcToken { kind: "cc"; id: string; username: string; avatar: string | null }
interface CcRequest extends Request { cc?: CcToken }

// ---- sign-in ----

router.get("/cc/login", (req, res) => {
  const port = Number(req.query.port);
  const nonce = String(req.query.nonce ?? "");
  if (!Number.isInteger(port) || port < 1024 || port > 65535 || !/^[A-Za-z0-9_-]{16,64}$/.test(nonce)) {
    return res.status(400).send("Open this from the Collection Check app.");
  }
  const params = new URLSearchParams({
    client_id: process.env.DISCORD_CLIENT_ID as string,
    redirect_uri: process.env.DISCORD_REDIRECT_URI as string,
    response_type: "code",
    scope: "identify",
    state: `cc.${port}.${nonce}`,
  });
  res.redirect(`https://discord.com/oauth2/authorize?${params.toString()}`);
});

export const isCcState = (state: unknown): state is string => typeof state === "string" && /^cc\.\d{4,5}\.[A-Za-z0-9_-]{16,64}$/.test(state);

// Called from the shared Discord callback in auth.ts when the state says it came from the app.
export async function ccLoginCallback(req: Request, res: Response, code: string, state: string) {
  const [, portText, nonce] = state.split(".");
  const back = (q: Record<string, string>) => res.redirect(`http://127.0.0.1:${Number(portText)}/cc-done?${new URLSearchParams({ nonce, ...q }).toString()}`);

  const tokenRes = await fetch(`${DISCORD_API}/oauth2/token`, {
    method: "POST",
    headers: { "Content-Type": "application/x-www-form-urlencoded" },
    body: new URLSearchParams({
      client_id: process.env.DISCORD_CLIENT_ID as string,
      client_secret: process.env.DISCORD_CLIENT_SECRET as string,
      grant_type: "authorization_code",
      code,
      redirect_uri: process.env.DISCORD_REDIRECT_URI as string,
    }),
  });
  if (!tokenRes.ok) {
    console.error("[cc] Discord token exchange failed:", tokenRes.status, await tokenRes.text().catch(() => ""));
    return back({ error: "Discord sign-in did not go through. Try again." });
  }
  const { access_token } = (await tokenRes.json()) as { access_token: string };
  const userRes = await fetch(`${DISCORD_API}/users/@me`, { headers: { Authorization: `Bearer ${access_token}` } });
  if (!userRes.ok) return back({ error: "Could not read your Discord account. Try again." });
  const user = (await userRes.json()) as { id: string; username: string; global_name?: string | null; avatar: string | null };
  const name = user.global_name || user.username;

  const existing = await prisma.ccUser.findUnique({ where: { discordUserId: user.id } });
  const owner = isOwner(user.id);
  const row = await prisma.ccUser.upsert({
    where: { discordUserId: user.id },
    create: { discordUserId: user.id, username: name, avatar: user.avatar, approved: owner, approvedAt: owner ? new Date() : null },
    update: { username: name, avatar: user.avatar },
  });

  if (!existing && !owner && process.env.OWNER_DISCORD_ID) {
    const dash = (process.env.NEXTAUTH_URL ?? "").replace(/\/+$/, "");
    sendDirectMessage(process.env.OWNER_DISCORD_ID, {
      embeds: [{
        color: 0xf5b942,
        title: "🎯 New Collection Check sign-in",
        description: `**${name}** (\`${user.id}\`) signed in to Collection Check and is waiting for access.\n\nTurn them on in the dashboard: **Command Center → Collection Check** tab${dash ? ` (${dash})` : ""}.`,
        timestamp: new Date().toISOString(),
      }],
    }).catch(() => null);
  }

  const token = jwt.sign({ kind: "cc", id: row.discordUserId, username: row.username, avatar: row.avatar } satisfies CcToken, appKey(), { expiresIn: APP_TOKEN_LIFETIME });
  back({ token });
}

// ---- the app ----

function requireCcUser(req: CcRequest, res: Response, next: NextFunction) {
  const h = req.headers.authorization;
  const token = h?.startsWith("Bearer ") ? h.slice(7) : null;
  if (!token) return res.status(401).json({ error: "SIGNED_OUT" });
  try {
    const p = jwt.verify(token, appKey()) as CcToken;
    if (p.kind !== "cc") throw new Error("wrong kind");
    req.cc = p;
    next();
  } catch {
    return res.status(401).json({ error: "SIGNED_OUT" });
  }
}

async function seen(req: CcRequest) {
  const version = String(req.headers["x-cc-version"] ?? "").slice(0, 20) || null;
  return prisma.ccUser.update({ where: { discordUserId: req.cc!.id }, data: { lastSeenAt: new Date(), appVersion: version } }).catch(() => null);
}

// Who am I, and am I allowed in?
router.get("/cc/me", requireCcUser, async (req: CcRequest, res) => {
  const row = await seen(req);
  if (!row) return res.status(401).json({ error: "SIGNED_OUT" }); // removed by the owner: sign in again
  res.json({ username: row.username, avatar: row.avatar, discordUserId: row.discordUserId, approved: row.approved || isOwner(row.discordUserId), owner: isOwner(row.discordUserId) });
});

// The app's data, only for people who are turned on. Fixed list of sources, cached for 6 hours.
const SOURCES: Record<string, { url: string; type: string }> = {
  items: { url: "https://metaforge.app/api/rob-run/items", type: "application/json" },
  heists: { url: "https://metaforge.app/api/rob-run/heists", type: "application/json" },
  status: { url: "https://robrunstatus.com/collection-table", type: "text/html; charset=utf-8" },
};
const sourceCache = new Map<string, { at: number; body: string }>();

router.get("/cc/source/:name", requireCcUser, async (req: CcRequest, res) => {
  const src = SOURCES[req.params.name];
  if (!src) return res.status(404).json({ error: "Unknown source" });
  const row = await prisma.ccUser.findUnique({ where: { discordUserId: req.cc!.id } });
  if (!row) return res.status(401).json({ error: "SIGNED_OUT" });
  if (!row.approved && !isOwner(row.discordUserId)) return res.status(403).json({ error: "NOT_APPROVED" });

  let hit = sourceCache.get(req.params.name);
  if (!hit || Date.now() - hit.at > 6 * 3600e3) {
    const r = await fetch(src.url, { headers: { "User-Agent": "Spartacus Collection Check" } });
    if (!r.ok) {
      if (hit) return res.type(src.type).send(hit.body); // keep serving the last good copy
      return res.status(502).json({ error: `Source answered ${r.status}` });
    }
    hit = { at: Date.now(), body: await r.text() };
    sourceCache.set(req.params.name, hit);
  }
  res.type(src.type).send(hit.body);
});

// ---- owner (dashboard) ----

router.get("/cc/users", requireAuthOnly, requireOwner, async (_req, res) => {
  const rows = await prisma.ccUser.findMany({ orderBy: [{ approved: "asc" }, { requestedAt: "desc" }] });
  res.json(rows.map((r) => ({ ...r, owner: isOwner(r.discordUserId) })));
});

router.patch("/cc/users/:id", requireAuthOnly, requireOwner, async (req, res) => {
  const { approved } = req.body as { approved?: boolean };
  if (typeof approved !== "boolean") return res.status(400).json({ error: "approved must be true or false" });
  const before = await prisma.ccUser.findUnique({ where: { id: req.params.id } });
  if (!before) return res.status(404).json({ error: "Not found" });
  const row = await prisma.ccUser.update({ where: { id: before.id }, data: { approved, approvedAt: approved ? new Date() : null } });
  if (approved && !before.approved) {
    sendDirectMessage(row.discordUserId, {
      embeds: [{ color: 0x22c55e, title: "✅ Collection Check is ready", description: "You've been given access to Collection Check. Open the app (or press **Check again**) to start." }],
    }).catch(() => null);
  }
  res.json(row);
});

router.delete("/cc/users/:id", requireAuthOnly, requireOwner, async (req, res) => {
  await prisma.ccUser.delete({ where: { id: req.params.id } }).catch(() => null);
  res.status(204).send();
});

export default router;
