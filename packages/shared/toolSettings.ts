// Settings for the "100 server tools" features. Each tool keeps one JSON
// value per server (ToolSetting table). The dashboard, API and bot all clean
// values through cleanTool() so a bad save can never break the bot.

const ID = /^\d{15,21}$/;
export const TIME_RE = /^([01]\d|2[0-3]):[0-5]\d$/;

const id = (v: unknown): string | null => (typeof v === "string" && ID.test(v) ? v : null);
const ids = (v: unknown, max = 50): string[] => (Array.isArray(v) ? [...new Set(v.filter((x): x is string => typeof x === "string" && ID.test(x)))].slice(0, max) : []);
const bool = (v: unknown, fallback = false) => (typeof v === "boolean" ? v : fallback);
const int = (v: unknown, min: number, max: number, fallback: number) => {
  const n = Math.round(Number(v));
  return Number.isFinite(n) ? Math.max(min, Math.min(max, n)) : fallback;
};
const str = (v: unknown, max: number, fallback = "") => (typeof v === "string" ? v.slice(0, max) : fallback);
const time = (v: unknown, fallback: string) => (typeof v === "string" && TIME_RE.test(v) ? v : fallback);
const days = (v: unknown): number[] =>
  Array.isArray(v) ? [...new Set(v.map(Number).filter((d) => Number.isInteger(d) && d >= 0 && d <= 6))].sort() : [0, 1, 2, 3, 4, 5, 6];
const list = <T>(v: unknown, max: number, each: (x: Record<string, unknown>) => T | null): T[] =>
  Array.isArray(v) ? v.filter((x): x is Record<string, unknown> => !!x && typeof x === "object").map(each).filter((x): x is T => x !== null).slice(0, max) : [];

export function validTimeZone(tz: unknown): tz is string {
  if (typeof tz !== "string" || !tz || tz.length > 60) return false;
  try {
    new Intl.DateTimeFormat("en-US", { timeZone: tz });
    return true;
  } catch {
    return false;
  }
}

// ---- Time helpers shared by every scheduled tool ----

export function localClock(date: Date, timeZone: string): { day: number; minutes: number; date: string } {
  const tz = validTimeZone(timeZone) ? timeZone : "UTC";
  const parts = Object.fromEntries(
    new Intl.DateTimeFormat("en-US", { timeZone: tz, hourCycle: "h23", weekday: "short", hour: "2-digit", minute: "2-digit", year: "numeric", month: "2-digit", day: "2-digit" })
      .formatToParts(date)
      .map((p) => [p.type, p.value]),
  );
  const day = ["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"].indexOf(parts.weekday);
  return { day, minutes: Number(parts.hour) * 60 + Number(parts.minute), date: `${parts.year}-${parts.month}-${parts.day}` };
}

export const toMinutes = (hhmm: string) => Number(hhmm.slice(0, 2)) * 60 + Number(hhmm.slice(3, 5));

// Is the clock inside start–end on one of the days? A window like 22:00–02:00
// runs past midnight and counts for the day it started on.
export function inWindow(clock: { day: number; minutes: number }, start: string, end: string, onDays: number[]): boolean {
  const s = toMinutes(start);
  const e = toMinutes(end);
  if (s === e) return false;
  if (s < e) return onDays.includes(clock.day) && clock.minutes >= s && clock.minutes < e;
  if (clock.minutes >= s) return onDays.includes(clock.day);
  return clock.minutes < e && onDays.includes((clock.day + 6) % 7);
}

// ---- The tools ----

export interface PeakSlowmodeRule {
  channelId: string;
  start: string;
  end: string;
  seconds: number;
  days: number[];
}

export interface AutoThreadRule {
  channelId: string;
  naming: "words" | "fixed";
  fixedName: string;
  archiveMinutes: 60 | 1440 | 4320 | 10080;
  onlyWithMedia: boolean;
}

export interface TopicRule {
  channelId: string;
  topics: string[];
  hours: number;
}

export interface VoiceHoursRule {
  channelId: string;
  start: string;
  end: string;
  days: number[];
  clearAtClose: boolean;
}

// Vote kick: enough people in the channel voted yes (the person being voted on doesn't count).
export function voteKickPasses(yes: number, no: number, others: number, minVoters: number) {
  const need = Math.max(Math.min(minVoters, others), Math.floor(others / 2) + 1);
  return { passed: yes >= need && yes > no, need };
}

const url = (v: unknown) => (typeof v === "string" && /^https:\/\/\S{4,500}$/.test(v) ? v : "");

export interface LiveBoard {
  id: string;
  presetId: string;
  channelId: string;
  minutes: number;
}
export interface EmbedBook {
  id: string;
  name: string;
  channelId: string | null;
  pages: { presetId: string; label: string }[];
}

// Live variables usable in any embed sent from the Embed Creator.
export const LIVE_VARIABLES: { token: string; what: string }[] = [
  { token: "{members}", what: "Everyone in the server" },
  { token: "{humans}", what: "Members who aren't bots" },
  { token: "{bots}", what: "Bots" },
  { token: "{in_voice}", what: "People in voice right now" },
  { token: "{boosts}", what: "Server boosts" },
  { token: "{boost_level}", what: "Boost level (0-3)" },
  { token: "{server}", what: "Server name" },
  { token: "{channels}", what: "Number of channels" },
  { token: "{roles}", what: "Number of roles" },
  { token: "{next_event}", what: "Next Discord event and when" },
  { token: "{date}", what: "Today's date" },
  { token: "{updated}", what: "When it last refreshed (as a live Discord time)" },
];

export function fillLiveTokens(text: string, values: Record<string, string>): string {
  return text.replace(/\{(\w+)\}/g, (m, k: string) => values[`{${k}}`] ?? m);
}

// Paste-in JSON from another embed tool (Discohook style, a raw Discord
// message, or just one embed) → the Embed Creator's own shape.
export interface ImportedEmbed {
  authorName?: string;
  authorIconUrl?: string;
  authorUrl?: string;
  title?: string;
  titleUrl?: string;
  description?: string;
  color?: string;
  thumbnailUrl?: string;
  imageUrl?: string;
  fields: { name: string; value: string; inline?: boolean }[];
  footerText?: string;
  footerIconUrl?: string;
  timestamp?: boolean;
}
export interface ImportedButton {
  label: string;
  url?: string;
  emoji?: string;
  style: "primary" | "secondary" | "success" | "danger" | "link";
}
export interface ImportedMessage {
  content: string;
  embeds: ImportedEmbed[];
  buttons: ImportedButton[][];
}

const s = (v: unknown, max: number) => (typeof v === "string" && v ? v.slice(0, max) : undefined);
const hex = (n: unknown) => (typeof n === "number" && n >= 0 && n <= 0xffffff ? `#${n.toString(16).padStart(6, "0")}` : typeof n === "string" && /^#?[0-9a-f]{6}$/i.test(n) ? `#${n.replace("#", "")}` : undefined);

export function importMessageJson(text: string): ImportedMessage | { error: string } {
  let raw: unknown;
  try {
    raw = JSON.parse(text);
  } catch {
    return { error: "That isn't valid JSON. Copy the whole thing, starting with {." };
  }
  let o = raw as Record<string, unknown>;
  // Discohook share format: { messages: [{ data: {...} }] }, or { backups: … }
  if (Array.isArray(o?.messages)) o = ((o.messages as Record<string, unknown>[])[0]?.data as Record<string, unknown>) ?? {};
  if (o && typeof o === "object" && "data" in o && o.data && typeof o.data === "object" && !("embeds" in o)) o = o.data as Record<string, unknown>;
  if (!o || typeof o !== "object" || Array.isArray(o)) return { error: "Expected a message or embed object." };
  const looksLikeEmbed = !("embeds" in o) && ("title" in o || "description" in o || "fields" in o);
  const list = (looksLikeEmbed ? [o] : Array.isArray(o.embeds) ? o.embeds : []) as Record<string, unknown>[];
  const embeds: ImportedEmbed[] = list.slice(0, 10).map((e) => {
    const author = (e.author ?? {}) as Record<string, unknown>;
    const footer = (e.footer ?? {}) as Record<string, unknown>;
    const fields = (Array.isArray(e.fields) ? e.fields : []) as Record<string, unknown>[];
    return {
      authorName: s(author.name, 256),
      authorIconUrl: s(author.icon_url, 500),
      authorUrl: s(author.url, 500),
      title: s(e.title, 256),
      titleUrl: s(e.url, 500),
      description: s(e.description, 4096),
      color: hex(e.color),
      thumbnailUrl: s((e.thumbnail as Record<string, unknown>)?.url, 500),
      imageUrl: s((e.image as Record<string, unknown>)?.url, 500),
      fields: fields.slice(0, 25).map((f) => ({ name: s(f.name, 256) ?? "", value: s(f.value, 1024) ?? "", inline: !!f.inline })),
      footerText: s(footer.text, 2048),
      footerIconUrl: s(footer.icon_url, 500),
      timestamp: !!e.timestamp,
    };
  });
  const STYLE: Record<number, ImportedButton["style"]> = { 1: "primary", 2: "secondary", 3: "success", 4: "danger", 5: "link" };
  const rows = (Array.isArray(o.components) ? o.components : []) as Record<string, unknown>[];
  const buttons = rows
    .slice(0, 5)
    .map((r) =>
      ((Array.isArray(r.components) ? r.components : []) as Record<string, unknown>[])
        .filter((c) => c.type === 2)
        .slice(0, 5)
        .map((c) => ({ label: s(c.label, 80) ?? "", url: s(c.url, 500), emoji: s((c.emoji as Record<string, unknown>)?.name, 64), style: STYLE[Number(c.style)] ?? "secondary" })),
    )
    .filter((r) => r.length);
  const content = s(o.content, 2000) ?? "";
  if (!content && !embeds.length && !buttons.length) return { error: "No message text, embeds or buttons found in that JSON." };
  return { content, embeds, buttons };
}

// ---- Polls ----

export const POLL_TEMPLATES: Record<string, { label: string; options: string[] }> = {
  "yes-no": { label: "Yes / No", options: ["Yes", "No"] },
  "yes-no-maybe": { label: "Yes / No / Maybe", options: ["Yes", "No", "Maybe"] },
  rating: { label: "Rate 1–5", options: ["1 ⭐", "2 ⭐", "3 ⭐", "4 ⭐", "5 ⭐"] },
  "pick-game": { label: "Pick a game", options: [] }, // filled from the server's game list
  "pick-time": { label: "Pick a time", options: ["6 PM", "7 PM", "8 PM", "9 PM", "10 PM"] },
  "pick-day": { label: "Pick a day", options: ["Monday", "Tuesday", "Wednesday", "Thursday", "Friday", "Saturday", "Sunday"] },
};

export function splitOptions(text: string): string[] {
  const seen = new Set<string>();
  return text
    .split(/[,|\n]/)
    .map((o) => o.trim().slice(0, 80))
    .filter((o) => o && !seen.has(o.toLowerCase()) && seen.add(o.toLowerCase()))
    .slice(0, 10);
}

export function tallyVotes(optionCount: number, votes: number[][]): number[] {
  const counts = Array.from({ length: optionCount }, () => 0);
  for (const v of votes) for (const c of new Set(v)) if (c >= 0 && c < optionCount) counts[c]++;
  return counts;
}

// Instant runoff: drop the option with the fewest first choices until one has
// more than half. Returns the winner (or -1) and the rounds for the results text.
export function rankedWinner(optionCount: number, ballots: number[][]): { winner: number; rounds: number[][] } {
  const out = new Set<number>();
  const rounds: number[][] = [];
  const clean = ballots.map((b) => b.filter((c) => c >= 0 && c < optionCount));
  for (let r = 0; r < optionCount; r++) {
    const counts = Array.from({ length: optionCount }, () => 0);
    let live = 0;
    for (const b of clean) {
      const top = b.find((c) => !out.has(c));
      if (top !== undefined) {
        counts[top]++;
        live++;
      }
    }
    rounds.push(counts);
    if (!live) return { winner: -1, rounds };
    const left = counts.map((n, i) => ({ n, i })).filter((x) => !out.has(x.i));
    const best = left.reduce((a, b) => (b.n > a.n ? b : a));
    if (best.n * 2 > live || left.length <= 1) return { winner: best.i, rounds };
    const low = Math.min(...left.map((x) => x.n));
    const lows = left.filter((x) => x.n === low);
    // Everyone tied: no clear winner.
    if (lows.length === left.length) return { winner: -1, rounds };
    for (const x of lows) out.add(x.i);
  }
  return { winner: -1, rounds };
}

export interface RepeatPoll {
  id: string;
  channelId: string;
  question: string;
  options: string[];
  kind: "single" | "multi" | "ranked";
  anonymous: boolean;
  day: number; // 0 = Sunday
  time: string; // HH:MM, server clock
  hours: number; // how long it stays open
}

// ---- Command rules ----

export interface CooldownRule {
  commands: string[]; // empty = every command
  roleId: string | null; // null = everyone else
  seconds: number;
}

// Command names: lowercase, no slash, Discord's allowed characters.
const cmdNames = (v: unknown): string[] =>
  Array.isArray(v)
    ? [...new Set(v.filter((x): x is string => typeof x === "string").map((x) => x.trim().replace(/^\//, "").toLowerCase()).filter((x) => /^[-_\p{L}\p{N}]{1,32}$/u.test(x)))].slice(0, 100)
    : [];

// Which cooldown applies: the shortest one among the rules for roles the
// member has; the "everyone" rule only when no role rule matches.
export function cooldownFor(rules: CooldownRule[], command: string, memberRoleIds: string[]): number | null {
  const fits = rules.filter((r) => !r.commands.length || r.commands.includes(command));
  const byRole = fits.filter((r) => r.roleId && memberRoleIds.includes(r.roleId));
  if (byRole.length) return Math.min(...byRole.map((r) => r.seconds));
  const everyone = fits.filter((r) => !r.roleId);
  return everyone.length ? Math.min(...everyone.map((r) => r.seconds)) : null;
}

// Powers /grant can hand out for a while. Nothing that can wreck the server.
export const TEMP_POWERS: Record<string, { label: string; bit: bigint }> = {
  move: { label: "Move Members", bit: 1n << 24n },
  mute: { label: "Mute Members", bit: 1n << 22n },
  deafen: { label: "Deafen Members", bit: 1n << 23n },
  messages: { label: "Manage Messages", bit: 1n << 13n },
  nicknames: { label: "Manage Nicknames", bit: 1n << 27n },
  events: { label: "Manage Events", bit: 1n << 33n },
  threads: { label: "Manage Threads", bit: 1n << 34n },
  timeout: { label: "Timeout Members", bit: 1n << 40n },
  speaker: { label: "Priority Speaker", bit: 1n << 8n },
};

// ---- Upkeep ----

export interface CategoryKit {
  id: string;
  name: string; // kit name, e.g. "New game"
  textChannels: string[]; // may use {name}, e.g. "{name}-chat"
  voiceChannels: string[];
  makeRole: boolean;
  privateToRole: boolean;
}

export function kitChannelName(pattern: string, name: string, voice: boolean): string {
  const slug = name.trim().toLowerCase().replace(/[^\p{L}\p{N}]+/gu, "-").replace(/^-+|-+$/g, "");
  const filled = pattern.replace(/\{name\}/gi, voice ? name.trim() : slug);
  return (voice ? filled : filled.toLowerCase().replace(/\s+/g, "-")).slice(0, 100);
}

// Settings point at channels and roles by id. Finds ids under keys that say
// they're a channel or role, which no longer exist.
export function deadRefs(value: unknown, channels: Set<string>, roles: Set<string>, path = ""): { path: string; id: string; kind: "channel" | "role" }[] {
  const out: { path: string; id: string; kind: "channel" | "role" }[] = [];
  const kindOf = (k: string): "channel" | "role" | null => (/channel(id)?s?$/i.test(k) && !/message/i.test(k) ? "channel" : /role(id)?s?$/i.test(k) ? "role" : null);
  const check = (k: string, v: unknown, p: string) => {
    const kind = kindOf(k);
    if (kind && typeof v === "string" && /^\d{15,21}$/.test(v) && !(kind === "channel" ? channels : roles).has(v)) out.push({ path: p, id: v, kind });
  };
  if (Array.isArray(value)) value.forEach((v, n) => out.push(...deadRefs(v, channels, roles, `${path}[${n}]`)));
  else if (value && typeof value === "object") {
    for (const [k, v] of Object.entries(value as Record<string, unknown>)) {
      const p = path ? `${path}.${k}` : k;
      if (Array.isArray(v) && v.every((x) => typeof x === "string")) v.forEach((x, n) => check(k, x, `${p}[${n}]`));
      else if (typeof v === "string") check(k, v, p);
      else out.push(...deadRefs(v, channels, roles, p));
    }
  }
  return out;
}

// Removes dead ids found by deadRefs (arrays lose them, single fields become null).
export function removeDeadRefs(value: unknown, dead: Set<string>): unknown {
  if (Array.isArray(value)) return value.filter((x) => !(typeof x === "string" && dead.has(x))).map((x) => removeDeadRefs(x, dead));
  if (value && typeof value === "object") return Object.fromEntries(Object.entries(value as Record<string, unknown>).map(([k, v]) => [k, typeof v === "string" && dead.has(v) ? null : removeDeadRefs(v, dead)]));
  return value;
}

// Compare two server snapshots (Discord's own role and channel JSON).
interface SnapRole {
  id: string;
  name: string;
  permissions: string;
  color?: number;
}
interface SnapChannel {
  id: string;
  name: string;
  type: number;
  parent_id?: string | null;
  permission_overwrites?: { id: string; type: number; allow: string; deny: string }[];
}
export interface Snapshot {
  roles: SnapRole[];
  channels: SnapChannel[];
}
export function compareSnapshots(before: Snapshot, after: Snapshot) {
  const byId = <T extends { id: string }>(l: T[]) => new Map(l.map((x) => [x.id, x]));
  const rb = byId(before.roles ?? []);
  const ra = byId(after.roles ?? []);
  const cb = byId(before.channels ?? []);
  const ca = byId(after.channels ?? []);
  const rolesAdded = [...ra.values()].filter((r) => !rb.has(r.id)).map((r) => r.name);
  const rolesRemoved = [...rb.values()].filter((r) => !ra.has(r.id)).map((r) => r.name);
  const rolesChanged: string[] = [];
  for (const [id, a] of ra) {
    const b = rb.get(id);
    if (!b) continue;
    if (b.name !== a.name) rolesChanged.push(`@${b.name} renamed to @${a.name}`);
    if (b.permissions !== a.permissions) rolesChanged.push(`@${a.name} permissions changed`);
    if ((b.color ?? 0) !== (a.color ?? 0)) rolesChanged.push(`@${a.name} color changed`);
  }
  const channelsAdded = [...ca.values()].filter((c) => !cb.has(c.id)).map((c) => c.name);
  const channelsRemoved = [...cb.values()].filter((c) => !ca.has(c.id)).map((c) => c.name);
  const channelsChanged: string[] = [];
  const ow = (c: SnapChannel) => JSON.stringify([...(c.permission_overwrites ?? [])].sort((x, y) => x.id.localeCompare(y.id)).map((o) => [o.id, o.allow, o.deny]));
  for (const [id, a] of ca) {
    const b = cb.get(id);
    if (!b) continue;
    if (b.name !== a.name) channelsChanged.push(`#${b.name} renamed to #${a.name}`);
    if ((b.parent_id ?? null) !== (a.parent_id ?? null)) channelsChanged.push(`#${a.name} moved to another category`);
    if (ow(b) !== ow(a)) channelsChanged.push(`#${a.name} permissions changed`);
  }
  return { rolesAdded, rolesRemoved, rolesChanged, channelsAdded, channelsRemoved, channelsChanged };
}

// Naming style rules.
export interface NamingRules {
  enabled: boolean;
  separator: string; // between emoji and name, e.g. "│"
  emojiFirst: boolean; // channels start with an emoji + separator
  categoryCase: "upper" | "title" | "keep";
  voiceCase: "title" | "lower" | "keep";
  roleCase: "title" | "keep";
}
const EMOJI_START = /^(\p{Extended_Pictographic}(️|‍\p{Extended_Pictographic})*|\p{Regional_Indicator}{2})/u;
const titleCase = (s: string) => s.replace(/\b\p{L}/gu, (c) => c.toUpperCase());
const applyCase = (s: string, c: string) => (c === "upper" ? s.toUpperCase() : c === "lower" ? s.toLowerCase() : c === "title" ? titleCase(s.toLowerCase()) : s);

// Returns the fixed name, the same name when fine, or needsEmoji when it can't be fixed by itself.
export function styleName(name: string, kind: "text" | "voice" | "category" | "role", r: NamingRules): { fixed: string; needsEmoji: boolean } {
  if (kind === "role") return { fixed: applyCase(name, r.roleCase), needsEmoji: false };
  const caseRule = kind === "category" ? r.categoryCase : kind === "voice" ? r.voiceCase : "keep";
  const m = name.match(EMOJI_START);
  if (!r.emojiFirst || kind === "category") {
    return { fixed: applyCase(name, caseRule), needsEmoji: false };
  }
  if (!m) return { fixed: name, needsEmoji: true };
  const rest = name.slice(m[0].length).replace(/^[\s│┃|・·\-_~:»>]+/u, "");
  const sep = kind === "text" ? r.separator.replace(/\s+/g, "-") : r.separator;
  return { fixed: `${m[0]}${sep}${applyCase(rest, caseRule)}`, needsEmoji: false };
}

// Pasted list of members: ids, mentions or names, one per line or comma.
export function parseMemberList(text: string): string[] {
  return [
    ...new Set(
      text
        .split(/[\n,;]+/)
        .map((s) => s.trim().replace(/^<@!?(\d+)>$/, "$1").replace(/^@/, ""))
        .filter(Boolean),
    ),
  ].slice(0, 1000);
}

// Smart purge: which messages a /purge with filters removes.
export interface PurgeFilter {
  userId?: string | null;
  contains?: string | null;
  links?: boolean;
  images?: boolean;
  bots?: boolean;
}

export function purgeMatches(m: { authorId: string; bot: boolean; content: string; hasImage: boolean; pinned: boolean }, f: PurgeFilter): boolean {
  if (m.pinned) return false;
  if (f.userId && m.authorId !== f.userId) return false;
  if (f.bots && !m.bot) return false;
  if (f.contains && !m.content.toLowerCase().includes(f.contains.toLowerCase())) return false;
  if (f.links && !/https?:\/\/|discord\.gg\//i.test(m.content)) return false;
  if (f.images && !m.hasImage) return false;
  return true;
}

export interface RoleRequirement {
  roleId: string;
  minLevel: number;
  minDays: number;
  needRoleId: string | null;
}

// What a member is missing for a role, in plain words (empty = allowed).
export function missingFor(req: RoleRequirement, m: { level: number; days: number; roleIds: string[] }, roleName: (id: string) => string): string[] {
  const out: string[] = [];
  if (req.minLevel && m.level < req.minLevel) out.push(`Level ${req.minLevel} (you're Level ${m.level})`);
  if (req.minDays && m.days < req.minDays) out.push(`${req.minDays} days in the server (you've been here ${m.days})`);
  if (req.needRoleId && !m.roleIds.includes(req.needRoleId)) out.push(`the ${roleName(req.needRoleId)} role`);
  return out;
}

// Linked roles: what to add and take away after a member's roles changed.
export function linkedChanges(rules: { roleId: string; alsoGive: string[] }[], before: string[], after: string[]) {
  const had = new Set(before);
  const has = new Set(after);
  const add = new Set<string>();
  const remove = new Set<string>();
  for (const r of rules) {
    if (has.has(r.roleId) && !had.has(r.roleId)) for (const x of r.alsoGive) if (!has.has(x)) add.add(x);
    if (had.has(r.roleId) && !has.has(r.roleId)) {
      for (const x of r.alsoGive) {
        // Still given by another linked role they have.
        const stillLinked = rules.some((o) => o.roleId !== r.roleId && has.has(o.roleId) && o.alsoGive.includes(x));
        if (has.has(x) && !stillLinked) remove.add(x);
      }
    }
  }
  return { add: [...add], remove: [...remove] };
}

// Pick-one groups: a newly added role pushes out the others in its group.
export function pickOneRemovals(groups: { roleIds: string[] }[], before: string[], after: string[]) {
  const had = new Set(before);
  const added = after.filter((r) => !had.has(r));
  const remove = new Set<string>();
  for (const g of groups) {
    const newOnes = added.filter((r) => g.roleIds.includes(r));
    if (!newOnes.length) continue;
    const keep = newOnes[newOnes.length - 1];
    for (const r of after) if (g.roleIds.includes(r) && r !== keep) remove.add(r);
  }
  return [...remove];
}

export function parseHexColor(input: string): number | null {
  const m = input.trim().replace(/^#/, "").match(/^([0-9a-f]{3}|[0-9a-f]{6})$/i);
  if (!m) return null;
  const hex = m[1].length === 3 ? m[1].split("").map((c) => c + c).join("") : m[1];
  return parseInt(hex, 16);
}

export interface ForumRule {
  channelId: string;
  starterText: string; // posted in every new post; empty = none
  solvedButton: boolean;
  claimButton: boolean;
  autoTags: { tagId: string; words: string[] }[];
  closeDays: number; // 0 = never
  requireTag: boolean;
  minTitle: number;
  requireImage: boolean;
  findDuplicates: boolean;
}

export interface ReadOnlyForum {
  channelId: string;
  on: boolean;
  mode: "picked" | "pinned" | "all"; // which posts in the forum are read-only
  postIds: string[]; // for "picked"
}

export const READ_ONLY_NOTICE = "🔒 You can't reply or message in this post. Got an idea or a problem? Make a new post instead and everyone can vote on it.";

// Words that matter in a post title, for spotting the same question twice.
const STOP = new Set("a an the and or but to of in on for with how do does i im i'm is are can my me you your get got what why when where who this that it be any anyone help please".split(" "));
export const titleWords = (title: string) => [...new Set(title.toLowerCase().replace(/[^\p{L}\p{N} ]+/gu, " ").split(/\s+/).filter((w) => w.length > 1 && !STOP.has(w)))];

export function titleSimilarity(a: string, b: string): number {
  const x = titleWords(a);
  const y = new Set(titleWords(b));
  if (!x.length || !y.size) return 0;
  const shared = x.filter((w) => y.has(w)).length;
  return shared / Math.min(x.length, y.size);
}

// Which tags a post gets from its title and first message.
export function tagsFor(text: string, rules: { tagId: string; words: string[] }[]): string[] {
  const t = ` ${text.toLowerCase().replace(/[^\p{L}\p{N}]+/gu, " ")} `;
  return rules.filter((r) => r.words.some((w) => t.includes(` ${w.replace(/[^\p{L}\p{N}]+/gu, " ").trim()} `))).map((r) => r.tagId);
}

export interface AnnounceTemplate {
  id: string;
  name: string;
  channelId: string | null;
  text: string; // with {blanks} to fill in
  pingRoleId: string | null;
  readButton: boolean;
  translateButton: boolean;
}

// The {blanks} in a template, in order, each once.
export function templateBlanks(text: string): string[] {
  return [...new Set([...text.matchAll(/\{([a-zA-Z][\w ]{0,30})\}/g)].map((m) => m[1].trim()))].slice(0, 5);
}

export function fillTemplate(text: string, values: Record<string, string>): string {
  return text.replace(/\{([a-zA-Z][\w ]{0,30})\}/g, (all, k: string) => (values[k.trim()] !== undefined ? values[k.trim()] : all));
}

// ---- "When" parsing for send-later and scheduling ----

// The UTC time of a wall-clock time in a time zone.
export function zonedTime(y: number, mo: number, d: number, h: number, mi: number, timeZone: string): Date {
  const tz = validTimeZone(timeZone) ? timeZone : "UTC";
  let guess = Date.UTC(y, mo - 1, d, h, mi);
  for (let i = 0; i < 3; i++) {
    const p = Object.fromEntries(
      new Intl.DateTimeFormat("en-US", { timeZone: tz, hourCycle: "h23", year: "numeric", month: "2-digit", day: "2-digit", hour: "2-digit", minute: "2-digit" })
        .formatToParts(new Date(guess))
        .map((x) => [x.type, x.value]),
    );
    const shown = Date.UTC(Number(p.year), Number(p.month) - 1, Number(p.day), Number(p.hour), Number(p.minute));
    const want = Date.UTC(y, mo - 1, d, h, mi);
    if (shown === want) break;
    guess += want - shown;
  }
  return new Date(guess);
}

const DAY_WORDS = ["sun", "mon", "tue", "wed", "thu", "fri", "sat"];

// "in 2h", "in 30m", "9 PM", "21:30", "tomorrow 8am", "Fri 6 PM", "2026-12-20 18:00".
// Times always land in the future (a time already passed today means tomorrow).
export function parseWhen(input: string, now: Date, timeZone: string): Date | null {
  const t = input.trim().toLowerCase().replace(/\s+/g, " ");
  const rel = t.match(/^in (\d{1,4}) ?(m|min|mins|minutes?|h|hrs?|hours?|d|days?|w|weeks?)$/);
  if (rel) {
    const n = Number(rel[1]);
    const unit = rel[2][0];
    const ms = unit === "m" ? 60_000 : unit === "h" ? 3600_000 : unit === "d" ? 86_400_000 : 7 * 86_400_000;
    return n > 0 ? new Date(now.getTime() + n * ms) : null;
  }
  const clockRe = /(\d{1,2})(?::(\d{2}))? ?(am|pm)?$/;
  const iso = t.match(/^(\d{4})-(\d{2})-(\d{2})[ t](\d{1,2}):(\d{2})$/);
  if (iso) return zonedTime(Number(iso[1]), Number(iso[2]), Number(iso[3]), Number(iso[4]), Number(iso[5]), timeZone);
  const m = t.match(new RegExp(`^(?:(today|tomorrow|${DAY_WORDS.join("|")})[a-z]* )?(?:at )?${clockRe.source}`));
  if (!m) return null;
  let hour = Number(m[2]);
  const minute = Number(m[3] ?? 0);
  const ampm = m[4];
  if (minute > 59 || hour > 23 || (ampm && (hour < 1 || hour > 12))) return null;
  if (ampm === "pm" && hour < 12) hour += 12;
  if (ampm === "am" && hour === 12) hour = 0;
  const local = new Intl.DateTimeFormat("en-US", { timeZone: validTimeZone(timeZone) ? timeZone : "UTC", year: "numeric", month: "2-digit", day: "2-digit", weekday: "short" }).formatToParts(now);
  const p = Object.fromEntries(local.map((x) => [x.type, x.value]));
  const today = DAY_WORDS.indexOf(p.weekday.toLowerCase());
  let addDays = 0;
  const word = m[1];
  if (word === "tomorrow") addDays = 1;
  else if (word && word !== "today") addDays = (DAY_WORDS.indexOf(word.slice(0, 3)) - today + 7) % 7;
  const base = new Date(Date.UTC(Number(p.year), Number(p.month) - 1, Number(p.day) + addDays));
  let when = zonedTime(base.getUTCFullYear(), base.getUTCMonth() + 1, base.getUTCDate(), hour, minute, timeZone);
  if (when.getTime() <= now.getTime()) {
    if (word && word !== "today") {
      const next = new Date(base.getTime() + 7 * 86_400_000);
      when = zonedTime(next.getUTCFullYear(), next.getUTCMonth() + 1, next.getUTCDate(), hour, minute, timeZone);
    } else if (word === "today") return null;
    else {
      const next = new Date(base.getTime() + 86_400_000);
      when = zonedTime(next.getUTCFullYear(), next.getUTCMonth() + 1, next.getUTCDate(), hour, minute, timeZone);
    }
  }
  return when;
}

const ARCHIVE_MINUTES = [60, 1440, 4320, 10080] as const;

export const TOOL_SETTINGS = {
  // The server's clock, used by every tool that runs at set times.
  serverClock: {
    clean: (v: Record<string, unknown>) => ({ timeZone: validTimeZone(v.timeZone) ? (v.timeZone as string) : "America/New_York" }),
  },
  peakSlowmode: {
    clean: (v: Record<string, unknown>) => ({
      enabled: bool(v.enabled),
      rules: list<PeakSlowmodeRule>(v.rules, 25, (r) => {
        const channelId = id(r.channelId);
        if (!channelId) return null;
        return { channelId, start: time(r.start, "20:00"), end: time(r.end, "23:00"), seconds: int(r.seconds, 1, 21600, 5), days: days(r.days) };
      }),
    }),
  },
  autoArchive: {
    clean: (v: Record<string, unknown>) => ({
      enabled: bool(v.enabled),
      days: int(v.days, 7, 365, 30),
      categoryId: id(v.categoryId), // null = Spartacus makes "📦 Archive"
      skipIds: ids(v.skipIds, 100), // channels or whole categories never archived
    }),
  },
  rotatingTopics: {
    clean: (v: Record<string, unknown>) => ({
      enabled: bool(v.enabled),
      rules: list<TopicRule>(v.rules, 10, (r) => {
        const channelId = id(r.channelId);
        const topics = Array.isArray(r.topics) ? r.topics.filter((t): t is string => typeof t === "string").map((t) => t.trim().slice(0, 1024)).filter(Boolean).slice(0, 50) : [];
        if (!channelId || !topics.length) return null;
        return { channelId, topics, hours: int(r.hours, 1, 168, 6) };
      }),
    }),
  },
  autoThreads: {
    clean: (v: Record<string, unknown>) => ({
      enabled: bool(v.enabled),
      rules: list<AutoThreadRule>(v.rules, 25, (r) => {
        const channelId = id(r.channelId);
        if (!channelId) return null;
        const mins = Number(r.archiveMinutes);
        return {
          channelId,
          naming: r.naming === "fixed" ? "fixed" : "words",
          fixedName: str(r.fixedName, 80, "Replies").trim() || "Replies",
          archiveMinutes: (ARCHIVE_MINUTES as readonly number[]).includes(mins) ? (mins as AutoThreadRule["archiveMinutes"]) : 1440,
          onlyWithMedia: bool(r.onlyWithMedia),
        };
      }),
    }),
  },
  orderLock: {
    clean: (v: Record<string, unknown>) => ({
      enabled: bool(v.enabled),
    }),
  },

  // ---- Voice ----
  voiceJoinLog: {
    clean: (v: Record<string, unknown>) => ({
      enabled: bool(v.enabled),
      channelIds: ids(v.channelIds, 100), // empty = every voice channel
      showLeaves: bool(v.showLeaves, true),
    }),
  },
  afkMove: {
    clean: (v: Record<string, unknown>) => ({
      enabled: bool(v.enabled),
      minutes: int(v.minutes, 2, 240, 15),
      afkChannelId: id(v.afkChannelId), // null = the server's AFK channel
      onlyAlone: bool(v.onlyAlone, true),
    }),
  },
  inVoiceRole: {
    clean: (v: Record<string, unknown>) => ({
      enabled: bool(v.enabled),
      roleId: id(v.roleId),
      channelIds: ids(v.channelIds, 100), // empty = every voice channel
    }),
  },
  vipPass: {
    clean: (v: Record<string, unknown>) => ({
      enabled: bool(v.enabled),
      roleIds: ids(v.roleIds, 20),
    }),
  },
  voiceHours: {
    clean: (v: Record<string, unknown>) => ({
      enabled: bool(v.enabled),
      rules: list<VoiceHoursRule>(v.rules, 20, (r) => {
        const channelId = id(r.channelId);
        if (!channelId) return null;
        return { channelId, start: time(r.start, "19:00"), end: time(r.end, "23:00"), days: days(r.days), clearAtClose: bool(r.clearAtClose) };
      }),
    }),
  },
  // ---- Announcements ----
  autoPublish: {
    clean: (v: Record<string, unknown>) => ({
      enabled: bool(v.enabled),
      channelIds: ids(v.channelIds, 50), // empty = every announcement channel
      includeBots: bool(v.includeBots, true),
    }),
  },
  announceTemplates: {
    clean: (v: Record<string, unknown>) => ({
      templates: list<AnnounceTemplate>(v.templates, 25, (t) => {
        const name = str(t.name, 60).trim();
        const text = str(t.text, 2000).trim();
        if (!name || !text) return null;
        return {
          id: str(t.id, 20).replace(/[^\w-]/g, "") || name.toLowerCase().replace(/[^\w]+/g, "-").slice(0, 20),
          name,
          channelId: id(t.channelId),
          text,
          pingRoleId: id(t.pingRoleId),
          readButton: bool(t.readButton),
          translateButton: bool(t.translateButton),
        };
      }),
    }),
  },
  pingGuard: {
    clean: (v: Record<string, unknown>) => ({
      enabled: bool(v.enabled),
      cooldownMinutes: int(v.cooldownMinutes, 5, 1440, 120),
      bigRole: int(v.bigRole, 10, 100000, 100),
      exemptRoleIds: ids(v.exemptRoleIds, 20),
    }),
  },
  announceApproval: {
    clean: (v: Record<string, unknown>) => ({
      enabled: bool(v.enabled),
      reviewChannelId: id(v.reviewChannelId),
      approverRoleIds: ids(v.approverRoleIds, 20),
    }),
  },
  announceArchive: {
    clean: (v: Record<string, unknown>) => ({
      enabled: bool(v.enabled),
      channelIds: ids(v.channelIds, 50), // empty = every announcement channel
    }),
  },
  translate: {
    clean: (v: Record<string, unknown>) => ({
      enabled: bool(v.enabled),
    }),
  },

  // ---- Forums ----
  forumTools: {
    clean: (v: Record<string, unknown>) => ({
      forums: list<ForumRule>(v.forums, 20, (f) => {
        const channelId = id(f.channelId);
        if (!channelId) return null;
        return {
          channelId,
          starterText: str(f.starterText, 1500),
          solvedButton: bool(f.solvedButton),
          claimButton: bool(f.claimButton),
          autoTags: list<{ tagId: string; words: string[] }>(f.autoTags, 20, (t) => {
            const tagId = id(t.tagId);
            const words = Array.isArray(t.words) ? t.words.filter((w): w is string => typeof w === "string").map((w) => w.trim().toLowerCase().slice(0, 40)).filter(Boolean).slice(0, 30) : [];
            return tagId && words.length ? { tagId, words } : null;
          }),
          closeDays: int(f.closeDays, 0, 90, 0),
          requireTag: bool(f.requireTag),
          minTitle: int(f.minTitle, 0, 50, 0),
          requireImage: bool(f.requireImage),
          findDuplicates: bool(f.findDuplicates),
        };
      }),
    }),
  },
  // Read-only forum posts: replies are deleted (the post stays unlocked so its
  // buttons keep working) and the person is pointed to a new post.
  readOnlyPosts: {
    clean: (v: Record<string, unknown>) => ({
      enabled: bool(v.enabled),
      forums: list<ReadOnlyForum>(v.forums, 20, (f) => {
        const channelId = id(f.channelId);
        if (!channelId) return null;
        const mode = f.mode === "all" || f.mode === "pinned" || f.mode === "picked" ? f.mode : "pinned";
        return { channelId, on: bool(f.on, true), mode, postIds: ids(f.postIds, 50) };
      }),
      allowMods: bool(v.allowMods, true),
      allowOwner: bool(v.allowOwner, true),
      roleIds: ids(v.roleIds, 20),
      notice: str(v.notice, 1000).trim() || READ_ONLY_NOTICE,
      buttonText: str(v.buttonText, 60).trim() || "Make a suggestion post",
      where: v.where === "dm" || v.where === "both" ? v.where : ("post" as "post" | "dm" | "both"),
      seconds: int(v.seconds, 5, 60, 10),
      sendCopy: bool(v.sendCopy, true),
      logChannelId: id(v.logChannelId),
    }),
  },
  forumDigest: {
    clean: (v: Record<string, unknown>) => ({
      enabled: bool(v.enabled),
      channelId: id(v.channelId),
      forumIds: ids(v.forumIds, 20), // empty = every forum
      day: int(v.day, 0, 6, 0),
      time: time(v.time, "18:00"),
    }),
  },

  // ---- Messages ----
  savedReplies: {
    clean: (v: Record<string, unknown>) => ({
      replies: list<{ name: string; text: string }>(v.replies, 100, (r) => {
        const name = str(r.name, 32).trim().toLowerCase().replace(/[^\p{L}\p{N}-]+/gu, "-").replace(/^-+|-+$/g, "");
        const text = str(r.text, 2000).trim();
        return name && text ? { name, text } : null;
      }),
    }),
  },
  pinArchive: {
    clean: (v: Record<string, unknown>) => ({
      enabled: bool(v.enabled),
      archiveChannelId: id(v.archiveChannelId),
      copyEveryPin: bool(v.copyEveryPin),
    }),
  },

  // ---- Embeds ----
  embedLibrary: {
    clean: (v: Record<string, unknown>) => {
      const b = v.brand && typeof v.brand === "object" ? (v.brand as Record<string, unknown>) : {};
      const folders: Record<string, string> = {};
      if (v.folders && typeof v.folders === "object") {
        for (const [k, f] of Object.entries(v.folders as Record<string, unknown>).slice(0, 500)) {
          const name = str(f, 40).trim();
          if (name && /^[\w-]{5,40}$/.test(k)) folders[k] = name;
        }
      }
      return {
        folders,
        brand: {
          color: typeof b.color === "string" && /^#[0-9a-f]{6}$/i.test(b.color) ? b.color : "",
          footerText: str(b.footerText, 200),
          footerIconUrl: url(b.footerIconUrl),
          authorName: str(b.authorName, 100),
          authorIconUrl: url(b.authorIconUrl),
        },
      };
    },
  },
  liveEmbeds: {
    clean: (v: Record<string, unknown>) => ({
      enabled: bool(v.enabled),
      boards: list<LiveBoard>(v.boards, 10, (b) => {
        const presetId = str(b.presetId, 40);
        const channelId = id(b.channelId);
        return presetId && channelId ? { id: str(b.id, 12) || Math.random().toString(36).slice(2, 10), presetId, channelId, minutes: int(b.minutes, 5, 1440, 10) } : null;
      }),
    }),
  },
  embedBooks: {
    clean: (v: Record<string, unknown>) => ({
      books: list<EmbedBook>(v.books, 10, (b) => {
        const name = str(b.name, 80).trim();
        const pages = list<{ presetId: string; label: string }>(b.pages, 25, (p) => {
          const presetId = str(p.presetId, 40);
          return presetId ? { presetId, label: str(p.label, 80).trim() || "Page" } : null;
        });
        return name && pages.length ? { id: str(b.id, 12) || Math.random().toString(36).slice(2, 10), name, channelId: id(b.channelId), pages } : null;
      }),
    }),
  },

  // ---- Polls ----
  pollTools: {
    clean: (v: Record<string, unknown>) => ({
      games: Array.isArray(v.games) ? v.games.filter((g): g is string => typeof g === "string").map((g) => g.slice(0, 80)).slice(0, 10) : [],
      repeat: list<RepeatPoll>(v.repeat, 10, (p) => {
        const channelId = id(p.channelId);
        const question = str(p.question, 200).trim();
        const options = Array.isArray(p.options) ? p.options.filter((o): o is string => typeof o === "string" && !!o.trim()).map((o) => o.trim().slice(0, 80)).slice(0, 10) : [];
        if (!channelId || !question) return null;
        const kind = p.kind === "multi" || p.kind === "ranked" ? p.kind : "single";
        return { id: str(p.id, 12) || Math.random().toString(36).slice(2, 10), channelId, question, options, kind, anonymous: bool(p.anonymous), day: int(p.day, 0, 6, 1), time: time(p.time, "18:00"), hours: int(p.hours, 1, 168, 24) };
      }),
    }),
  },

  // ---- Command rules ----
  cmdCooldowns: {
    clean: (v: Record<string, unknown>) => ({
      enabled: bool(v.enabled),
      rules: list<CooldownRule>(v.rules, 25, (r) => ({ commands: cmdNames(r.commands), roleId: id(r.roleId), seconds: int(r.seconds, 0, 86400, 60) })),
    }),
  },
  cmdChannels: {
    clean: (v: Record<string, unknown>) => ({
      enabled: bool(v.enabled),
      channelIds: ids(v.channelIds, 25),
      commands: cmdNames(v.commands), // empty = every command members can use
      staffBypass: bool(v.staffBypass, true),
    }),
  },
  cmdAliases: {
    clean: (v: Record<string, unknown>) => ({
      aliases: list<{ alias: string; command: string }>(v.aliases, 15, (a) => {
        const alias = cmdNames([a.alias])[0];
        const command = cmdNames([a.command])[0];
        return alias && command && alias !== command ? { alias, command } : null;
      }),
    }),
  },
  dutyMode: {
    clean: (v: Record<string, unknown>) => ({
      enabled: bool(v.enabled),
      roleId: id(v.roleId),
      allowedRoleIds: ids(v.allowedRoleIds, 25),
      hours: int(v.hours, 1, 24, 4),
      logChannelId: id(v.logChannelId),
    }),
  },
  cmdApprovals: {
    clean: (v: Record<string, unknown>) => ({
      enabled: bool(v.enabled),
      commands: cmdNames(v.commands),
      approverRoleIds: ids(v.approverRoleIds, 25),
      channelId: id(v.channelId),
      ownerSkips: bool(v.ownerSkips, true),
    }),
  },
  cmdPause: {
    clean: (v: Record<string, unknown>) => ({
      paused: bool(v.paused),
      sections: Array.isArray(v.sections) ? v.sections.filter((s): s is string => typeof s === "string").map((s) => s.slice(0, 60)).slice(0, 20) : ["Games & fun", "Economy & levels"],
      commands: cmdNames(v.commands),
      message: str(v.message, 300),
    }),
  },
  tempPowers: {
    clean: (v: Record<string, unknown>) => ({
      enabled: bool(v.enabled),
      maxHours: int(v.maxHours, 1, 72, 12),
      allowedRoleIds: ids(v.allowedRoleIds, 25),
    }),
  },

  // ---- Upkeep ----
  categoryKits: {
    clean: (v: Record<string, unknown>) => ({
      kits: list<CategoryKit>(v.kits, 15, (k) => {
        const name = str(k.name, 60).trim();
        const names = (x: unknown) => (Array.isArray(x) ? x.filter((n): n is string => typeof n === "string" && !!n.trim()).map((n) => n.slice(0, 90)).slice(0, 15) : []);
        return name ? { id: str(k.id, 12) || Math.random().toString(36).slice(2, 10), name, textChannels: names(k.textChannels), voiceChannels: names(k.voiceChannels), makeRole: bool(k.makeRole, true), privateToRole: bool(k.privateToRole) } : null;
      }),
    }),
  },
  nightlyCleanup: {
    clean: (v: Record<string, unknown>) => ({
      enabled: bool(v.enabled),
      time: time(v.time, "04:00"),
      archiveThreadsDays: int(v.archiveThreadsDays, 0, 90, 7), // 0 = off
      emptyVoiceCategoryIds: ids(v.emptyVoiceCategoryIds, 10),
      botMessageChannelIds: ids(v.botMessageChannelIds, 15),
      botMessageDays: int(v.botMessageDays, 1, 13, 3),
      reportChannelId: id(v.reportChannelId),
    }),
  },
  namingRules: {
    clean: (v: Record<string, unknown>): NamingRules => ({
      enabled: bool(v.enabled),
      separator: str(v.separator, 4) || "│",
      emojiFirst: bool(v.emojiFirst, true),
      categoryCase: v.categoryCase === "title" || v.categoryCase === "keep" ? v.categoryCase : "upper",
      voiceCase: v.voiceCase === "lower" || v.voiceCase === "keep" ? v.voiceCase : "title",
      roleCase: v.roleCase === "title" ? "title" : "keep",
    }),
  },
  ownerReport: {
    clean: (v: Record<string, unknown>) => ({
      enabled: bool(v.enabled),
      day: int(v.day, 0, 6, 1),
      time: time(v.time, "09:00"),
      alsoUserIds: ids(v.alsoUserIds, 5),
      channelId: id(v.channelId),
    }),
  },
  emojiTracker: {
    clean: (v: Record<string, unknown>) => ({ enabled: bool(v.enabled, true) }),
  },

  // ---- Roles ----
  roleRequirements: {
    clean: (v: Record<string, unknown>) => ({
      enabled: bool(v.enabled),
      rules: list<RoleRequirement>(v.rules, 50, (r) => {
        const roleId = id(r.roleId);
        if (!roleId) return null;
        return { roleId, minLevel: int(r.minLevel, 0, 1000, 0), minDays: int(r.minDays, 0, 3650, 0), needRoleId: id(r.needRoleId) };
      }),
    }),
  },
  colorRoles: {
    clean: (v: Record<string, unknown>) => ({
      enabled: bool(v.enabled),
      allowedRoleIds: ids(v.allowedRoleIds, 20), // empty = server boosters
    }),
  },
  linkedRoles: {
    clean: (v: Record<string, unknown>) => ({
      enabled: bool(v.enabled),
      rules: list<{ roleId: string; alsoGive: string[] }>(v.rules, 30, (r) => {
        const roleId = id(r.roleId);
        const alsoGive = ids(r.alsoGive, 10).filter((x) => x !== roleId);
        return roleId && alsoGive.length ? { roleId, alsoGive } : null;
      }),
    }),
  },
  pickOneGroups: {
    clean: (v: Record<string, unknown>) => ({
      enabled: bool(v.enabled),
      groups: list<{ name: string; roleIds: string[] }>(v.groups, 20, (g) => {
        const roleIds = ids(g.roleIds, 25);
        return roleIds.length >= 2 ? { name: str(g.name, 40).trim() || "Group", roleIds } : null;
      }),
    }),
  },
  pingRequests: {
    clean: (v: Record<string, unknown>) => ({
      enabled: bool(v.enabled),
      roles: list<{ roleId: string; cooldownMinutes: number; needsApproval: boolean }>(v.roles, 25, (r) => {
        const roleId = id(r.roleId);
        return roleId ? { roleId, cooldownMinutes: int(r.cooldownMinutes, 0, 1440, 30), needsApproval: bool(r.needsApproval) } : null;
      }),
      approvalChannelId: id(v.approvalChannelId),
    }),
  },
  timeRoles: {
    clean: (v: Record<string, unknown>) => ({
      enabled: bool(v.enabled),
      rules: list<{ roleId: string; days: number }>(v.rules, 20, (r) => {
        const roleId = id(r.roleId);
        return roleId ? { roleId, days: int(r.days, 1, 3650, 30) } : null;
      }),
    }),
  },

  voteKick: {
    clean: (v: Record<string, unknown>) => ({
      enabled: bool(v.enabled),
      onlyTempChannels: bool(v.onlyTempChannels, true),
      minVoters: int(v.minVoters, 2, 10, 3),
      blockMinutes: int(v.blockMinutes, 0, 1440, 60),
    }),
  },
} satisfies Record<string, { clean: (v: Record<string, unknown>) => unknown }>;

export type ToolKey = keyof typeof TOOL_SETTINGS;
export type ToolValue<K extends ToolKey> = ReturnType<(typeof TOOL_SETTINGS)[K]["clean"]>;

export const isToolKey = (k: unknown): k is ToolKey => typeof k === "string" && Object.prototype.hasOwnProperty.call(TOOL_SETTINGS, k);

export function cleanTool<K extends ToolKey>(key: K, raw: unknown): ToolValue<K> {
  const v = raw && typeof raw === "object" && !Array.isArray(raw) ? (raw as Record<string, unknown>) : {};
  return TOOL_SETTINGS[key].clean(v) as ToolValue<K>;
}

// Thread names from the first words of a message: no mentions, links or emoji codes.
export function threadNameFrom(text: string, fallback: string): string {
  const words = text
    .replace(/<a?:\w+:\d+>/g, "")
    .replace(/<[@#][!&]?\d+>/g, "")
    .replace(/https?:\/\/\S+/g, "")
    .replace(/[*_~`>|]/g, "")
    .split(/\s+/)
    .filter(Boolean)
    .slice(0, 8)
    .join(" ")
    .trim();
  return (words || fallback).slice(0, 90);
}
