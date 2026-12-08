// Member Tools (/split, /find, 🔖 save a message), Staff Tools (lookup, notes,
// the staff inbox) and the Alert Buttons extras (snooze pings, run stats).
// The rules the bot, the API and the dashboard all share.

// ---- Loot split ----

// "250000", "250k", "1.5m", "$250,000", "2b" -> a whole number, or null.
export function parseAmount(input: string): number | null {
  const t = input.trim().toLowerCase().replace(/[$€£,\s_]/g, "");
  const m = /^(\d+(?:\.\d+)?)([kmb])?$/.exec(t);
  if (!m) return null;
  const n = Number(m[1]) * (m[2] === "k" ? 1e3 : m[2] === "m" ? 1e6 : m[2] === "b" ? 1e9 : 1);
  if (!Number.isFinite(n) || n <= 0 || n > 1e15) return null;
  return Math.floor(n);
}

export interface LootSplit {
  total: number;
  bank: number; // kept for the clan bank
  each: number;
  left: number; // what can't be split evenly (goes to the bank)
  people: number;
}

// Shares are whole numbers; anything that doesn't divide evenly goes to the bank.
export function splitLoot(total: number, people: number, cutPercent: number): LootSplit {
  const cut = Math.min(100, Math.max(0, Math.round(cutPercent)));
  const n = Math.max(1, Math.floor(people));
  const bank = Math.floor((total * cut) / 100);
  const each = Math.floor((total - bank) / n);
  const left = total - bank - each * n;
  return { total, bank: bank + left, each, left, people: n };
}

export const lootMoney = (n: number, sign = "$") => `${sign}${Math.round(n).toLocaleString("en-US")}`;

// ---- Member Tools settings ----

export interface FindTopic {
  label: string;
  emoji: string;
  channelId: string;
  note: string; // optional line shown under the buttons
}

export interface MemberToolsSettings {
  splitOn: boolean;
  splitCut: number; // 0-100
  currency: string;
  saveOn: boolean;
  saveEmoji: string;
  findOn: boolean;
  findTitle: string;
  findTopics: FindTopic[];
  findChannelId: string | null;
}

export const FIND_TOPICS_MAX = 25; // 5 rows of 5 link buttons

export const MEMBER_TOOLS_DEFAULTS: MemberToolsSettings = {
  splitOn: true,
  splitCut: 0,
  currency: "$",
  saveOn: true,
  saveEmoji: "🔖",
  findOn: true,
  findTitle: "🧭 What are you looking for?",
  findTopics: [],
  findChannelId: null,
};

const snowflake = (v: unknown) => (typeof v === "string" && /^\d{15,25}$/.test(v) ? v : null);
const line = (v: unknown, max: number) => (typeof v === "string" ? v.replace(/\s+/g, " ").trim().slice(0, max) : "");
// One emoji (with its joiners and skin tones), or a custom <:name:id>.
export function cleanOneEmoji(v: unknown): string {
  const t = typeof v === "string" ? v.trim() : "";
  if (/^<a?:\w{2,32}:\d{15,25}>$/.test(t)) return t;
  return /^(\p{Extended_Pictographic}|\p{Regional_Indicator}{2}|[#*0-9]️?⃣)(️|\p{Emoji_Modifier}|‍\p{Extended_Pictographic}️?)*$/u.test(t) ? t : "";
}

export function cleanMemberTools(b: Record<string, unknown>): MemberToolsSettings {
  const D = MEMBER_TOOLS_DEFAULTS;
  const topics: FindTopic[] = [];
  for (const raw of Array.isArray(b.findTopics) ? b.findTopics : []) {
    if (!raw || typeof raw !== "object") continue;
    const o = raw as Record<string, unknown>;
    const channelId = snowflake(o.channelId);
    const label = line(o.label, 80);
    if (!channelId || !label) continue;
    topics.push({ label, emoji: cleanOneEmoji(o.emoji), channelId, note: line(o.note, 100) });
    if (topics.length >= FIND_TOPICS_MAX) break;
  }
  const cut = Number(b.splitCut);
  return {
    splitOn: b.splitOn !== false,
    splitCut: Number.isFinite(cut) ? Math.min(100, Math.max(0, Math.round(cut))) : 0,
    currency: typeof b.currency === "string" ? b.currency.trim().slice(0, 4) : D.currency,
    saveOn: b.saveOn !== false,
    saveEmoji: cleanOneEmoji(b.saveEmoji) || D.saveEmoji,
    findOn: b.findOn !== false,
    findTitle: line(b.findTitle, 200) || D.findTitle,
    findTopics: topics,
    findChannelId: snowflake(b.findChannelId),
  };
}

// The same emoji whether Discord sends it with or without the variation selector.
export const sameEmoji = (a: string, b: string) => a.replace(/️/g, "") === b.replace(/️/g, "");

// ---- Snooze pings ----

export const SNOOZE_CHOICES = [
  { id: "2h", label: "2 hours" },
  { id: "8h", label: "8 hours" },
  { id: "tomorrow", label: "Until tomorrow" },
] as const;
export type SnoozeChoice = (typeof SNOOZE_CHOICES)[number]["id"];

// "Until tomorrow" = 24 hours, since the bot doesn't know each member's time zone.
export function snoozeUntil(choice: SnoozeChoice, now = Date.now()): Date {
  const h = choice === "2h" ? 2 : choice === "8h" ? 8 : 24;
  return new Date(now + h * 3600_000);
}

// ---- Run stats ----

export interface RunCount {
  userId: string;
  called: number; // alerts they sent
  joined: number; // alerts they tapped the join button on
  runs: number; // alerts they were part of either way (counted once)
}

// From alerts' reporter and join lists, most runs first.
export function countRuns(alerts: Array<{ reporterId: string; coming: unknown }>): RunCount[] {
  const map = new Map<string, RunCount>();
  const get = (id: string) => map.get(id) ?? map.set(id, { userId: id, called: 0, joined: 0, runs: 0 }).get(id)!;
  for (const a of alerts) {
    const coming = Array.isArray(a.coming) ? a.coming.filter((x): x is string => typeof x === "string") : [];
    const seen = new Set<string>([a.reporterId, ...coming]);
    get(a.reporterId).called++;
    for (const id of new Set(coming)) get(id).joined++;
    for (const id of seen) get(id).runs++;
  }
  return [...map.values()].sort((x, y) => y.runs - x.runs || y.called - x.called || x.userId.localeCompare(y.userId));
}

// The first moment of this month, in UTC.
export const monthStart = (now = new Date()) => new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), 1));

// ---- Staff Tools ----

export const INBOX_KINDS = [
  { id: "ticket", label: "Tickets", emoji: "🎫" },
  { id: "report", label: "Player reports", emoji: "🚩" },
  { id: "appeal", label: "Appeals", emoji: "⚖️" },
  { id: "application", label: "Applications", emoji: "📋" },
  { id: "modmail", label: "Modmail", emoji: "📨" },
  { id: "support", label: "Support DMs", emoji: "💬" },
] as const;
export type InboxKind = (typeof INBOX_KINDS)[number]["id"];
const KIND_IDS = INBOX_KINDS.map((k) => k.id) as string[];

export interface StaffToolsSettings {
  inboxChannelId: string | null;
  inboxKinds: InboxKind[];
}

export function cleanStaffTools(b: Record<string, unknown>): StaffToolsSettings {
  const kinds = Array.isArray(b.inboxKinds) ? b.inboxKinds.filter((k): k is InboxKind => typeof k === "string" && KIND_IDS.includes(k)) : (KIND_IDS as InboxKind[]);
  return { inboxChannelId: snowflake(b.inboxChannelId), inboxKinds: [...new Set(kinds)] };
}

export const STAFF_NOTE_MAX = 1000;

// "3 hours", "2 days": how long something has been waiting.
export function waitedFor(since: Date, now = Date.now()): string {
  const m = Math.max(0, Math.floor((now - since.getTime()) / 60_000));
  if (m < 60) return `${m} min`;
  const h = Math.floor(m / 60);
  if (h < 48) return `${h} hour${h === 1 ? "" : "s"}`;
  const d = Math.floor(h / 24);
  return `${d} days`;
}
