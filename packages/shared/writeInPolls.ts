// Posts & Stats › Write-in Polls: members type (or pick a day and time for)
// their own answer, and one results embed under the question keeps updating,
// counting matching answers together.

export const WIP_LIMITS = { title: 256, question: 2000, button: 80, answer: 100 };
export const WIP_MAX = 25; // polls kept per server
export const WIP_TOP = [5, 10, 15, 20] as const;
export const WIP_COLORS = ["#f2b632", "#4a95ff", "#3ecf8e", "#ff6b6b", "#9b59b6", "#eb459e"];
export const WIP_DAYS = ["Monday", "Tuesday", "Wednesday", "Thursday", "Friday", "Saturday", "Sunday"];

// Time zones people pick from (Discord shows 25 options at most).
export const WIP_ZONES: Array<[string, string]> = [
  ["America/New_York", "Eastern (US)"],
  ["America/Chicago", "Central (US)"],
  ["America/Denver", "Mountain (US)"],
  ["America/Phoenix", "Arizona"],
  ["America/Los_Angeles", "Pacific (US)"],
  ["America/Anchorage", "Alaska"],
  ["Pacific/Honolulu", "Hawaii"],
  ["America/Halifax", "Atlantic (Canada)"],
  ["America/Sao_Paulo", "Brazil"],
  ["Europe/London", "UK / Ireland"],
  ["Europe/Berlin", "Central Europe"],
  ["Europe/Helsinki", "Eastern Europe"],
  ["Europe/Moscow", "Moscow"],
  ["Asia/Dubai", "Gulf"],
  ["Asia/Kolkata", "India"],
  ["Asia/Singapore", "Singapore / Philippines"],
  ["Asia/Tokyo", "Japan / Korea"],
  ["Australia/Perth", "Perth"],
  ["Australia/Brisbane", "Brisbane"],
  ["Australia/Sydney", "Sydney / Melbourne"],
  ["Pacific/Auckland", "New Zealand"],
];
export const wipZoneName = (z: string) => WIP_ZONES.find(([id]) => id === z)?.[1] ?? z;

export type WipMode = "time" | "text";

export interface WipInput {
  title: string;
  question: string;
  mode: WipMode; // "time": pick a day + time + time zone; "text": type anything
  button: string;
  color: string;
  channelId: string;
  oneEach: boolean; // answering again changes your answer
  names: boolean; // show @names under each answer
  live: boolean; // results update with every answer (off = only when staff press Update now)
  hideResults: boolean; // results stay hidden until the poll is closed
  top: number; // answers shown in the results embed
  pingRoleIds: string[];
  pingAll: "everyone" | "here" | null;
}

export const WIP_DEFAULTS: WipInput = {
  title: "",
  question: "",
  mode: "time",
  button: "Add your answer",
  color: WIP_COLORS[0],
  channelId: "",
  oneEach: true,
  names: true,
  live: true,
  hideResults: false,
  top: 10,
  pingRoleIds: [],
  pingAll: null,
};

const SNOWFLAKE = /^\d{15,25}$/;

// The input from the dashboard, cleaned. A string is the problem, in plain words.
export function cleanWipInput(raw: Record<string, unknown>): WipInput | string {
  const str = (v: unknown) => (typeof v === "string" ? v.trim() : "");
  const bool = (v: unknown, d: boolean) => (typeof v === "boolean" ? v : d);
  const title = str(raw.title);
  const question = str(raw.question);
  if (!title) return "Give it a title.";
  if (title.length > WIP_LIMITS.title) return `The title is ${title.length - WIP_LIMITS.title} characters too long.`;
  if (question.length > WIP_LIMITS.question) return `The question is ${question.length - WIP_LIMITS.question} characters too long.`;
  const channelId = str(raw.channelId);
  if (!SNOWFLAKE.test(channelId)) return "Pick the channel to post it in.";
  const top = WIP_TOP.includes(Number(raw.top) as (typeof WIP_TOP)[number]) ? Number(raw.top) : WIP_DEFAULTS.top;
  return {
    title,
    question,
    mode: raw.mode === "text" ? "text" : "time",
    button: str(raw.button).slice(0, WIP_LIMITS.button) || WIP_DEFAULTS.button,
    color: typeof raw.color === "string" && /^#[0-9a-f]{6}$/i.test(raw.color) ? raw.color.toLowerCase() : WIP_DEFAULTS.color,
    channelId,
    oneEach: bool(raw.oneEach, true),
    names: bool(raw.names, true),
    live: bool(raw.live, true),
    hideResults: bool(raw.hideResults, false),
    top,
    pingRoleIds: (Array.isArray(raw.pingRoleIds) ? raw.pingRoleIds : []).map(String).filter((id, i, a) => SNOWFLAKE.test(id) && a.indexOf(id) === i).slice(0, 10),
    pingAll: raw.pingAll === "everyone" || raw.pingAll === "here" ? raw.pingAll : null,
  };
}

// ---- free-text answers: the same words count together
// Caps, punctuation, extra spaces and little words don't matter, and
// "7pm", "7 PM" and "7:00pm" are the same.
export function wipTextKey(raw: string): string {
  let s = raw.toLowerCase().replace(/[^a-z0-9: ]/g, " ").replace(/\s+/g, " ").trim();
  s = s.replace(/\b(\d{1,2})(?::(\d{2}))?\s*(am|pm)\b/g, (_, h: string, m: string | undefined, ap: string) => `${Number(h)}${m && m !== "00" ? ":" + m : ""}${ap}`);
  s = s.replace(/\b(the|at|on|a|an)\b/g, " ").replace(/\s+/g, " ").trim();
  return "X" + (s || raw.trim().toLowerCase());
}

// ---- day + time answers: one moment in the week, whatever the time zone
const WEEK = 7 * 24 * 60;

// Minutes the zone is ahead of UTC at that moment (DST included).
export function wipZoneOffset(zone: string, at: Date): number {
  try {
    const parts = new Intl.DateTimeFormat("en-US", { timeZone: zone, hourCycle: "h23", year: "numeric", month: "2-digit", day: "2-digit", hour: "2-digit", minute: "2-digit" }).formatToParts(at);
    const g = (t: string) => Number(parts.find((p) => p.type === t)?.value ?? 0);
    const local = Date.UTC(g("year"), g("month") - 1, g("day"), g("hour") % 24, g("minute"));
    return Math.round((local - Math.floor(at.getTime() / 60000) * 60000) / 60000);
  } catch {
    return 0;
  }
}

// Day (0 = Monday) and hour (0-23) in a time zone → the key for that moment:
// "T" + minutes into the UTC week (Monday 00:00 UTC = 0).
export function wipTimeKey(day: number, hour: number, zone: string, now = new Date()): string {
  const local = day * 1440 + hour * 60;
  return "T" + ((((local - wipZoneOffset(zone, now)) % WEEK) + WEEK) % WEEK);
}

// The next time that moment comes round, as a Unix time (for Discord's <t:…>).
export function wipNextUnix(key: string, now = new Date()): number {
  const mow = Number(key.slice(1));
  const nowMin = ((now.getUTCDay() + 6) % 7) * 1440 + now.getUTCHours() * 60 + now.getUTCMinutes();
  const ahead = (((mow - nowMin) % WEEK) + WEEK) % WEEK;
  return Math.floor(now.getTime() / 60000) * 60 + ahead * 60;
}

// "Friday 7 PM" in a time zone (for the dashboard).
export function wipTimeLabel(key: string, zone: string, now = new Date()): string {
  const at = new Date(wipNextUnix(key, now) * 1000);
  try {
    return new Intl.DateTimeFormat("en-US", { timeZone: zone, weekday: "long", hour: "numeric", minute: "2-digit" }).format(at).replace(":00", "");
  } catch {
    return at.toUTCString();
  }
}

export const wipHourLabel = (h: number) => `${h % 12 || 12} ${h < 12 ? "AM" : "PM"}`;

// ---- counting
export interface WipVoteRow {
  userId: string;
  name: string;
  key: string;
  label: string;
}

export interface WipGroup {
  key: string;
  label: string; // the first way someone wrote it (text answers)
  votes: number;
  users: Array<{ userId: string; name: string }>;
}

// Follow merges ("Fri 7pm" → "Friday 7pm") to the answer they were merged into.
export function wipRoot(key: string, merges: Record<string, string>): string {
  const seen = new Set<string>();
  while (merges[key] && !seen.has(key)) {
    seen.add(key);
    key = merges[key];
  }
  return key;
}

// Matching answers counted together, most votes first.
export function wipGroups(votes: WipVoteRow[], merges: Record<string, string> = {}): WipGroup[] {
  const map = new Map<string, WipGroup>();
  const named = new Set<string>(); // groups already showing the wording of the answer they were merged into
  for (const v of votes) {
    const key = wipRoot(v.key, merges);
    const g = map.get(key) ?? { key, label: v.label, votes: 0, users: [] };
    if (v.key === key && !named.has(key)) {
      g.label = v.label;
      named.add(key);
    }
    g.votes += 1;
    g.users.push({ userId: v.userId, name: v.name });
    map.set(key, g);
  }
  return [...map.values()].sort((a, b) => b.votes - a.votes || a.label.localeCompare(b.label));
}

// A bar of 10 blocks for a share of the votes.
export function wipBar(share: number): string {
  const full = Math.max(0, Math.min(10, Math.round(share * 10)));
  return "▰".repeat(full) + "▱".repeat(10 - full);
}

// The results as the embed's text. Time answers become Discord timestamps,
// which show each person the time in their own time zone.
export function wipResultsText(groups: WipGroup[], o: { top: number; names: boolean; now?: Date }): { text: string; shown: number } {
  const total = groups.reduce((s, g) => s + g.votes, 0);
  const lines: string[] = [];
  let shown = 0;
  for (const [i, g] of groups.slice(0, o.top).entries()) {
    const what = g.key.startsWith("T") ? `<t:${wipNextUnix(g.key, o.now)}:F>` : g.label.replace(/[*_`~|>]/g, "");
    const pct = total ? Math.round((g.votes / total) * 100) : 0;
    let block = `**${i + 1}.** ${i === 0 ? "🥇 " : ""}${what}\n${wipBar(total ? g.votes / total : 0)} **${g.votes}** vote${g.votes === 1 ? "" : "s"} · ${pct}%`;
    if (o.names) {
      const ids = g.users.filter((u) => SNOWFLAKE.test(u.userId)).map((u) => `<@${u.userId}>`);
      if (ids.length) block += `\n${ids.slice(0, 8).join(" ")}${ids.length > 8 ? ` +${ids.length - 8} more` : ""}`;
    }
    if (lines.join("\n\n").length + block.length + 2 > 3900) break;
    lines.push(block);
    shown++;
  }
  return { text: lines.join("\n\n"), shown };
}

// The words under the results.
export function wipFooter(o: { votes: number; people: number; answers: number; shown: number; open: boolean; mode: WipMode }) {
  const bits = [`${o.votes} answer${o.votes === 1 ? "" : "s"} from ${o.people} member${o.people === 1 ? "" : "s"}`, `${o.answers} different`];
  if (o.answers > o.shown) bits.push(`top ${o.shown} shown, all on the dashboard`);
  if (o.mode === "time") bits.push("times show in your own time zone");
  if (!o.open) bits.push("closed");
  return bits.join(" · ");
}

// How to answer, under the question.
export const wipHowTo = (mode: WipMode, oneEach: boolean) =>
  (mode === "time"
    ? "Tap the button, then pick a day, a time and **your** time zone. The bot converts it, so the same moment counts together for everyone."
    : "Tap the button and type your answer. Matching answers count together (caps, spaces and \"7pm\" vs \"7 PM\" don't matter).") +
  (oneEach ? " One answer each: answering again changes yours." : "");

export const wipPingText = (o: { pingRoleIds: string[]; pingAll: string | null }) => [o.pingAll ? `@${o.pingAll}` : "", ...o.pingRoleIds.map((id) => `<@&${id}>`)].filter(Boolean).join(" ");
