import type { RobRunHeist, RobRunItem, RobRunRegion, RobRunWeapon } from "@spartacus/shared";

// ROB RUN data from MetaForge's free API (no key, 20 requests a minute per
// IP). MetaForge asks for caching on our side, so every list is kept in
// memory: heists, items and weapons for 6 hours (they change with game
// patches), players and servers for 5 minutes. A failed fetch keeps the last
// good copy, so a MetaForge hiccup doesn't break /heist.

const BASE = "https://metaforge.app/api/rob-run";
const HEADERS = { "User-Agent": "Spartacus Discord bot (ROB RUN Intel)", Accept: "application/json" };
const LONG = 6 * 3600_000;
const SHORT = 5 * 60_000;

const cache = new Map<string, { at: number; value: unknown }>();
const inFlight = new Map<string, Promise<unknown>>();

async function get<T>(path: string, ttl: number, pick: (json: unknown) => T): Promise<T> {
  const hit = cache.get(path);
  if (hit && Date.now() - hit.at < ttl) return hit.value as T;
  const running = inFlight.get(path);
  if (running) return running as Promise<T>;
  const job = (async () => {
    try {
      const res = await fetch(`${BASE}${path}`, { headers: HEADERS, signal: AbortSignal.timeout(15_000) });
      if (!res.ok) throw new Error(`MetaForge said ${res.status}`);
      const value = pick(await res.json());
      cache.set(path, { at: Date.now(), value });
      return value;
    } catch (err) {
      if (hit) return hit.value as T; // the last good copy
      throw err;
    } finally {
      inFlight.delete(path);
    }
  })();
  inFlight.set(path, job);
  return job;
}

const list = <T>(json: unknown, key: string): T[] => {
  const v = json && typeof json === "object" ? (json as Record<string, unknown>)[key] : null;
  return Array.isArray(v) ? (v.filter((x) => x && typeof x === "object" && typeof (x as { name?: unknown }).name === "string") as T[]) : [];
};

export const robRunHeists = () => get("/heists", LONG, (j) => list<RobRunHeist>(j, "heists"));
export const robRunWeapons = () => get("/weapons", LONG, (j) => list<RobRunWeapon>(j, "weapons"));
export const robRunItems = () =>
  get("/items", LONG, (j) => ({
    items: list<RobRunItem>(j, "items"),
    categories: ((j as { categories?: Record<string, string> })?.categories ?? {}) as Record<string, string>,
  }));
export const robRunPlayers = () =>
  get("/players", SHORT, (j) => {
    const n = (j as { players?: unknown })?.players;
    return typeof n === "number" ? n : null;
  });

export interface RobRunServers {
  regions: Array<{ id: string; name: string; count: number; nextScheduledTs?: number | null }>;
  types: Array<{ id: string; name: string; count: number }>;
  maintenance: { active?: boolean; notice?: string | null } | null;
  servers: Array<{ id: number; name: string; occupancy: number; startTs: number; scheduled?: boolean }>;
}
export const robRunServers = (region: RobRunRegion) =>
  get(`/servers?region=${region}`, SHORT, (j) => {
    const o = (j ?? {}) as Record<string, unknown>;
    const arr = <T>(v: unknown) => (Array.isArray(v) ? (v as T[]) : []);
    return {
      regions: arr(o.regions),
      types: arr(o.types),
      maintenance: (o.maintenance as RobRunServers["maintenance"]) ?? null,
      servers: arr<RobRunServers["servers"][number]>(o.servers).filter((s) => s && typeof s.name === "string"),
    } satisfies RobRunServers;
  });
