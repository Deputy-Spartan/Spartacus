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
