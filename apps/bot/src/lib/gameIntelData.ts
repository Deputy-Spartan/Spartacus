import { INTEL_ICONS, intelEntries, intelGame, shortCash, words, type IntelEntry, type RobRunClosed, type RobRunHeist, type RobRunItem, type RobRunRegion, type RobRunServer, type RobRunWeapon } from "@spartacus/shared";

// Game data from MetaForge's free API (no key, 20 requests a minute per IP).
// MetaForge asks for caching on our side: game databases are kept for 6
// hours (they change with patches), live numbers for 5 minutes, searches for
// an hour. A failed fetch keeps the last good copy. Every call goes through
// one limiter that stays under 15 a minute, so the bot never gets blocked;
// when it's spent, lookups use what's cached.

const BASE = "https://metaforge.app/api";
const HEADERS = { "User-Agent": "Spartacus Discord bot (Game Intel)", Accept: "application/json" };
const LONG = 6 * 3600_000;
const SHORT = 5 * 60_000;
const HOUR = 3600_000;
const PER_MINUTE = 15;

const cache = new Map<string, { at: number; value: unknown }>();
const inFlight = new Map<string, Promise<unknown>>();
const calls: number[] = [];

function takeTurn() {
  const now = Date.now();
  while (calls.length && now - calls[0] > 60_000) calls.shift();
  if (calls.length >= PER_MINUTE) return false;
  calls.push(now);
  return true;
}

// Kept for `ttl`; one load at a time per key; a failed load keeps the last good copy.
async function cached<T>(key: string, ttl: number, load: () => Promise<T>): Promise<T> {
  const hit = cache.get(key);
  if (hit && Date.now() - hit.at < ttl) return hit.value as T;
  const running = inFlight.get(key);
  if (running) return running as Promise<T>;
  const job = (async () => {
    try {
      const value = await load();
      cache.set(key, { at: Date.now(), value });
      if (cache.size > 400) for (const [k, v] of cache) if (Date.now() - v.at > LONG) cache.delete(k); // old searches
      return value;
    } catch (err) {
      if (hit) return hit.value as T; // the last good copy
      throw err;
    } finally {
      inFlight.delete(key);
    }
  })();
  inFlight.set(key, job);
  return job;
}

async function rawJson(path: string): Promise<unknown> {
  if (!takeTurn()) throw new Error("MetaForge is busy. Try again in a minute.");
  const res = await fetch(`${BASE}${path}`, { headers: HEADERS, signal: AbortSignal.timeout(30_000) });
  if (!res.ok) throw new Error(`MetaForge said ${res.status}`);
  return res.json();
}

const get = <T>(path: string, ttl: number, pick: (json: unknown) => T) => cached(path, ttl, async () => pick(await rawJson(path)));

// Waits at most `ms` for data, so Discord's 3-second type-ahead never times out.
export const within = <T>(p: Promise<T>, ms: number) => Promise.race([p, new Promise<null>((ok) => setTimeout(() => ok(null), ms))]).catch(() => null);

const list = <T>(json: unknown, key: string): T[] => {
  const v = json && typeof json === "object" ? (json as Record<string, unknown>)[key] : null;
  return Array.isArray(v) ? (v.filter((x) => x && typeof x === "object" && typeof (x as { name?: unknown }).name === "string") as T[]) : [];
};

// ---- ROB RUN ----

export const robRunHeists = () => get("/rob-run/heists", LONG, (j) => list<RobRunHeist>(j, "heists"));
export const robRunWeapons = () => get("/rob-run/weapons", LONG, (j) => list<RobRunWeapon>(j, "weapons"));
export const robRunItems = () =>
  get("/rob-run/items", LONG, (j) => ({
    items: list<RobRunItem>(j, "items"),
    categories: ((j as { categories?: Record<string, string> })?.categories ?? {}) as Record<string, string>,
  }));
export const robRunPlayers = () =>
  get("/rob-run/players", SHORT, (j) => {
    const n = (j as { players?: unknown })?.players;
    return typeof n === "number" ? n : null;
  });

export interface RobRunServers {
  regions: Array<{ id: string; name: string; count: number; nextScheduledTs?: number | null }>;
  types: Array<{ id: string; name: string; count: number }>;
  maintenance: { active?: boolean; notice?: string | null } | null;
  servers: RobRunServer[]; // every page of both kinds
  closed: RobRunClosed[];
  at: number;
}

// Waits for a free turn (the server lists take many pages).
async function waitTurn() {
  for (let n = 0; n < 120; n++) {
    if (takeTurn()) return;
    await new Promise((ok) => setTimeout(ok, 1000));
  }
  throw new Error("MetaForge is busy. Try again in a minute.");
}

async function loadServers(region: RobRunRegion): Promise<RobRunServers> {
  const arr = <T>(v: unknown) => (Array.isArray(v) ? (v as T[]) : []);
  const servers: RobRunServer[] = [];
  let head: Record<string, unknown> = {};
  for (const kind of ["first-timers", "veterans"]) {
    for (let page = 1, pages = 1; page <= Math.min(pages, 40); page++) {
      await waitTurn();
      const res = await fetch(`${BASE}/rob-run/servers?region=${region}&type=${kind}&page=${page}`, { headers: HEADERS, signal: AbortSignal.timeout(20_000) });
      if (!res.ok) throw new Error(`MetaForge said ${res.status}`);
      const j = ((await res.json()) ?? {}) as Record<string, unknown>;
      if (kind === "first-timers" && page === 1) head = j;
      pages = typeof j.pages === "number" ? j.pages : 1;
      for (const s of arr<Record<string, unknown>>(j.servers)) {
        if (typeof s.name !== "string" || typeof s.id !== "number") continue;
        servers.push({ id: s.id, name: s.name, occupancy: Number(s.occupancy) || 0, startTs: Number(s.startTs) || 0, scheduled: !!s.scheduled, fullAt: typeof s.fullAt === "number" ? s.fullAt : null, wipes: Number(s.wipes) || 0, vet: kind === "veterans" });
      }
    }
  }
  const reg = (head.region ?? {}) as { closed?: unknown };
  return {
    regions: arr(head.regions),
    types: arr(head.types),
    maintenance: (head.maintenance as RobRunServers["maintenance"]) ?? null,
    servers,
    closed: arr<RobRunClosed>(reg.closed).filter((c) => c && typeof c.name === "string"),
    at: Date.now(),
  };
}

// The newest servers of one kind (page 1 is newest first) and when the next
// scheduled ones open. Light enough for the new-server pings to check often.
export const robRunNewest = (region: RobRunRegion, kind: "ft" | "vet") =>
  get(`/rob-run/servers?region=${region}&type=${kind === "vet" ? "veterans" : "first-timers"}&page=1`, 4 * 60_000, (j) => {
    const o = (j ?? {}) as Record<string, unknown>;
    const reg = (o.region ?? {}) as { nextScheduledTs?: unknown };
    const servers: RobRunServer[] = [];
    for (const s of Array.isArray(o.servers) ? (o.servers as Array<Record<string, unknown>>) : []) {
      if (!s || typeof s.name !== "string" || typeof s.id !== "number") continue;
      servers.push({ id: s.id, name: s.name, occupancy: Number(s.occupancy) || 0, startTs: Number(s.startTs) || 0, scheduled: !!s.scheduled, fullAt: typeof s.fullAt === "number" ? s.fullAt : null, wipes: Number(s.wipes) || 0, vet: kind === "vet" });
    }
    const maint = (o.maintenance ?? null) as { active?: boolean } | null;
    return { servers, next: typeof reg.nextScheduledTs === "number" ? reg.nextScheduledTs : null, maintenance: !!maint?.active };
  });

// Every server in a region. A list under 10 minutes old is used as is; an
// older one is still answered with right away while a fresh one loads.
const serverLists = new Map<RobRunRegion, RobRunServers>();
const serverJobs = new Map<RobRunRegion, Promise<RobRunServers>>();
export async function robRunServers(region: RobRunRegion): Promise<RobRunServers> {
  const have = serverLists.get(region);
  const fresh = have && Date.now() - have.at < 10 * 60_000;
  if (!fresh && !serverJobs.has(region)) {
    const job = loadServers(region)
      .then((x) => {
        serverLists.set(region, x);
        return x;
      })
      .finally(() => serverJobs.delete(region));
    job.catch(() => null);
    serverJobs.set(region, job);
  }
  if (have && Date.now() - have.at < 3 * 3600_000) return have;
  return serverJobs.get(region) ?? Promise.reject(new Error("MetaForge didn't answer."));
}
// ---- Every game's lookups ----

// A whole set at once, or (huge sets) a search per name typed.
type SetSource = { path: string; skip?: RegExp; pages?: number } | { search: (q: string) => string };

const SOURCES: Record<string, Record<string, SetSource>> = {
  "arc-raiders": {
    items: { path: "/arc-raiders/items?limit=1000", pages: 3 },
    arcs: { path: "/arc-raiders/arcs?limit=100&includeLoot=true" },
    quests: { path: "/arc-raiders/quests?limit=100", pages: 3 },
    traders: { path: "/arc-raiders/traders" },
  },
  wardogs: { db: { path: "/wardogs/database" } },
  marathon: { contracts: { path: "/marathon/contracts" } },
  "gta-6": { db: { path: "/gta-6/database", skip: /^game(\.|$)/ }, safes: { path: "/gta-6/safe-codes" } },
  aniimo: { db: { path: "/aniimo/database" } },
  "star-rupture": { db: { path: "/star-rupture/database" } },
  "runescape-dragonwilds": { db: { path: "/runescape-dragonwilds/database" } },
  "wow-forever": {
    items: { search: (q) => `/wow-forever/items/list?search=${encodeURIComponent(q)}` },
    quests: { search: (q) => `/wow-forever/db/quests?q=${encodeURIComponent(q)}` },
  },
};

export const isSearchSet = (gameId: string, setId: string) => !!SOURCES[gameId]?.[setId] && "search" in SOURCES[gameId][setId];

// Found by a search, kept so a pick from the list still opens later.
const searched = new Map<string, IntelEntry>();

async function robRunSet(setId: string): Promise<IntelEntry[]> {
  if (setId === "heists") {
    const heists = await robRunHeists();
    return [...heists]
      .sort((a, b) => (b.potential ?? 0) - (a.potential ?? 0))
      .map((h) => ({ id: h.slug.slice(0, 56), name: h.name, cat: "Heists", hint: [h.potential ? `Up to ${shortCash(h.potential)}` : "", words(h.type)].filter(Boolean).join(" · "), desc: h.description ?? "", facts: [], image: INTEL_ICONS["rob-run"]({ icon: h.bestFind?.icon ?? h.gear?.find((g) => g.icon)?.icon }), raw: h }));
  }
  const data = await robRunItems();
  return data.items.map((x) => ({ id: x.slug.slice(0, 56), name: x.name, cat: data.categories[x.category ?? ""] ?? (words(x.category) || "Other"), desc: x.text ?? "", facts: [], image: INTEL_ICONS["rob-run"]({ icon: x.icon }), raw: x }));
}

// Every entry in a set (a search set gives only what's been searched).
export async function intelSet(gameId: string, setId: string): Promise<IntelEntry[]> {
  if (gameId === "rob-run") return robRunSet(setId);
  const src = SOURCES[gameId]?.[setId];
  if (!src) return [];
  if ("search" in src) return [...searched.entries()].filter(([k]) => k.startsWith(`${gameId}|${setId}|`)).map(([, e]) => e);
  return cached(`set:${src.path}`, LONG, async () => {
    const first = await rawJson(src.path);
    const pages = [first];
    const total = (first as { pagination?: { totalPages?: number } })?.pagination?.totalPages ?? 1;
    for (let p = 2; p <= Math.min(total, src.pages ?? 1); p++) pages.push(await rawJson(`${src.path}&page=${p}`).catch(() => null));
    return intelEntries(pages.length > 1 ? { data: pages.flatMap((x) => (x as { data?: unknown[] })?.data ?? []) } : first, src.skip, INTEL_ICONS[gameId]);
  });
}

// Names matching what was typed, in a search set (asks MetaForge, 3+ letters).
export async function intelSearch(gameId: string, setId: string, q: string): Promise<IntelEntry[]> {
  const src = SOURCES[gameId]?.[setId];
  const text = q.trim().slice(0, 60).toLowerCase();
  if (!src || !("search" in src) || text.length < 3) return [];
  const found = await get(src.search(text), HOUR, (j) => intelEntries(j, undefined, INTEL_ICONS[gameId]));
  for (const e of found) searched.set(`${gameId}|${setId}|${e.id}`, e);
  if (searched.size > 5000) for (const k of [...searched.keys()].slice(0, 1000)) searched.delete(k);
  return found;
}

// One entry by id. A search-set entry the bot forgot (a restart) is found again by name.
export async function intelEntry(gameId: string, setId: string, id: string): Promise<IntelEntry | null> {
  if (isSearchSet(gameId, setId)) {
    const kept = searched.get(`${gameId}|${setId}|${id}`);
    if (kept) return kept;
    const again = await intelSearch(gameId, setId, id.replace(/-\d+$/, "").replace(/-/g, " ")).catch(() => []);
    return again.find((e) => e.id === id) ?? again[0] ?? null;
  }
  return (await intelSet(gameId, setId)).find((e) => e.id === id) ?? null;
}

// ---- Live cards (servers, realms, map events) ----

export const intelLive = (gameId: string) => {
  const path = { "arc-raiders": "/arc-raiders/events-schedule", wardogs: "/wardogs/server-status", "wow-forever": "/wow-forever/server-status", farever: "/farever/server-status", "archeage-chronicles": "/archeage-chronicles/server-status" }[gameId];
  return path ? get(path, SHORT, (j) => j) : Promise.resolve(null);
};

// Loads the turned-on games' sets ahead of time, slowly, so the first lookup is quick.
export async function warmIntel(gameIds: string[]) {
  for (const id of gameIds) {
    const g = intelGame(id);
    for (const s of g?.sets ?? []) {
      if (isSearchSet(id, s.id)) continue;
      await intelSet(id, s.id).catch(() => null);
      await new Promise((ok) => setTimeout(ok, 5000));
    }
  }
}
