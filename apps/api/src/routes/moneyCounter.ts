import { Router } from "express";
import { oneAtATime, prisma } from "@spartacus/db";
import {
  KD_STATE_KEY,
  MONEY_STATE_KEY,
  isCycleKind,
  applyOverlayAction,
  changeKd,
  cleanKd,
  cleanMoney,
  cleanOverlay,
  clampMoney,
  isOverlayKind,
  mergeOverlayLook,
  overlayStateKey,
  type CycleKind,
  type CycleMode,
  type OverlayKind,
} from "@spartacus/shared";
import { getBotClient } from "../lib/botClient";
import { loadVisibility, setShown } from "../lib/overlayVisibility";
import { hiddenOnOwn, loadCycle, saveCycle } from "../lib/overlayCycle";
import { requireAuth } from "../middleware/requireAuth";
import { requireGuildPermission } from "../middleware/requireGuildPermission";

const router = Router();

// Streaming › Money Counter and K/D Counter. Each lives in one StreamDeckState
// row (key "money" / "kd"), the same place the Stream Deck keys change it.

async function loadState(guildId: string, key: string) {
  const row = await prisma.streamDeckState.findUnique({ where: { guildId_key: { guildId, key } } });
  return row?.value;
}
async function saveState<T extends object>(guildId: string, key: string, value: T) {
  await prisma.streamDeckState.upsert({
    where: { guildId_key: { guildId, key } },
    create: { guildId, key, value: { ...value } },
    update: { value: { ...value } },
  });
  return value;
}
const validGuild = (id: string) => /^\d{5,25}$/.test(id);

// ---- Money ----
const loadMoney = async (guildId: string) => cleanMoney(await loadState(guildId, MONEY_STATE_KEY));

router.get("/guilds/:guildId/money-counter", requireAuth, requireGuildPermission, async (req, res) => {
  res.json(await loadMoney(req.params.guildId));
});

// The look only. The number is changed with /amount, so saving the look never
// undoes a Stream Deck press that happened a second earlier.
router.put("/guilds/:guildId/money-counter", requireAuth, requireGuildPermission, async (req, res) => {
  const g = req.params.guildId;
  res.json(await oneAtATime(`${g}:${MONEY_STATE_KEY}`, async () => saveState(g, MONEY_STATE_KEY, cleanMoney({ ...(req.body as object), amount: (await loadMoney(g)).amount }))));
});

// { add: 500 } or { set: 0 }
router.post("/guilds/:guildId/money-counter/amount", requireAuth, requireGuildPermission, async (req, res) => {
  const b = req.body as { add?: unknown; set?: unknown };
  const isSet = b.set !== undefined && Number.isFinite(Number(b.set));
  if (!isSet && !(b.add !== undefined && Number.isFinite(Number(b.add)))) return res.status(400).json({ error: "Type an amount." });
  const g = req.params.guildId;
  res.json(
    await oneAtATime(`${g}:${MONEY_STATE_KEY}`, async () => {
      const cur = await loadMoney(g);
      cur.amount = clampMoney(isSet ? Number(b.set) : cur.amount + Number(b.add));
      return saveState(g, MONEY_STATE_KEY, cur);
    }),
  );
});

router.get("/public/money-counter/:guildId", async (req, res) => {
  if (!validGuild(req.params.guildId)) return res.status(404).json({ error: "Not found" });
  res.set("Cache-Control", "no-store").json({ ...(await loadMoney(req.params.guildId)), hidden: await hiddenOnOwn(req.params.guildId, "money") });
});

// ---- Kills & deaths ----
const loadKd = async (guildId: string) => cleanKd(await loadState(guildId, KD_STATE_KEY));

router.get("/guilds/:guildId/kd-counter", requireAuth, requireGuildPermission, async (req, res) => {
  res.json(await loadKd(req.params.guildId));
});

// The look only; kills, deaths and the streak are kept as they are.
router.put("/guilds/:guildId/kd-counter", requireAuth, requireGuildPermission, async (req, res) => {
  const g = req.params.guildId;
  res.json(
    await oneAtATime(`${g}:${KD_STATE_KEY}`, async () => {
      const cur = await loadKd(g);
      return saveState(g, KD_STATE_KEY, cleanKd({ ...(req.body as object), kills: cur.kills, deaths: cur.deaths, streak: cur.streak }));
    }),
  );
});

// { stat: "kills" | "deaths" | "both", add: 1 } or { stat, set: 0 }
router.post("/guilds/:guildId/kd-counter/change", requireAuth, requireGuildPermission, async (req, res) => {
  const b = req.body as { stat?: unknown; add?: unknown; set?: unknown };
  const stat = b.stat === "deaths" ? "deaths" : b.stat === "both" ? "both" : "kills";
  let op: { set: number } | { add: number };
  if (b.set !== undefined && Number.isFinite(Number(b.set))) op = { set: Number(b.set) };
  else if (b.add !== undefined && Number.isFinite(Number(b.add)) && stat !== "both") op = { add: Number(b.add) };
  else return res.status(400).json({ error: "Type an amount." });
  const g = req.params.guildId;
  res.json(await oneAtATime(`${g}:${KD_STATE_KEY}`, async () => saveState(g, KD_STATE_KEY, changeKd(await loadKd(g), stat, op))));
});

router.get("/public/kd-counter/:guildId", async (req, res) => {
  if (!validGuild(req.params.guildId)) return res.status(404).json({ error: "Not found" });
  res.set("Cache-Control", "no-store").json({ ...(await loadKd(req.params.guildId)), hidden: await hiddenOnOwn(req.params.guildId, "kd") });
});

// ---- Game, Win/Loss, Timer, Goal, Challenge, Discord box, Latest follower ----
const loadOverlay = async (guildId: string, kind: OverlayKind) => cleanOverlay(kind, await loadState(guildId, overlayStateKey(kind)));

router.get("/guilds/:guildId/overlay/:kind", requireAuth, requireGuildPermission, async (req, res) => {
  if (!isOverlayKind(req.params.kind)) return res.status(404).json({ error: "No overlay like that." });
  res.json(await loadOverlay(req.params.guildId, req.params.kind));
});

// The look only; the numbers are kept as they are.
router.put("/guilds/:guildId/overlay/:kind", requireAuth, requireGuildPermission, async (req, res) => {
  const kind = req.params.kind;
  if (!isOverlayKind(kind)) return res.status(404).json({ error: "No overlay like that." });
  const g = req.params.guildId;
  res.json(await oneAtATime(`${g}:${overlayStateKey(kind)}`, async () => saveState(g, overlayStateKey(kind), mergeOverlayLook(kind, await loadOverlay(g, kind), req.body))));
});

router.post("/guilds/:guildId/overlay/:kind/action", requireAuth, requireGuildPermission, async (req, res) => {
  const kind = req.params.kind;
  if (!isOverlayKind(kind)) return res.status(404).json({ error: "No overlay like that." });
  const g = req.params.guildId;
  const next = await oneAtATime(`${g}:${overlayStateKey(kind)}`, async () => {
    const n = applyOverlayAction(kind, await loadOverlay(g, kind), (req.body ?? {}) as Record<string, unknown>);
    return "error" in n ? n : saveState(g, overlayStateKey(kind), n);
  });
  if ("error" in next) return res.status(400).json(next);
  res.json(next);
});

// Live member and online counts for the Discord box, asked of Discord at most
// once a minute per server.
const countCache = new Map<string, { at: number; members: number; online: number }>();
async function discordCounts(guildId: string) {
  const hit = countCache.get(guildId);
  if (hit && Date.now() - hit.at < 60_000) return hit;
  const client = getBotClient();
  const g = await client?.guilds.fetch({ guild: guildId, withCounts: true, force: true }).catch(() => null);
  const counts = { at: Date.now(), members: g?.approximateMemberCount ?? g?.memberCount ?? hit?.members ?? 0, online: g?.approximatePresenceCount ?? hit?.online ?? 0 };
  countCache.set(guildId, counts);
  return counts;
}
// The invite, if it's left empty: the Discord one from Streaming › Socials.
async function socialsInvite(guildId: string) {
  const row = await prisma.socialsOverlay.findUnique({ where: { guildId } }).catch(() => null);
  const d = (Array.isArray(row?.platforms) ? (row!.platforms as Array<{ id?: string; name?: string; url?: string }>) : []).find((p) => p.id === "discord");
  if (!d?.name && !d?.url) return "";
  return (d.url || `discord.gg/${String(d.name).replace(/^https?:\/\/(discord\.gg|discord\.com\/invite)\//, "")}`).replace(/^https?:\/\//, "");
}

// Public: OBS reads this every second. `now` lets the overlay line its clock
// up with the server's, so the timer is right even if the PC clock is off.
async function publicOverlay(guildId: string, kind: OverlayKind): Promise<Record<string, unknown>> {
  const st: Record<string, unknown> = { ...(await loadOverlay(guildId, kind)), now: Date.now() };
  if (kind === "discord") {
    const c = await discordCounts(guildId);
    st.members = c.members;
    st.online = c.online;
    if (!st.invite) st.invite = (await socialsInvite(guildId)) || "discord.gg/yourcode";
  }
  return st;
}

router.get("/public/overlay/:kind/:guildId", async (req, res) => {
  const kind = req.params.kind;
  if (!isOverlayKind(kind) || !validGuild(req.params.guildId)) return res.status(404).json({ error: "Not found" });
  res.set("Cache-Control", "no-store").json({ ...(await publicOverlay(req.params.guildId, kind)), hidden: await hiddenOnOwn(req.params.guildId, kind) });
});

// ---- Overlay cycle: counters and boxes taking turns in one spot ----
router.get("/guilds/:guildId/overlay-cycle", requireAuth, requireGuildPermission, async (req, res) => {
  res.json(await loadCycle(req.params.guildId));
});

// How it cycles, and the order. Which ones cycle is set with /mode.
router.put("/guilds/:guildId/overlay-cycle", requireAuth, requireGuildPermission, async (req, res) => {
  const g = req.params.guildId;
  const b = (req.body ?? {}) as Record<string, unknown>;
  res.json(
    await oneAtATime(`${g}:overlay-cycle`, async () => {
      const cur = await loadCycle(g);
      // A new order may only rearrange the ones already cycling.
      const order = Array.isArray(b.list) ? b.list.filter((k): k is CycleKind => isCycleKind(k) && cur.list.includes(k)) : [];
      const list = [...order, ...cur.list.filter((k) => !order.includes(k))];
      return saveCycle(g, { ...cur, ...b, list } as typeof cur);
    }),
  );
});

// { id, mode: "off" | "always" | "cycle" }. Off and Always are the show-on-stream switch.
router.post("/guilds/:guildId/overlay-cycle/mode", requireAuth, requireGuildPermission, async (req, res) => {
  const { id, mode } = (req.body ?? {}) as { id?: unknown; mode?: unknown };
  if (!isCycleKind(id)) return res.status(400).json({ error: "That overlay can't cycle." });
  if (mode !== "off" && mode !== "always" && mode !== "cycle") return res.status(400).json({ error: "Pick Off, Always or Cycle." });
  const g = req.params.guildId;
  const cycle = await oneAtATime(`${g}:overlay-cycle`, async () => {
    const cur = await loadCycle(g);
    const list = cur.list.filter((k) => k !== id);
    if ((mode as CycleMode) === "cycle") list.push(id);
    return saveCycle(g, { ...cur, list });
  });
  const visibility = await setShown(g, id, mode !== "off");
  res.json({ cycle, visibility });
});

// Public: the cycle source in OBS reads this every second. Every cycling
// overlay comes with its look and numbers, the same as its own feed.
router.get("/public/overlay-cycle/:guildId", async (req, res) => {
  const g = req.params.guildId;
  if (!validGuild(g)) return res.status(404).json({ error: "Not found" });
  const [cycle, vis] = await Promise.all([loadCycle(g), loadVisibility(g)]);
  const items = await Promise.all(
    cycle.list.map(async (kind) => ({
      kind,
      state: { ...(kind === "money" ? await loadMoney(g) : kind === "kd" ? await loadKd(g) : await publicOverlay(g, kind)), hidden: vis[kind] === false },
    })),
  );
  res.set("Cache-Control", "no-store").json({ ...cycle, items, hidden: vis.cycle === false, now: Date.now() });
});

export default router;
