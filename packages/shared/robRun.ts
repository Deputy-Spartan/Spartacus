// ROB RUN's own data shapes and helpers for Game Intel (see gameIntel.ts).

export const ROB_RUN_SOURCE = "https://metaforge.app/rob-run";
export const ROB_RUN_CREDIT = "Data from MetaForge · metaforge.app";

// ---- The data, as MetaForge sends it (only the parts the bot uses) ----

export interface RobRunGear {
  name: string;
  icon?: string | null;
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
  bestFind?: { name: string; sell?: number | null; icon?: string | null } | null;
  possible?: Array<{ name: string; sell?: number | null }>;
  openSeconds?: number | null;
  spots?: Array<{ type: string; count: number }>;
}
export interface RobRunItem {
  slug: string;
  name: string;
  icon?: string | null;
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

// ---- Servers ----

export interface RobRunServer {
  id: number;
  name: string;
  occupancy: number; // MetaForge's fill level: 0 low, 1 medium, 2 high
  startTs: number;
  scheduled?: boolean;
  fullAt?: number | null;
  wipes?: number;
  vet: boolean; // a Veterans server (else First-timers)
}
export interface RobRunClosed {
  id: number;
  name: string;
  startTs: number;
  lastSeen: number;
  peak?: number;
}

export const SERVER_LEVELS: Array<[string, string]> = [
  ["🟩", "Low"],
  ["🟨", "Medium"],
  ["🟥", "High"],
];
export const serverLevel = (o: number) => SERVER_LEVELS[Math.min(2, Math.max(0, Math.round(o || 0)))];
// Servers close about a week after they open.
export const SERVER_LIFE_MS = 7 * 24 * 3600_000;

export const duration = (ms: number) => {
  const s = Math.max(0, Math.floor(ms / 1000));
  const d = Math.floor(s / 86400);
  const h = Math.floor((s % 86400) / 3600);
  const m = Math.floor((s % 3600) / 60);
  return d ? `${d}d ${h}h` : h ? `${h}h ${m}m` : `${m}m`;
};

export type ServerLevelPick = "0" | "1" | "2" | "new";
export type ServerKindPick = "all" | "ft" | "vet";

// The servers a member asked to see, newest first.
export function pickServers(list: RobRunServer[], level: ServerLevelPick, kind: ServerKindPick) {
  return list
    .filter((s) => kind === "all" || (kind === "vet" ? s.vet : !s.vet))
    .filter((s) => level === "new" || serverLevel(s.occupancy) === SERVER_LEVELS[Number(level)])
    .sort((a, b) => b.startTs - a.startTs);
}

// ---- New server pings ----

// A server only counts as new while it's this young, so a restart or a list
// that shifts pages never pings old servers.
export const NEW_SERVER_WINDOW_MS = 45 * 60_000;
export const SEEN_KEEP = 80;

// The servers to ping: not seen before and opened in the last 45 minutes,
// oldest first. `seen` is the ids already handled for this region and kind.
export function newServersToPing<T extends { id: number; startTs: number }>(list: T[], seen: number[], now: number): T[] {
  const had = new Set(seen);
  return list.filter((s) => !had.has(s.id) && s.startTs > 0 && now - s.startTs < NEW_SERVER_WINDOW_MS && s.startTs <= now + 60_000).sort((a, b) => a.startTs - b.startTs);
}

// The seen list after a check: the newest ids first, kept short.
export const nextSeen = (seen: number[], list: Array<{ id: number }>) => [...new Set([...list.map((s) => s.id), ...seen])].slice(0, SEEN_KEEP);

// Is it time for the heads-up before the scheduled opening at `next`?
// `sentFor` is the opening the last heads-up was for.
export function headsUpDue(next: number | null | undefined, mins: number, sentFor: number | null | undefined, now: number) {
  if (!next || next <= now || sentFor === next) return false;
  return next - now <= mins * 60_000;
}

// Servers matching what someone typed: a code ("3617" or "#3617") finds
// that one server; anything else matches names, starts-with first.
export function findServers<T extends { id: number; name: string }>(list: T[], typed: string, max = 25): T[] {
  const q = typed.trim().toLowerCase();
  if (!q) return [];
  const code = /^#?\s*(\d{1,9})$/.exec(q);
  if (code) return list.filter((s) => s.id === Number(code[1])).slice(0, max);
  const starts = list.filter((s) => s.name.toLowerCase().startsWith(q));
  const has = list.filter((s) => !s.name.toLowerCase().startsWith(q) && s.name.toLowerCase().includes(q));
  return [...starts, ...has].slice(0, max);
}

// ---- Next wipe and our next server ----

export const DAY_MS = 24 * 3600_000;

// The veteran servers that wipe next (the oldest first: each closes about a
// week after it opens), when the clan server closes, and the first scheduled
// opening at or after that: the new server to move to. Openings are daily, so
// it steps a day at a time from MetaForge's next scheduled opening.
export function nextMove<T extends { id: number; name: string; startTs: number; vet?: boolean }>(list: T[], clan: { id: number; name: string } | null, nextScheduledTs: number | null | undefined, now: number, count = 3) {
  const up = list.filter((s) => s.startTs > 0);
  const wipes = up.filter((s) => s.vet).sort((a, b) => a.startTs - b.startTs).slice(0, count);
  const nextWipe = wipes[0] ?? null;
  const mine = clan ? (up.find((s) => s.id === clan.id) ?? up.find((s) => s.name === clan.name) ?? null) : null;
  const closes = mine ? mine.startTs + SERVER_LIFE_MS : null;
  let opens: number | null = null;
  if (closes != null && nextScheduledTs && nextScheduledTs > 0) {
    const from = Math.max(closes, now);
    opens = nextScheduledTs >= from ? nextScheduledTs : nextScheduledTs + Math.ceil((from - nextScheduledTs) / DAY_MS) * DAY_MS;
  }
  return { wipes, nextWipe, nextWipeAt: nextWipe ? nextWipe.startTs + SERVER_LIFE_MS : null, clan: mine, closes, opens, clanIsNext: !!mine && mine.id === nextWipe?.id };
}
