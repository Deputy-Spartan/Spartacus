// Game Intel: game data from MetaForge (metaforge.app, free API, no key) in
// Discord for every game MetaForge covers. /intel, a drop-down panel per
// game, each game locked to its own channels, plus ROB RUN's live server
// board, players-online channel and heist gear on alerts.
// MetaForge's rule: every place the data shows must link to metaforge.app.

export interface IntelSet {
  id: string; // short: it goes in Discord button ids
  label: string;
  emoji: string;
}
export interface IntelGame {
  id: string; // MetaForge's name for it (the URL path)
  code: string; // 2 letters, for Discord button ids
  name: string;
  emoji: string;
  color: number;
  sets: IntelSet[]; // what members can look up
  status?: string; // a live card: servers, realms or map events
}

export const INTEL_GAMES: IntelGame[] = [
  { id: "rob-run", code: "rr", name: "ROB RUN", emoji: "💰", color: 0xf26a1b, sets: [{ id: "heists", label: "Heists", emoji: "🏦" }, { id: "items", label: "Items", emoji: "🎒" }], status: "🖥️ Servers" },
  {
    id: "arc-raiders",
    code: "ar",
    name: "ARC Raiders",
    emoji: "🤖",
    color: 0xe8b33d,
    sets: [
      { id: "items", label: "Items", emoji: "🎒" },
      { id: "arcs", label: "ARC enemies", emoji: "🤖" },
      { id: "quests", label: "Quests", emoji: "📜" },
      { id: "traders", label: "Traders", emoji: "🛒" },
    ],
    status: "📅 Map events",
  },
  { id: "wardogs", code: "wd", name: "WARDOGS", emoji: "🐺", color: 0x8a9a5b, sets: [{ id: "db", label: "Gear & weapons", emoji: "🔫" }], status: "🖥️ Servers" },
  { id: "marathon", code: "mt", name: "Marathon", emoji: "🏃", color: 0x2bd9c5, sets: [{ id: "contracts", label: "Contracts", emoji: "📜" }] },
  {
    id: "gta-6",
    code: "g6",
    name: "GTA VI",
    emoji: "🌴",
    color: 0xff4fa3,
    sets: [
      { id: "db", label: "Database", emoji: "📚" },
      { id: "safes", label: "Safe codes", emoji: "🔐" },
    ],
  },
  { id: "aniimo", code: "an", name: "Aniimo", emoji: "🐾", color: 0x7bc96f, sets: [{ id: "db", label: "Database", emoji: "📚" }] },
  { id: "star-rupture", code: "sr", name: "StarRupture", emoji: "🌠", color: 0x9b6bff, sets: [{ id: "db", label: "Database", emoji: "📚" }] },
  { id: "runescape-dragonwilds", code: "rd", name: "RuneScape: Dragonwilds", emoji: "🐉", color: 0xc0392b, sets: [{ id: "db", label: "Database", emoji: "📚" }] },
  {
    id: "wow-forever",
    code: "wf",
    name: "WoW Forever",
    emoji: "⚔️",
    color: 0x3b82f6,
    sets: [
      { id: "items", label: "Items", emoji: "🎒" },
      { id: "quests", label: "Quests", emoji: "📜" },
    ],
    status: "🖥️ Realms",
  },
  { id: "farever", code: "fa", name: "Farever", emoji: "🗺️", color: 0x4fb3bf, sets: [], status: "🖥️ Servers" },
  { id: "archeage-chronicles", code: "ac", name: "ArcheAge Chronicles", emoji: "🛡️", color: 0xb08d57, sets: [], status: "🖥️ Servers" },
];

export const intelGame = (idOrCode: string) => INTEL_GAMES.find((g) => g.id === idOrCode || g.code === idOrCode) ?? null;
export const intelPage = (g: IntelGame) => `https://metaforge.app/${g.id}`;
export const INTEL_CREDIT = "Data from MetaForge · metaforge.app";

// ---- Settings ----

export interface IntelGameSettings {
  on: boolean;
  channelIds: string[]; // where it works; empty channels and categories = everywhere
  categoryIds: string[];
  panelChannelId: string | null; // the drop-down panel
  shareChannelId: string | null; // where 📢 Share posts; null = where it was tapped
}

export type RobRunRegion = "eu" | "na";
export const ROB_RUN_REGIONS: Array<{ id: RobRunRegion; name: string }> = [
  { id: "eu", name: "Europe" },
  { id: "na", name: "North America" },
];

export interface GameIntelSettings {
  games: Record<string, IntelGameSettings>;
  // ROB RUN extras
  boardChannelId: string | null;
  boardRegion: RobRunRegion;
  boardShow: number; // how many "servers with room" the board lists (0 = none)
  playersChannelId: string | null;
  playersFormat: string; // {count}
  alertGear: boolean;
  clanServer: ClanServer | null; // the server the clan plays on, starred everywhere
  serverPings: ServerPings;
}

// 🆕 Pings when new ROB RUN servers open, and a heads-up before the daily ones.
export type ServerPingKind = "ft" | "vet";
export interface ServerPings {
  on: boolean;
  channelId: string | null;
  roleId: string | null; // null = post without a ping
  regions: RobRunRegion[];
  kinds: ServerPingKind[];
  headsUp: boolean; // a post before the scheduled daily opening
  headsUpMins: 15 | 30 | 60;
  optIn: boolean; // a 🔔 Notify me button that gives or takes the ping role
  cleanup: boolean; // delete a ping once its server has closed
}
export const SERVER_PINGS_DEFAULTS: ServerPings = { on: false, channelId: null, roleId: null, regions: ["na"], kinds: ["vet"], headsUp: true, headsUpMins: 30, optIn: true, cleanup: false };

export function cleanServerPings(v: unknown): ServerPings {
  const b = (v && typeof v === "object" ? v : {}) as Record<string, unknown>;
  const d = SERVER_PINGS_DEFAULTS;
  const pick = <T extends string>(x: unknown, ok: readonly T[], fallback: T[]) => {
    const list = [...new Set((Array.isArray(x) ? x : []).filter((y): y is T => ok.includes(y as T)))];
    return list.length ? list : fallback;
  };
  const mins = Number(b.headsUpMins);
  return {
    on: typeof b.on === "boolean" ? b.on : d.on,
    channelId: snowflake(b.channelId),
    roleId: snowflake(b.roleId),
    regions: pick<RobRunRegion>(b.regions, ["eu", "na"], d.regions),
    kinds: pick<ServerPingKind>(b.kinds, ["ft", "vet"], d.kinds),
    headsUp: typeof b.headsUp === "boolean" ? b.headsUp : d.headsUp,
    headsUpMins: mins === 15 || mins === 60 ? mins : 30,
    optIn: typeof b.optIn === "boolean" ? b.optIn : d.optIn,
    cleanup: typeof b.cleanup === "boolean" ? b.cleanup : d.cleanup,
  };
}

export interface ClanServer {
  region: RobRunRegion;
  id: number;
  name: string;
}

export const INTEL_PLACES_MAX = 25;
export const BOARD_SHOW_PICKS = [0, 3, 5, 8, 12] as const;
export const BOARD_SHOW_DEFAULT = 5;
export const PLAYERS_FORMAT = "🎮 ROB RUN: {count} playing";

const snowflake = (v: unknown) => (typeof v === "string" && /^\d{15,25}$/.test(v) ? v : null);
const ids = (v: unknown) => [...new Set((Array.isArray(v) ? v : []).map(snowflake).filter((x): x is string => !!x))].slice(0, INTEL_PLACES_MAX);

export function cleanGameIntel(b: Record<string, unknown>): GameIntelSettings {
  const raw = (b.games && typeof b.games === "object" ? b.games : {}) as Record<string, Record<string, unknown> | undefined>;
  const games: Record<string, IntelGameSettings> = {};
  for (const g of INTEL_GAMES) {
    const x = raw[g.id] ?? {};
    games[g.id] = {
      on: typeof x.on === "boolean" ? x.on : g.id === "rob-run", // the clan's game starts on
      channelIds: ids(x.channelIds),
      categoryIds: ids(x.categoryIds),
      panelChannelId: snowflake(x.panelChannelId),
      shareChannelId: snowflake(x.shareChannelId),
    };
  }
  const f = typeof b.playersFormat === "string" ? b.playersFormat.replace(/\s+/g, " ").trim().slice(0, 90) : "";
  const show = Number(b.boardShow);
  return {
    games,
    boardChannelId: snowflake(b.boardChannelId),
    boardRegion: b.boardRegion === "na" ? "na" : "eu",
    boardShow: b.boardShow != null && Number.isInteger(show) ? Math.min(12, Math.max(0, show)) : BOARD_SHOW_DEFAULT,
    playersChannelId: snowflake(b.playersChannelId),
    playersFormat: f.includes("{count}") ? f : PLAYERS_FORMAT,
    alertGear: b.alertGear !== false,
    clanServer: cleanClanServer(b.clanServer),
    serverPings: cleanServerPings(b.serverPings),
  };
}

function cleanClanServer(v: unknown): ClanServer | null {
  const c = (v && typeof v === "object" ? v : {}) as Record<string, unknown>;
  const id = Number(c.id);
  const name = typeof c.name === "string" ? c.name.trim().slice(0, 80) : "";
  if (!Number.isInteger(id) || id <= 0 || !name) return null;
  return { region: c.region === "na" ? "na" : "eu", id, name };
}

// The channel name with the count filled in, kept to Discord's 100 characters.
export const playersChannelName = (format: string, count: number) => format.replace("{count}", count.toLocaleString("en-US")).slice(0, 100);

// Can this game be looked up here? `parents` are the channel's parent and
// its category (a thread: its channel, then that channel's category).
export function intelAllowed(g: IntelGameSettings | undefined, channelId: string | null, parents: Array<string | null | undefined>) {
  if (!g?.on) return false;
  if (!g.channelIds.length && !g.categoryIds.length) return true;
  const here = [channelId, ...parents].filter((x): x is string => !!x);
  return here.some((id) => g.channelIds.includes(id) || g.categoryIds.includes(id));
}

// The hidden message for a lookup in the wrong channel.
export function intelWrongPlace(game: IntelGame, g: IntelGameSettings) {
  if (!g.on) return `🔒 **${game.name}** lookups are turned off in this server.`;
  const where = [...g.channelIds.map((id) => `<#${id}>`), ...g.categoryIds.map((id) => `any channel in <#${id}>`)];
  const list = where.length > 1 ? `${where.slice(0, -1).join(", ")} or ${where[where.length - 1]}` : where[0];
  return `🔒 **${game.name}** lookups only work in ${list}. Head over there and try again.`;
}

// ---- Any game's data as lookup entries ----

export interface IntelEntry {
  id: string; // ≤ 60 characters, unique in its set
  name: string;
  cat: string; // the group it's in ("Weapons", "Quest Items")
  desc: string;
  facts: Array<[string, string]>;
  image: string | null;
  hint?: string; // a short line under its name in lists
  raw?: unknown; // kept only where the bot has its own card (ROB RUN)
}

export const words = (s: string | null | undefined) =>
  (s ?? "")
    .replace(/([a-z])([A-Z])/g, "$1 $2")
    .replace(/[_-]+/g, " ")
    .replace(/\s+/g, " ")
    .trim()
    .replace(/^\w/, (c) => c.toUpperCase());

const slug = (s: string) =>
  s
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-|-$/g, "");

const NOISE = /^(id|key|slug|tab|name|description|status|type_ui|order|sort_order|dex_number)$|(_id|Id|_ids|Ids)$|icon|image|portrait|banner|gallery|path|internal|created|updated|url|^lat$|^lng$|nodeId|map_?points|guide|article|flavor|^extra$|videos?$|youtube|^bg$|segments|sequences|marker|locations$|^is_?(confirmed|visible)$|manifest|position|source_?subcategory|tier_?source|^quality$/i;
const PLAIN = (v: unknown) => typeof v === "string" || typeof v === "number" || typeof v === "boolean";
const isNamed = (x: unknown): x is Record<string, unknown> => !!x && typeof x === "object" && !Array.isArray(x) && typeof (x as { name?: unknown }).name === "string" && !!(x as { name: string }).name.trim();
const show = (v: unknown): string | null => {
  if (typeof v === "number") return v ? v.toLocaleString("en-US", { maximumFractionDigits: 2 }) : null;
  if (typeof v === "boolean") return v ? "Yes" : null;
  if (typeof v === "string") {
    const s = v.replace(/<[^>]+>/g, "").trim();
    return s && s.length <= 300 && !/^[A-Z]\w*\.[A-Z][\w.]*$/.test(s) ? s : null;
  }
  return null;
};

function factsOf(x: Record<string, unknown>, catKey: string | null, desc: string): Array<[string, string]> {
  const out: Array<[string, string]> = [];
  for (const [k, v] of Object.entries(x)) {
    if (out.length >= 10) break;
    if (NOISE.test(k) || k === catKey || v == null) continue;
    let value: string | null = null;
    if (PLAIN(v)) value = show(v);
    else if (Array.isArray(v)) {
      const parts = v.map((y) => (PLAIN(y) ? show(y) : isNamed(y) ? (y.name as string) : isNamed((y as { item?: unknown })?.item) ? ((y as { item: { name: string } }).item.name as string) : null)).filter((y): y is string => !!y);
      if (parts.length) value = parts.slice(0, 8).join(", ") + (parts.length > 8 ? ` +${parts.length - 8} more` : "");
    } else if (typeof v === "object") {
      const o = v as Record<string, unknown>;
      if (isNamed(o)) value = o.name as string;
      else {
        const lines = Object.entries(o)
          .filter(([kk, vv]) => PLAIN(vv) && !NOISE.test(kk) && show(vv))
          .slice(0, 8)
          .map(([kk, vv]) => `${words(kk)}: ${show(vv)}`);
        if (lines.length) value = lines.join("\n");
      }
    }
    if (value && value !== desc) out.push([words(k), value.slice(0, 1000)]);
  }
  return out;
}

const GENERIC = /^(data|entries|items|list|results|subcategories|tabs|\d+)$/i;
const CAT_KEYS = ["tab", "category", "item_type", "subcategory", "kind", "type"];

// Finds every list of named things in a MetaForge answer, however it's
// shaped (an array, tabs of arrays, keyed objects…), and turns each into an
// entry with a short list of facts.
export function intelEntries(json: unknown, skip?: RegExp, iconUrl?: (x: Record<string, unknown>) => string | null): IntelEntry[] {
  const lists: Array<{ path: string[]; items: Record<string, unknown>[] }> = [];
  const walk = (v: unknown, path: string[], depth: number) => {
    if (depth > 5 || !v || typeof v !== "object") return;
    if (skip && skip.test(path.join("."))) return;
    const vals = Array.isArray(v) ? v : Object.values(v);
    const named = vals.filter(isNamed);
    if (named.length && named.length >= vals.length * 0.8) return void lists.push({ path, items: named });
    for (const [k, x] of Object.entries(v)) walk(x, [...path, k], depth + 1);
  };
  walk(json, [], 0);
  const many = lists.length > 1;
  const used = new Set<string>();
  const out: IntelEntry[] = [];
  for (const l of lists) {
    const pathCat = [...l.path].reverse().find((p) => !GENERIC.test(p));
    for (const x of l.items) {
      const name = (x.name as string).replace(/^"|"$/g, "").trim().slice(0, 100);
      const catKey = CAT_KEYS.find((k) => typeof x[k] === "string" && (x[k] as string).trim()) ?? null;
      const cat = words((many && pathCat) || (catKey ? (x[catKey] as string) : pathCat) || "Other").slice(0, 80);
      let id = slug(String(x.slug ?? x.id ?? x.key ?? name)).slice(0, 56) || "x";
      if (used.has(id)) {
        let n = 2;
        while (used.has(`${id}-${n}`)) n++;
        id = `${id}-${n}`;
      }
      used.add(id);
      const descRaw = [x.description, x.text, x.effect, x.subtitle, x.notes, x.note].find((d) => typeof d === "string" && d.trim()) as string | undefined;
      const image = [x.image, x.icon, x.image_url, x.portrait].find((u) => typeof u === "string" && /^https:\/\//.test(u)) as string | undefined;
      const desc = (descRaw ?? "").replace(/<[^>]+>/g, "").replace(/\s+\n/g, "\n").trim();
      out.push({
        id,
        name,
        cat,
        desc: desc.slice(0, 600),
        facts: factsOf(x, many ? null : catKey, desc),
        image: image ?? iconUrl?.(x) ?? null,
      });
    }
  }
  return out;
}

// A small picture for an entry, for games whose data names the file without
// its address. (Aniimo and Marathon pictures have no public address.)
const STATIC = "https://static.metaforge.app";
const file = (x: Record<string, unknown>) => (typeof x.icon === "string" && /^[\w./-]{2,160}$/.test(x.icon) ? x.icon : null);
export const INTEL_ICONS: Record<string, (x: Record<string, unknown>) => string | null> = {
  "rob-run": (x) => (file(x) ? `${STATIC}/rob-run/items/${file(x)}.webp` : null),
  "gta-6": (x) => {
    const f = [x.icon, x.thumb, x.image].find((v) => typeof v === "string" && /^gta-6\/[\w./-]+\.(webp|png|jpg)$/.test(v)) as string | undefined;
    return f ? `${STATIC}/${f}` : null;
  },
  "star-rupture": (x) => (file(x) ? `${STATIC}/star-rupture/icons/${file(x)}` : null),
  wardogs: (x) => (file(x) ? `${STATIC}/wardogs/icons/${file(x)}.webp` : null),
  "wow-forever": (x) => (file(x) ? `${STATIC}/wow-forever/icons/${file(x)}.webp` : null),
  "runescape-dragonwilds": (x) => (file(x) ? `${STATIC}/dragonwilds/icons/${file(x)}.png` : null),
};

const norm = (s: string) =>
  s
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, " ")
    .trim();

// Best matches for a typed name (for Discord's type-ahead): starts-with first.
export function matchNames<T extends { name: string }>(list: T[], typed: string, max = 25): T[] {
  const q = norm(typed);
  if (!q) return list.slice(0, max);
  const starts: T[] = [];
  const has: T[] = [];
  for (const x of list) {
    const n = norm(x.name);
    if (n.startsWith(q)) starts.push(x);
    else if (n.includes(q)) has.push(x);
    if (starts.length >= max) break;
  }
  return [...starts, ...has].slice(0, max);
}

// The groups in a set, in the order they first show up.
export const intelCats = (entries: IntelEntry[]) => [...new Set(entries.map((e) => e.cat))];
