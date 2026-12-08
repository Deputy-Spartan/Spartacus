// ROB RUN Intel: ROB RUN game data from MetaForge (metaforge.app, free API,
// no key) in Discord: /heist, /item, a live server board, a players-online
// channel name and heist gear on Alert Buttons alerts.
// MetaForge's rule: every place the data shows must link to metaforge.app.

export const ROB_RUN_SOURCE = "https://metaforge.app/rob-run";
export const ROB_RUN_CREDIT = "Data from MetaForge · metaforge.app";

export type RobRunRegion = "eu" | "na";
export const ROB_RUN_REGIONS: Array<{ id: RobRunRegion; name: string }> = [
  { id: "eu", name: "Europe" },
  { id: "na", name: "North America" },
];

export interface RobRunSettings {
  boardChannelId: string | null; // the live server board
  boardRegion: RobRunRegion;
  playersChannelId: string | null; // a voice channel renamed to the player count
  playersFormat: string; // {count}
  alertGear: boolean; // Alert Buttons alerts for a heist show its gear
}

export const ROB_RUN_DEFAULTS: RobRunSettings = {
  boardChannelId: null,
  boardRegion: "eu",
  playersChannelId: null,
  playersFormat: "🎮 ROB RUN: {count} playing",
  alertGear: true,
};

const snowflake = (v: unknown) => (typeof v === "string" && /^\d{15,25}$/.test(v) ? v : null);

export function cleanRobRun(b: Record<string, unknown>): RobRunSettings {
  const f = typeof b.playersFormat === "string" ? b.playersFormat.replace(/\s+/g, " ").trim().slice(0, 90) : "";
  return {
    boardChannelId: snowflake(b.boardChannelId),
    boardRegion: b.boardRegion === "na" ? "na" : "eu",
    playersChannelId: snowflake(b.playersChannelId),
    playersFormat: f.includes("{count}") ? f : ROB_RUN_DEFAULTS.playersFormat,
    alertGear: b.alertGear !== false,
  };
}

// The channel name with the count filled in, kept to Discord's 100 characters.
export const playersChannelName = (format: string, count: number) => format.replace("{count}", count.toLocaleString("en-US")).slice(0, 100);

// ---- The data, as MetaForge sends it (only the parts the bot uses) ----

export interface RobRunGear {
  name: string;
  why?: string | null;
  role?: string | null;
}
export interface RobRunHeist {
  slug: string;
  name: string;
  type?: string;
  description?: string;
  gear?: RobRunGear[];
  usb?: number;
  security?: { cameras?: number; alarms?: number };
  potential?: number | null;
  guaranteed?: { cash?: [number, number] | null } | null;
  bestFind?: { name: string; sell?: number | null } | null;
  possible?: Array<{ name: string; sell?: number | null }>;
  openSeconds?: number | null;
  spots?: Array<{ type: string; count: number }>;
}
export interface RobRunItem {
  slug: string;
  name: string;
  category?: string;
  type?: string | null;
  tier?: number | null;
  rarity?: number | null;
  text?: string | null;
  sell?: number | null;
  buy?: number | null;
  stats?: Array<[string, string]>;
}
export interface RobRunWeapon {
  name: string;
  slug?: string;
  damage?: number;
  magazine?: number;
  reloadMs?: number;
  fullRange?: number;
  head?: number;
  automatic?: boolean;
  pellets?: number;
}

export const RARITY = ["", "Common", "Common", "Uncommon", "Rare", "Epic", "Legendary", "Mythic"];
export const cash = (n: number | null | undefined) => (n == null ? "—" : `$${Math.round(n).toLocaleString("en-US")}`);
export const shortCash = (n: number) => (n >= 1e6 ? `$${(n / 1e6).toFixed(n >= 1e7 ? 0 : 1)}M` : n >= 1e3 ? `$${Math.round(n / 1e3)}k` : `$${n}`);
export const words = (s: string | null | undefined) => (s ?? "").replace(/[_-]+/g, " ").replace(/\b\w/g, (c) => c.toUpperCase());
export const openTime = (s: number) => (s >= 60 ? `${Math.floor(s / 60)}m ${s % 60}s` : `${s}s`);

const norm = (s: string) =>
  s
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, " ")
    .trim();

// The heist a button or place name means: an exact name, then one whose name
// is inside the text ("Rob Looty Bay Bank") or the text inside its name ("Police").
export function findHeist<T extends { name: string; slug: string }>(heists: T[], text: string): T | null {
  const t = norm(text);
  if (t.length < 3) return null;
  const exact = heists.find((h) => norm(h.name) === t || h.slug === text.trim().toLowerCase());
  if (exact) return exact;
  const inside = heists.filter((h) => t.includes(norm(h.name))).sort((a, b) => b.name.length - a.name.length)[0];
  if (inside) return inside;
  const part = heists.filter((h) => norm(h.name).includes(t));
  return part.length === 1 ? part[0] : null;
}

// "🔑 Keycard: Opens the locked room…" lines, or a plain line when nothing's needed.
export const gearLines = (h: RobRunHeist) => (h.gear?.length ? h.gear.map((g) => `🔑 **${g.name}**${g.why ? `: ${g.why}` : ""}`).join("\n") : "Nothing special. Just walk in.");

export const securityLine = (h: RobRunHeist) => {
  const c = h.security?.cameras ?? 0;
  const a = h.security?.alarms ?? 0;
  return `${c} camera${c === 1 ? "" : "s"} · ${a} alarm${a === 1 ? "" : "s"}${h.usb ? ` · ${h.usb} USB hack${h.usb === 1 ? "" : "s"}` : ""}`;
};

// Best matches for a typed name (for Discord's type-ahead): starts-with first.
export function matchNames<T extends { name: string }>(list: T[], typed: string, max = 25): T[] {
  const q = norm(typed);
  if (!q) return list.slice(0, max);
  const starts = list.filter((x) => norm(x.name).startsWith(q));
  const has = list.filter((x) => !norm(x.name).startsWith(q) && norm(x.name).includes(q));
  return [...starts, ...has].slice(0, max);
}
