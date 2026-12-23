import { Router, type NextFunction, type Request, type Response } from "express";
import jwt from "jsonwebtoken";
import fetch from "node-fetch";
import { prisma } from "@spartacus/db";
import { requireAuthOnly, isOwner } from "../middleware/requireAuth";
import { requireOwner } from "../middleware/requireOwner";
import { sendDirectMessage } from "../lib/discordRest";

// ROB RUN Tool (was Collection Check): the owner's ROB RUN desktop app, shared with people the
// owner lets in. People sign in with Discord from the app; the owner turns
// each person on or off on the dashboard (ROB RUN Tool page). The app's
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
    return res.status(400).send("Open this from the ROB RUN Tool app.");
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
        title: "🎯 New ROB RUN Tool sign-in",
        description: `**${name}** (\`${user.id}\`) signed in to ROB RUN Tool and is waiting for access.\n\nTurn them on in the dashboard: **Owner Only → ROB RUN Tool** page${dash ? ` (${dash})` : ""}.`,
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

const appVersionOf = (req: Request) => String(req.headers["x-cc-version"] ?? "").slice(0, 20) || null;

async function seen(req: CcRequest) {
  const version = appVersionOf(req);
  const before = await prisma.ccUser.findUnique({ where: { discordUserId: req.cc!.id } });
  if (!before) return null;
  if (version && before.appVersion && version !== before.appVersion) {
    prisma.ccEvent.create({ data: { discordUserId: before.discordUserId, kind: "update", text: `Updated ${before.appVersion} → ${version}`, version } }).catch(() => null);
  }
  return prisma.ccUser.update({ where: { id: before.id }, data: { lastSeenAt: new Date(), appVersion: version ?? before.appVersion } }).catch(() => null);
}

// Owner controls (pause everyone, message to every app, oldest version allowed). Cached for 30 s.
let settingsCache: { at: number; row: { paused: boolean; pauseText: string | null; message: string | null; minVersion: string | null } } | null = null;
async function ccSettings() {
  if (settingsCache && Date.now() - settingsCache.at < 30e3) return settingsCache.row;
  const row = (await prisma.ccSetting.findUnique({ where: { id: "main" } }).catch(() => null)) ?? { paused: false, pauseText: null, message: null, minVersion: null };
  settingsCache = { at: Date.now(), row: { paused: row.paused, pauseText: row.pauseText, message: row.message, minVersion: row.minVersion } };
  return settingsCache.row;
}
// "1.1.10" vs "1.1.9": -1, 0 or 1.
export function cmpVersion(a: string, b: string) {
  const pa = a.split(".").map((n) => parseInt(n, 10) || 0), pb = b.split(".").map((n) => parseInt(n, 10) || 0);
  for (let i = 0; i < Math.max(pa.length, pb.length); i++) {
    const d = (pa[i] ?? 0) - (pb[i] ?? 0);
    if (d) return d < 0 ? -1 : 1;
  }
  return 0;
}
const tooOld = (version: string | null, min: string | null) => !!(min && version && cmpVersion(version, min) < 0);

// Who am I, and am I allowed in?
router.get("/cc/me", requireCcUser, async (req: CcRequest, res) => {
  const row = await seen(req);
  if (!row) return res.status(401).json({ error: "SIGNED_OUT" }); // removed by the owner: sign in again
  const owner = isOwner(row.discordUserId);
  const s = await ccSettings();
  const paused = s.paused && !owner;
  const acc = await prisma.ccSetting.findUnique({ where: { id: "main" }, select: { access: true } }).catch(() => null);
  res.json({
    plan: row.plan === "PAID" ? "PAID" : "FREE",
    access: readAccess(acc?.access),
    username: row.username, avatar: row.avatar, discordUserId: row.discordUserId,
    // Paused for everyone reads as "not switched on" to older app versions too.
    approved: (row.approved || owner) && !paused,
    owner,
    paused, pauseText: paused ? s.pauseText : null,
    message: s.message,
    minVersion: s.minVersion,
    mustUpdate: !owner && tooOld(appVersionOf(req), s.minVersion),
  });
});

// ---- usage reports from the app (every 5 minutes while it runs) ----
const dayOf = (d = new Date()) => d.toISOString().slice(0, 10);
const num = (v: unknown, max: number) => (typeof v === "number" && Number.isFinite(v) ? Math.max(0, Math.min(max, v)) : 0);

router.post("/cc/stats", requireCcUser, async (req: CcRequest, res) => {
  const b = (req.body ?? {}) as Record<string, unknown>;
  const minutes = Math.round(num(b.minutes, 10));
  const scans = Math.round(num(b.scans, 20000));
  const readMs = num(b.readMs, 5000), readCount = Math.round(num(b.readCount, 20000));
  const openMs = num(b.openMs, 10000), openCount = Math.round(num(b.openCount, 5000));
  const ramMb = Math.round(num(b.ramMb, 64000)), cpu = num(b.cpu, 100);
  const errs = Array.isArray(b.errors) ? b.errors.filter((e): e is string => typeof e === "string").slice(0, 10).map((e) => e.slice(0, 300)) : [];
  const version = appVersionOf(req);
  const id = req.cc!.id;
  const user = await prisma.ccUser.findUnique({ where: { discordUserId: id } });
  if (!user) return res.status(401).json({ error: "SIGNED_OUT" });

  const day = dayOf();
  await prisma.ccDay.upsert({
    where: { discordUserId_day: { discordUserId: id, day } },
    create: { discordUserId: id, day, minutes, scans, readMsSum: readMs * readCount, readCount, openMsSum: openMs * openCount, openCount, ramMbMax: ramMb, cpuMax: cpu, errors: errs.length, version },
    update: {
      minutes: { increment: minutes }, scans: { increment: scans },
      readMsSum: { increment: readMs * readCount }, readCount: { increment: readCount },
      openMsSum: { increment: openMs * openCount }, openCount: { increment: openCount },
      errors: { increment: errs.length }, version,
    },
  });
  // Keep the day's highest memory / CPU.
  await prisma.ccDay.updateMany({ where: { discordUserId: id, day, ramMbMax: { lt: ramMb } }, data: { ramMbMax: ramMb } });
  await prisma.ccDay.updateMany({ where: { discordUserId: id, day, cpuMax: { lt: cpu } }, data: { cpuMax: cpu } });

  const lastStats = {
    at: new Date().toISOString(), readMs: readCount ? readMs : null, openMs: openCount ? openMs : null, ramMb, cpu,
    os: typeof b.os === "string" ? b.os.slice(0, 60) : null, screen: typeof b.screen === "string" ? b.screen.slice(0, 30) : null,
    scanOn: b.scanOn === true, game: b.game === true,
  };
  await prisma.ccUser.update({
    where: { id: user.id },
    data: { lastSeenAt: new Date(), appVersion: version ?? user.appVersion, totalMinutes: { increment: minutes }, totalScans: { increment: scans }, lastStats },
  });
  if (errs.length) {
    await prisma.ccEvent.createMany({ data: errs.map((text) => ({ discordUserId: id, kind: "error", text, version })) });
    // Keep the newest 500 events.
    const old = await prisma.ccEvent.findMany({ orderBy: { at: "desc" }, skip: 500, select: { id: true } });
    if (old.length) await prisma.ccEvent.deleteMany({ where: { id: { in: old.map((o) => o.id) } } });
  }
  res.json({ ok: true });
});

// ---- counted download link (the download page points here) ----
const INSTALLER = "https://github.com/Deputy-Spartan/Spartacus/releases/download/collection-check/ROB-RUN-Tool-Setup.exe";
router.get("/cc/download", async (_req, res) => {
  const day = dayOf();
  await prisma.ccDownloadDay.upsert({ where: { day }, create: { day, count: 1 }, update: { count: { increment: 1 } } }).catch(() => null);
  res.redirect(302, INSTALLER);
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
  if (!isOwner(row.discordUserId)) {
    const s = await ccSettings();
    if (s.paused) return res.status(403).json({ error: "PAUSED" });
    if (tooOld(appVersionOf(req), s.minVersion)) return res.status(426).json({ error: "UPDATE_NEEDED", minVersion: s.minVersion });
  }

  let hit = sourceCache.get(req.params.name);
  if (!hit || Date.now() - hit.at > 6 * 3600e3) {
    const r = await fetch(src.url, { headers: { "User-Agent": "Spartacus ROB RUN Tool" } });
    if (!r.ok) {
      if (hit) return res.type(src.type).send(hit.body); // keep serving the last good copy
      return res.status(502).json({ error: `Source answered ${r.status}` });
    }
    hit = { at: Date.now(), body: await r.text() };
    sourceCache.set(req.params.name, hit);
  }
  res.type(src.type).send(hit.body);
});

// ---- items the owner taught in the app and shared with everyone ----
// Every app downloads this list on start and every 30 minutes, and each picture once (again when its hash changes).
async function ccAllowed(req: CcRequest, res: Response) {
  const row = await prisma.ccUser.findUnique({ where: { discordUserId: req.cc!.id } });
  if (!row) { res.status(401).json({ error: "SIGNED_OUT" }); return false; }
  if (isOwner(row.discordUserId)) return true;
  if (!row.approved) { res.status(403).json({ error: "NOT_APPROVED" }); return false; }
  const s = await ccSettings();
  if (s.paused) { res.status(403).json({ error: "PAUSED" }); return false; }
  return true;
}
const ITEM_ID = /^[\w-]{4,40}$/;
const ITEM_CATS = ["valuables", "weapons", "ammo-grenades", "armor-bags", "keys-tools", "drugs", "medicine", "car-upgrades", "base", "vehicles"];
const itemFields = { id: true, name: true, size: true, sell: true, cat: true, type: true, rarity: true, hash: true, updatedAt: true } as const;

router.get("/cc/items", requireCcUser, async (req: CcRequest, res) => {
  if (!(await ccAllowed(req, res))) return;
  const items = await prisma.ccItem.findMany({ select: itemFields, orderBy: { createdAt: "asc" } });
  res.json({ items });
});

router.get("/cc/items/:id/png", requireCcUser, async (req: CcRequest, res) => {
  if (!(await ccAllowed(req, res))) return;
  const it = ITEM_ID.test(req.params.id) ? await prisma.ccItem.findUnique({ where: { id: req.params.id }, select: { png: true } }) : null;
  if (!it) return res.status(404).json({ error: "No such item" });
  res.json({ png: it.png });
});

// Sharing and taking back: the owner only, from the app.
router.post("/cc/items", requireCcUser, async (req: CcRequest, res) => {
  if (!isOwner(req.cc!.id)) return res.status(403).json({ error: "Only the owner can share items." });
  const b = (req.body ?? {}) as Record<string, unknown>;
  const id = String(b.id ?? ""), name = String(b.name ?? "").trim().slice(0, 60);
  const sz = String(b.size ?? "").replace(/\s/g, "").match(/^([1-6])[x×]([1-6])$/i);
  const png = String(b.png ?? "").replace(/^data:image\/png;base64,/, "");
  const hash = String(b.hash ?? "");
  if (!ITEM_ID.test(id) || !name || !sz) return res.status(400).json({ error: "The item needs an id, a name and a size." });
  if (!/^[A-Za-z0-9+/=]+$/.test(png) || png.length < 200 || png.length > 2_000_000 || !Buffer.from(png.slice(0, 16), "base64").subarray(1, 4).equals(Buffer.from("PNG"))) {
    return res.status(400).json({ error: "The picture must be a PNG under 1.5 MB." });
  }
  if (!/^[0-9a-f]{8,40}$/.test(hash)) return res.status(400).json({ error: "Missing picture hash." });
  const data = {
    name, size: `${sz[1]} × ${sz[2]}`,
    sell: Math.max(0, Math.min(1e9, Math.round(Number(b.sell) || 0))),
    cat: ITEM_CATS.includes(String(b.cat)) ? String(b.cat) : "valuables",
    type: String(b.type ?? "").trim().slice(0, 40) || "Custom",
    rarity: Number.isInteger(Number(b.rarity)) && Number(b.rarity) >= 0 && Number(b.rarity) <= 6 ? Number(b.rarity) : 0,
    hash, png, by: req.cc!.id,
  };
  await prisma.ccItem.upsert({ where: { id }, create: { id, ...data }, update: data });
  res.json({ ok: true });
});

router.delete("/cc/items/:id", requireCcUser, async (req: CcRequest, res) => {
  if (!isOwner(req.cc!.id)) return res.status(403).json({ error: "Only the owner can take items back." });
  if (ITEM_ID.test(req.params.id)) await prisma.ccItem.deleteMany({ where: { id: req.params.id } });
  res.json({ ok: true });
});

// ---- dashboard layout: the owner publishes one from the app, every app picks it up ----
router.get("/cc/layout", requireCcUser, async (req: CcRequest, res) => {
  if (!(await ccAllowed(req, res))) return;
  const row = await prisma.ccSetting.findUnique({ where: { id: "main" }, select: { layout: true, layoutAt: true } }).catch(() => null);
  let layout: unknown = null;
  try { layout = row?.layout ? JSON.parse(row.layout) : null; } catch { layout = null; }
  res.json({ layout, at: row?.layoutAt ?? null });
});

router.put("/cc/layout", requireCcUser, async (req: CcRequest, res) => {
  if (!isOwner(req.cc!.id)) return res.status(403).json({ error: "Only the owner can publish a layout." });
  const L = (req.body ?? {}).layout as { tabs?: unknown; items?: unknown } | null;
  if (L !== null && (typeof L !== "object" || !Array.isArray(L.tabs) || !Array.isArray(L.items))) return res.status(400).json({ error: "That layout looks broken." });
  const text = L === null ? null : JSON.stringify(L);
  if (text && text.length > 60000) return res.status(400).json({ error: "That layout is too big." });
  const data = { layout: text, layoutAt: new Date() };
  await prisma.ccSetting.upsert({ where: { id: "main" }, create: { id: "main", ...data }, update: data });
  res.json({ ok: true });
});

// ---- Free / Paid / Owner only: the owner sets it in the app (Settings > Owner), every app gets it from /cc/me ----
export const CC_LEVELS = ["free", "paid", "owner"] as const;
export type CcLevel = (typeof CC_LEVELS)[number];
// Keeps only well-formed entries ("page:raid", "blk:prison:cash", "feat:scan"); null when it isn't a map at all.
export function cleanAccess(v: unknown): Record<string, CcLevel> | null {
  if (!v || typeof v !== "object" || Array.isArray(v)) return null;
  const out: Record<string, CcLevel> = {};
  for (const [k, l] of Object.entries(v).slice(0, 500)) {
    if (/^(page|blk|feat):[\w:-]{1,80}$/.test(k) && CC_LEVELS.includes(l as CcLevel)) out[k] = l as CcLevel;
  }
  return out;
}
function readAccess(text: string | null | undefined): Record<string, CcLevel> {
  try { return (text && cleanAccess(JSON.parse(text))) || {}; } catch { return {}; }
}

router.put("/cc/access", requireCcUser, async (req: CcRequest, res) => {
  if (!isOwner(req.cc!.id)) return res.status(403).json({ error: "Only the owner can change this." });
  const access = cleanAccess((req.body ?? {}).access);
  if (!access) return res.status(400).json({ error: "That list looks broken." });
  const data = { access: JSON.stringify(access), accessAt: new Date() };
  await prisma.ccSetting.upsert({ where: { id: "main" }, create: { id: "main", ...data }, update: data });
  res.json({ ok: true, access });
});

// Who has the paid plan (owner only, from the app).
router.get("/cc/people", requireCcUser, async (req: CcRequest, res) => {
  if (!isOwner(req.cc!.id)) return res.status(403).json({ error: "Only the owner can see this." });
  const rows = await prisma.ccUser.findMany({ where: { approved: true }, orderBy: { lastSeenAt: "desc" }, take: 500, select: { id: true, discordUserId: true, username: true, plan: true, appVersion: true, lastSeenAt: true } });
  res.json({ people: rows.filter((r) => !isOwner(r.discordUserId)).map((r) => ({ id: r.id, name: r.username, paid: r.plan === "PAID", version: r.appVersion, seen: r.lastSeenAt })) });
});

router.put("/cc/people/:id", requireCcUser, async (req: CcRequest, res) => {
  if (!isOwner(req.cc!.id)) return res.status(403).json({ error: "Only the owner can change this." });
  const paid = (req.body ?? {}).paid;
  if (typeof paid !== "boolean") return res.status(400).json({ error: "paid must be true or false" });
  const r = await prisma.ccUser.updateMany({ where: { id: req.params.id }, data: { plan: paid ? "PAID" : "FREE" } });
  if (!r.count) return res.status(404).json({ error: "That person isn't on the list any more." });
  res.json({ ok: true });
});

// ---- Teach & share: the owner's app pushes what it learned (unlock squares, name fixes), every app picks it up ----
router.get("/cc/teach", requireCcUser, async (req: CcRequest, res) => {
  if (!(await ccAllowed(req, res))) return;
  const row = await prisma.ccSetting.findUnique({ where: { id: "main" }, select: { teach: true, teachAt: true, teachVer: true } }).catch(() => null);
  let pack: unknown = null;
  try { pack = row?.teach ? JSON.parse(row.teach) : null; } catch { pack = null; }
  const ver = row?.teachVer ?? 0;
  // remember which push this person's app has, for the owner's "Everyone's apps" list
  if (pack && ver) await prisma.ccUser.update({ where: { discordUserId: req.cc!.id }, data: { teachVer: ver, teachAt: new Date() } }).catch(() => {});
  res.json({ pack, ver, at: row?.teachAt ?? null });
});

router.put("/cc/teach", requireCcUser, async (req: CcRequest, res) => {
  if (!isOwner(req.cc!.id)) return res.status(403).json({ error: "Only the owner can push." });
  const P = (req.body ?? {}).pack as { v?: unknown; learn?: unknown; map?: unknown; alias?: unknown } | null;
  if (!P || typeof P !== "object") return res.status(400).json({ error: "Nothing to push." });
  const map = P.map as { layout?: unknown; nodes?: unknown } | null | undefined;
  if (map != null && (typeof map !== "object" || !Array.isArray(map.layout) || typeof map.nodes !== "object" || map.nodes === null)) return res.status(400).json({ error: "The unlock squares look broken." });
  if (P.alias != null && (typeof P.alias !== "object" || Array.isArray(P.alias))) return res.status(400).json({ error: "The name fixes look broken." });
  const text = JSON.stringify({ v: 1, learn: P.learn !== false, map: map ?? null, alias: P.alias ?? null });
  if (text.length > 400_000) return res.status(400).json({ error: "That's too big to push." });
  const old = await prisma.ccSetting.findUnique({ where: { id: "main" }, select: { teachVer: true } }).catch(() => null);
  const ver = (old?.teachVer ?? 0) + 1;
  const data = { teach: text, teachAt: new Date(), teachVer: ver };
  await prisma.ccSetting.upsert({ where: { id: "main" }, create: { id: "main", ...data }, update: data });
  // the owner's own app has it already
  await prisma.ccUser.update({ where: { discordUserId: req.cc!.id }, data: { teachVer: ver, teachAt: new Date() } }).catch(() => {});
  res.json({ ok: true, ver });
});

// Whose app has the newest push (owner only).
router.get("/cc/teach/apps", requireCcUser, async (req: CcRequest, res) => {
  if (!isOwner(req.cc!.id)) return res.status(403).json({ error: "Only the owner can see this." });
  const [row, users] = await Promise.all([
    prisma.ccSetting.findUnique({ where: { id: "main" }, select: { teachVer: true } }).catch(() => null),
    prisma.ccUser.findMany({ where: { OR: [{ approved: true }, { discordUserId: req.cc!.id }] }, orderBy: { lastSeenAt: "desc" }, take: 200, select: { discordUserId: true, username: true, appVersion: true, lastSeenAt: true, teachVer: true, teachAt: true } }),
  ]);
  res.json({ ver: row?.teachVer ?? 0, apps: users.map((u) => ({ name: u.username, version: u.appVersion, seen: u.lastSeenAt, has: u.teachVer ?? 0, gotAt: u.teachAt, owner: isOwner(u.discordUserId) })) });
});

// ---- owner (dashboard) ----

router.get("/cc/users", requireAuthOnly, requireOwner, async (_req, res) => {
  const rows = await prisma.ccUser.findMany({ orderBy: [{ approved: "asc" }, { requestedAt: "desc" }] });
  res.json(rows.map((r) => ({ ...r, owner: isOwner(r.discordUserId) })));
});

// GitHub's own download count for the files on the release (resets when a new version is uploaded). Cached 10 min.
let ghCache: { at: number; body: { exe: number; updatedAt: string | null; version: string | null } | null } | null = null;
async function githubCounts() {
  if (ghCache && Date.now() - ghCache.at < 10 * 60e3) return ghCache.body;
  try {
    const r = await fetch("https://api.github.com/repos/Deputy-Spartan/Spartacus/releases/tags/collection-check", { headers: { "User-Agent": "Spartacus", Accept: "application/vnd.github+json" } });
    if (!r.ok) throw new Error(String(r.status));
    const j = (await r.json()) as { assets: Array<{ name: string; download_count: number; updated_at: string }> };
    // The installer was renamed from Collection-Check-Setup.exe in 1.3.7.
    const exe = j.assets.find((a) => a.name === "ROB-RUN-Tool-Setup.exe") ?? j.assets.find((a) => a.name === "Collection-Check-Setup.exe");
    let version: string | null = null;
    const yml = j.assets.find((a) => a.name === "latest.yml");
    if (yml) {
      const t = await fetch("https://github.com/Deputy-Spartan/Spartacus/releases/download/collection-check/latest.yml").then((x) => (x.ok ? x.text() : "")).catch(() => "");
      version = /^version:\s*(\S+)/m.exec(t)?.[1] ?? null;
    }
    ghCache = { at: Date.now(), body: { exe: exe?.download_count ?? 0, updatedAt: exe?.updated_at ?? null, version } };
  } catch {
    ghCache = { at: Date.now(), body: ghCache?.body ?? null };
  }
  return ghCache.body;
}

// Everything the control hub shows.
router.get("/cc/hub", requireAuthOnly, requireOwner, async (_req, res) => {
  const now = Date.now();
  const since30 = dayOf(new Date(now - 29 * 86400e3));
  const [users, days, downloads, events, settings, gh] = await Promise.all([
    prisma.ccUser.findMany({ orderBy: [{ approved: "asc" }, { requestedAt: "desc" }] }),
    prisma.ccDay.findMany({ where: { day: { gte: since30 } } }),
    prisma.ccDownloadDay.findMany({ orderBy: { day: "asc" } }),
    prisma.ccEvent.findMany({ orderBy: { at: "desc" }, take: 100 }),
    prisma.ccSetting.findUnique({ where: { id: "main" } }),
    githubCounts(),
  ]);
  const seenWithin = (ms: number) => users.filter((u) => u.lastSeenAt && now - u.lastSeenAt.getTime() < ms).length;

  // Per day for 30 days: people who used it, minutes, scans, average speed, downloads.
  const dl = new Map(downloads.map((d) => [d.day, d.count]));
  const daily = Array.from({ length: 30 }, (_, i) => {
    const day = dayOf(new Date(now - (29 - i) * 86400e3));
    const rows = days.filter((d) => d.day === day);
    const rc = rows.reduce((a, d) => a + d.readCount, 0), oc = rows.reduce((a, d) => a + d.openCount, 0);
    return {
      day,
      people: rows.filter((d) => d.minutes > 0).length,
      minutes: rows.reduce((a, d) => a + d.minutes, 0),
      scans: rows.reduce((a, d) => a + d.scans, 0),
      readMs: rc ? rows.reduce((a, d) => a + d.readMsSum, 0) / rc : null,
      openMs: oc ? rows.reduce((a, d) => a + d.openMsSum, 0) / oc : null,
      errors: rows.reduce((a, d) => a + d.errors, 0),
      downloads: dl.get(day) ?? 0,
    };
  });

  // Per person over 30 days.
  const per = new Map<string, { minutes: number; scans: number; readSum: number; readCount: number; openSum: number; openCount: number; ram: number; cpu: number; errors: number; days: number }>();
  for (const d of days) {
    const p = per.get(d.discordUserId) ?? { minutes: 0, scans: 0, readSum: 0, readCount: 0, openSum: 0, openCount: 0, ram: 0, cpu: 0, errors: 0, days: 0 };
    p.minutes += d.minutes; p.scans += d.scans; p.readSum += d.readMsSum; p.readCount += d.readCount; p.openSum += d.openMsSum; p.openCount += d.openCount;
    p.ram = Math.max(p.ram, d.ramMbMax); p.cpu = Math.max(p.cpu, d.cpuMax); p.errors += d.errors; if (d.minutes > 0) p.days++;
    per.set(d.discordUserId, p);
  }

  const versions: Record<string, number> = {};
  for (const u of users) if (u.appVersion && u.lastSeenAt && now - u.lastSeenAt.getTime() < 30 * 86400e3) versions[u.appVersion] = (versions[u.appVersion] ?? 0) + 1;

  const names = new Map(users.map((u) => [u.discordUserId, u.username]));
  res.json({
    summary: {
      signedIn: users.length,
      approved: users.filter((u) => u.approved || isOwner(u.discordUserId)).length,
      waiting: users.filter((u) => !u.approved && !isOwner(u.discordUserId)).length,
      onlineNow: seenWithin(12 * 60e3),
      today: seenWithin(24 * 3600e3),
      week: seenWithin(7 * 86400e3),
      month: seenWithin(30 * 86400e3),
      downloadsTotal: downloads.reduce((a, d) => a + d.count, 0),
      downloads30: daily.reduce((a, d) => a + d.downloads, 0),
      minutes30: daily.reduce((a, d) => a + d.minutes, 0),
      scans30: daily.reduce((a, d) => a + d.scans, 0),
      errors30: daily.reduce((a, d) => a + d.errors, 0),
    },
    github: gh,
    latestVersion: gh?.version ?? null,
    versions,
    daily,
    users: users.map((u) => {
      const p = per.get(u.discordUserId);
      return {
        ...u, owner: isOwner(u.discordUserId),
        month: p ? { minutes: p.minutes, scans: p.scans, days: p.days, readMs: p.readCount ? p.readSum / p.readCount : null, openMs: p.openCount ? p.openSum / p.openCount : null, ramMb: p.ram, cpu: p.cpu, errors: p.errors } : null,
      };
    }),
    events: events.map((e) => ({ ...e, username: names.get(e.discordUserId) ?? e.discordUserId })),
    settings: settings ?? { paused: false, pauseText: null, message: null, minVersion: null, announceOn: false, announceGuildId: null, announceChannelId: null, announcePingRoleId: null, suggestChannelId: null, whatsNew: null, lastNotes: null, lastAnnounced: null, lastAnnouncedAt: null, announceNow: false, announceError: null, announcePin: false, lastPostId: null, announcePostLink: null, announceNoReplies: false, announceReplyDm: true },
  });
});

router.patch("/cc/settings", requireAuthOnly, requireOwner, async (req, res) => {
  const b = (req.body ?? {}) as Record<string, unknown>;
  const text = (v: unknown, max: number) => (typeof v === "string" && v.trim() ? v.trim().slice(0, max) : null);
  const data: { paused?: boolean; pauseText?: string | null; message?: string | null; minVersion?: string | null } = {};
  if (typeof b.paused === "boolean") data.paused = b.paused;
  if ("pauseText" in b) data.pauseText = text(b.pauseText, 300);
  if ("message" in b) data.message = text(b.message, 500);
  if ("minVersion" in b) {
    const v = text(b.minVersion, 20);
    if (v && !/^\d+\.\d+\.\d+$/.test(v)) return res.status(400).json({ error: "Version looks like 1.1.3" });
    data.minVersion = v;
  }
  // Discord update post.
  const post: Record<string, unknown> = {};
  const snow = (v: unknown) => (typeof v === "string" && /^\d{17,20}$/.test(v) ? v : null);
  if ("announceGuildId" in b) post.announceGuildId = snow(b.announceGuildId);
  if ("announceChannelId" in b) {
    post.announceChannelId = snow(b.announceChannelId);
    post.announcePostLink = null;
  }
  // Updates inside an existing forum post: a link like discord.com/channels/<server>/<post>.
  if ("announcePostLink" in b) {
    const m = typeof b.announcePostLink === "string" ? /discord(?:app)?\.com\/channels\/(\d{17,20})\/(\d{17,20})/.exec(b.announcePostLink) : null;
    if (b.announcePostLink && !m) return res.status(400).json({ error: "That doesn't look like a Discord post link. Open the post, tap ⋯ › Copy Link, and paste it." });
    if (m) Object.assign(post, { announceGuildId: m[1], announceChannelId: m[2], announcePostLink: `https://discord.com/channels/${m[1]}/${m[2]}` });
    else post.announcePostLink = null;
  }
  if ("announcePingRoleId" in b) post.announcePingRoleId = snow(b.announcePingRoleId);
  if ("suggestChannelId" in b) post.suggestChannelId = snow(b.suggestChannelId);
  if ("whatsNew" in b) post.whatsNew = text(b.whatsNew, 1500);
  if (typeof b.announcePin === "boolean") post.announcePin = b.announcePin;
  if (typeof b.announceNoReplies === "boolean") post.announceNoReplies = b.announceNoReplies;
  if (typeof b.announceReplyDm === "boolean") post.announceReplyDm = b.announceReplyDm;
  if (typeof b.announceNow === "boolean") {
    post.announceNow = b.announceNow;
    if (b.announceNow) post.announceError = null;
  }
  if (typeof b.announceOn === "boolean") {
    post.announceOn = b.announceOn;
    // Turning it on doesn't re-post the version that's already out.
    if (b.announceOn) {
      const cur = await prisma.ccSetting.findUnique({ where: { id: "main" }, select: { lastAnnounced: true } }).catch(() => null);
      if (!cur?.lastAnnounced) post.lastAnnounced = (await githubCounts())?.version ?? null;
    }
  }
  Object.assign(data, post);
  const row = await prisma.ccSetting.upsert({ where: { id: "main" }, create: { id: "main", ...data }, update: data });
  settingsCache = null;
  res.json(row);
});

router.patch("/cc/users/:id", requireAuthOnly, requireOwner, async (req, res) => {
  const { approved, note, plan } = req.body as { approved?: boolean; note?: string | null; plan?: string };
  const before = await prisma.ccUser.findUnique({ where: { id: req.params.id } });
  if (!before) return res.status(404).json({ error: "Not found" });
  if (plan !== undefined) {
    if (plan !== "FREE" && plan !== "PAID") return res.status(400).json({ error: "plan must be FREE or PAID" });
    const row = await prisma.ccUser.update({ where: { id: before.id }, data: { plan } });
    if (typeof approved !== "boolean" && note === undefined) return res.json(row);
  }
  if (note !== undefined) {
    const row = await prisma.ccUser.update({ where: { id: before.id }, data: { note: typeof note === "string" && note.trim() ? note.trim().slice(0, 300) : null } });
    if (typeof approved !== "boolean") return res.json(row);
  }
  if (typeof approved !== "boolean") return res.status(400).json({ error: "approved must be true or false" });
  const row = await prisma.ccUser.update({ where: { id: before.id }, data: { approved, approvedAt: approved ? new Date() : null } });
  if (approved && !before.approved) {
    sendDirectMessage(row.discordUserId, {
      embeds: [{ color: 0x22c55e, title: "✅ ROB RUN Tool is ready", description: "You've been given access to ROB RUN Tool. Open the app (or press **Check again**) to start." }],
    }).catch(() => null);
  }
  res.json(row);
});

router.delete("/cc/users/:id", requireAuthOnly, requireOwner, async (req, res) => {
  const row = await prisma.ccUser.delete({ where: { id: req.params.id } }).catch(() => null);
  if (row) await prisma.ccDay.deleteMany({ where: { discordUserId: row.discordUserId } }).catch(() => null);
  res.status(204).send();
});

// Shared items on the control hub: see them with their pictures, take one back.
router.get("/cc/hub/items", requireAuthOnly, requireOwner, async (_req, res) => {
  const rows = await prisma.ccItem.findMany({ orderBy: { createdAt: "desc" } });
  res.json(rows.map(({ by: _by, ...r }) => r));
});

router.delete("/cc/hub/items/:id", requireAuthOnly, requireOwner, async (req, res) => {
  await prisma.ccItem.deleteMany({ where: { id: req.params.id } });
  res.status(204).send();
});

export default router;
