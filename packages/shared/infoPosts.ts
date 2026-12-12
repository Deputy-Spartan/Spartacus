import { timerClock, timerElapsed } from "./timers";

// Info Board (Posts & Stats › Info Board): a post with headings and the words
// under them, like "Server:" / "US-0 04868", and an optional timer. People
// with a picked role tap ✏️ Update in Discord to change only the words, and
// ⏱️ Set timer to fix the clock. Works for anything: servers, events, raids.

export interface InfoTimer {
  on: boolean;
  label: string; // like "Server Lifetime:"
  mode: "up" | "down"; // up counts from `at`; down counts to `at`
  at: string | null; // ISO time
  followClan: boolean; // count-up: from when the ROB RUN clan server opened
  pos: number; // how many fields sit above it: 0 = the big clock at the top
  note: string; // the small line under the clock; "" = the default. {date} and {relative} fill in
  showNote: boolean; // false hides the small line
}

export const INFO_TIMER_DEFAULTS: InfoTimer = { on: false, label: "Server Lifetime:", mode: "up", at: null, followClan: false, pos: 0, note: "", showNote: true };

/** How the words under a heading look. Set once on the dashboard; every Update keeps it. */
export type InfoFieldStyle = "plain" | "bold" | "big" | "code";
export const INFO_FIELD_STYLES: { id: InfoFieldStyle; label: string; hint: string }[] = [
  { id: "plain", label: "Normal", hint: "" },
  { id: "bold", label: "Bold", hint: "shows in bold" },
  { id: "big", label: "Big", hint: "shows big" },
  { id: "code", label: "Code box", hint: "shows in a code box" },
];

export interface InfoField {
  name: string; // the heading, like "Server:"
  value: string; // the words under it; several lines become a list
  style?: InfoFieldStyle; // missing = plain
}

export interface InfoPostInput {
  channelId: string;
  title: string; // big heading above the post
  fields: InfoField[];
  color: string; // #rrggbb
  logoUrl: string; // small picture, top right
  bannerUrl: string; // big picture, bottom
  footer: string;
  editRoleIds: string[]; // who can tap Update (Manage Server always can)
  timer: InfoTimer;
}

// A Discord pop-up holds 5 boxes at most, so a post has 5 fields at most.
export const INFO_FIELDS_MAX = 5;
export const INFO_POSTS_MAX = 10;

export const INFO_POST_DEFAULTS: Omit<InfoPostInput, "channelId"> = {
  title: "Info Board",
  fields: [
    { name: "What:", value: "Raid night" },
    { name: "Who:", value: "Clan FUBAR" },
    { name: "Bring:", value: "Meds\nArmor\nA full mag" },
  ],
  color: "#5865f2",
  logoUrl: "",
  bannerUrl: "",
  footer: "",
  editRoleIds: [],
  timer: INFO_TIMER_DEFAULTS,
};

/** Cleans the board's timer. `now` fills a missing count-up start. */
export function cleanInfoTimer(v: unknown, now = Date.now()): InfoTimer | string {
  const t = (v && typeof v === "object" ? v : {}) as Record<string, unknown>;
  const on = t.on === true;
  const mode = t.mode === "down" ? "down" : "up";
  const label = text(t.label, 60) || INFO_TIMER_DEFAULTS.label;
  let at = typeof t.at === "string" && t.at ? new Date(t.at).getTime() : NaN;
  if (on && mode === "down" && !Number.isFinite(at)) return "Pick when the timer ends.";
  if (mode === "up" && (!Number.isFinite(at) || at > now)) at = now; // a start can't be in the future
  return { on, label, mode, at: Number.isFinite(at) ? new Date(at).toISOString() : null, followClan: on && mode === "up" && t.followClan === true, pos: Number.isInteger(t.pos) ? Math.min(Math.max(t.pos as number, 0), INFO_FIELDS_MAX) : 0, note: text(t.note, 150).replace(/\n+/g, " "), showNote: t.showNote !== false };
}

/**
 * The timer as the board shows it, and its clock for "changed?" checks.
 * `text` is the big clock at the top of the post; `field` is the shorter
 * version used when the timer sits between fields.
 */
export function infoTimerText(t: InfoTimer, now = Date.now()): { text: string; field: string; clock: string } | null {
  if (!t.on || !t.at) return null;
  const at = new Date(t.at).getTime();
  const unix = Math.floor(at / 1000);
  const up = t.mode === "up";
  const clock = up ? timerElapsed(now - at) : timerClock(at - now);
  const line = t.showNote === false ? "" : (t.note || infoTimerDefaultNote(t.mode, at > now)).replace(/\{date\}/gi, `<t:${unix}:f>`).replace(/\{relative\}/gi, `<t:${unix}:R>`);
  return { clock, text: `**${t.label}**\n## ${clock}${line ? `\n-# ${line}` : ""}`, field: `**${clock}**${line ? `\n${line}` : ""}` };
}

/** The small line under the clock when nobody typed their own. */
export const infoTimerDefaultNote = (mode: "up" | "down", future = true) => (mode === "up" ? "Started {date} · updates every minute" : future ? "Ends {date} ({relative})" : "Ended {date}");

/** The embed's description and fields, with the timer where it was dragged to. */
export function infoBoardLayout(fields: InfoField[], t: InfoTimer, now = Date.now()) {
  const tt = infoTimerText(t, now);
  const list = fields.map((f) => ({ name: `__${f.name}__`.slice(0, 256), value: infoFieldValue(f.value, f.style), inline: infoFieldInline(f.value, f.style) }));
  const pos = Math.min(Math.max(t.pos ?? 0, 0), fields.length);
  if (tt && pos > 0) list.splice(pos, 0, { name: `__${t.label}__`.slice(0, 256), value: tt.field.slice(0, 1024), inline: false });
  return { description: tt && pos === 0 ? tt.text : null, fields: list, clock: tt?.clock ?? null };
}
/** "6d 19h 6m", "2h 30m", "45m" or "45" (minutes) in ms. Null when it can't be read. */
export function parseSpan(s: string): number | null {
  const v = s.toLowerCase().replace(/\s*left$/, "").trim();
  if (!v) return null;
  if (/^\d+$/.test(v)) return Number(v) * 60_000;
  if (!/^(\d+\s*[dhm]\s*)+$/.test(v)) return null;
  let ms = 0;
  for (const [, n, u] of v.matchAll(/(\d+)\s*([dhm])/g)) ms += Number(n) * (u === "d" ? 86400_000 : u === "h" ? 3600_000 : 60_000);
  return ms <= 400 * 86400_000 ? ms : null;
}

const snowflake = (v: unknown) => (typeof v === "string" && /^\d{15,25}$/.test(v) ? v : null);
const text = (v: unknown, max: number) => (typeof v === "string" ? v.replace(/\r/g, "").trim().slice(0, max) : "");
const url = (v: unknown) => {
  const s = text(v, 1000);
  return /^https:\/\/\S+$/.test(s) ? s : "";
};
export const roleIdList = (v: unknown) => [...new Set((Array.isArray(v) ? v : []).map(snowflake).filter((x): x is string => !!x))].slice(0, 25);

export const infoFieldStyle = (v: unknown): InfoFieldStyle => (INFO_FIELD_STYLES.some((s) => s.id === v) ? (v as InfoFieldStyle) : "plain");

/** Cleans what the dashboard sent. Returns an error sentence when it can't be posted. */
export function cleanInfoPost(b: Record<string, unknown>): InfoPostInput | string {
  const channelId = snowflake(b.channelId);
  if (!channelId) return "Pick a channel to post in.";
  const fields = (Array.isArray(b.fields) ? b.fields : [])
    .map((f) => (f && typeof f === "object" ? (f as Record<string, unknown>) : {}))
    .map((f) => ({ name: text(f.name, 45), value: text(f.value, 1000), style: infoFieldStyle(f.style) }))
    .filter((f) => f.name)
    .slice(0, INFO_FIELDS_MAX);
  if (!fields.length) return "Add at least one field with a heading.";
  const timer = cleanInfoTimer(b.timer);
  if (typeof timer === "string") return timer;
  timer.pos = Math.min(timer.pos, fields.length);
  return {
    timer,
    channelId,
    title: text(b.title, 200),
    fields,
    color: typeof b.color === "string" && /^#[0-9a-fA-F]{6}$/.test(b.color) ? b.color.toLowerCase() : INFO_POST_DEFAULTS.color,
    logoUrl: url(b.logoUrl),
    bannerUrl: url(b.bannerUrl),
    footer: text(b.footer, 200),
    editRoleIds: roleIdList(b.editRoleIds),
  };
}

/**
 * The words under a heading as Discord shows them. Several lines become a
 * list, and anything after "T1:" is bold: "• T1: **Chuds - Fairfield #1**".
 * The heading's style is added on top: Bold wraps each line in **, Big makes
 * each line a ### heading, Code box puts it all in a copyable box. Lines the
 * person already formatted with ** are left alone.
 */
export function infoFieldValue(value: string, style: InfoFieldStyle = "plain"): string {
  const lines = value.split("\n").map((l) => l.trim()).filter(Boolean);
  if (!lines.length) return "-";
  if (style === "code") return "```\n" + lines.join("\n").replace(/```/g, "'''").slice(0, 1010) + "\n```";
  // Small grey lines ("-# note") and headings keep their own look.
  const own = (l: string) => /^(-#|#{1,3}) /.test(l);
  const bold = (l: string) => (l.includes("**") || own(l) ? l : `**${l}**`);
  if (style === "big") return lines.map((l) => (own(l) ? l : `### ${l}`)).join("\n").slice(0, 1024);
  if (lines.length === 1) return (style === "bold" ? bold(lines[0]) : lines[0]).slice(0, 1024);
  return lines
    .map((l) => {
      if (own(l)) return l;
      if (style === "bold") return `• ${bold(l)}`;
      const i = l.indexOf(":");
      return i > 0 && i < 20 && l.slice(i + 1).trim() && !l.includes("**") ? `• ${l.slice(0, i + 1)} **${l.slice(i + 1).trim()}**` : `• ${l}`;
    })
    .join("\n")
    .slice(0, 1024);
}

/** Short one-line fields sit side by side; lists, big words and code boxes get their own row. */
export const infoFieldInline = (value: string, style: InfoFieldStyle = "plain") => style !== "big" && style !== "code" && !value.includes("\n") && value.length <= 40;
/** May this member use Update? Manage Server always can; else one of the picked roles. */
export const canUpdatePost = (memberRoleIds: string[], manageServer: boolean, editRoleIds: string[]) => manageServer || editRoleIds.some((r) => memberRoleIds.includes(r));

/** "1d 2h 5m" typed in the pop-up as days, hours and minutes, in ms. Null when it doesn't add up. */
export function upForMs(days: string, hours: string, minutes: string): number | null {
  const n = (s: string) => (s.trim() === "" ? 0 : Number(s.trim()));
  const [d, h, m] = [n(days), n(hours), n(minutes)];
  if (![d, h, m].every((x) => Number.isInteger(x) && x >= 0) || d > 365 || h > 1000 || m > 100000) return null;
  return ((d * 24 + h) * 60 + m) * 60_000;
}
