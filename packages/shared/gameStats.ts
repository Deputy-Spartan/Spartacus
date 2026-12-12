// Game Stats on profile cards: members log their own stats in Discord and
// the card shows a row per game. Shared by the bot (logging, the card), the
// API (settings, approvals, undo) and the dashboard.

export type GameStatType = "FPS" | "RP" | "SURVIVAL";
export const GAME_STAT_TYPES: GameStatType[] = ["FPS", "RP", "SURVIVAL"];
export const GAME_TYPE_NAMES: Record<GameStatType, string> = { FPS: "Shooter", RP: "Roleplay", SURVIVAL: "Survival" };

export const GAME_STATS = {
  kd: { name: "K/D", short: "K/D" },
  kills: { name: "Kills", short: "KILLS" },
  deaths: { name: "Deaths", short: "DEATHS" },
  wins: { name: "Wins", short: "WINS" },
  headshot: { name: "Headshot %", short: "HS%" },
  prison: { name: "Prison time", short: "PRISON" },
  arrests: { name: "Arrests", short: "ARRESTS" },
  fines: { name: "Fines", short: "FINES" },
  escapes: { name: "Escapes", short: "ESCAPES" },
  days: { name: "Days survived", short: "DAYS" },
  raids: { name: "Raids", short: "RAIDS" },
  wipes: { name: "Wipes", short: "WIPES" },
} as const;
export type GameStatKey = keyof typeof GAME_STATS;
export const GAME_STAT_KEYS = Object.keys(GAME_STATS) as GameStatKey[];

export const DEFAULT_GAME_STATS: Record<GameStatType, GameStatKey[]> = {
  FPS: ["kd", "kills", "deaths", "wins", "headshot"],
  RP: ["prison", "arrests", "kd", "fines", "escapes"],
  SURVIVAL: ["days", "raids", "kd", "wipes"],
};

export const MAX_GAME_STATS_SHOWN = 5; // stat cells in one card row
export const MAX_CARD_GAMES = 3; // game rows on a card
export const MAX_PROFILE_GAME_DEFS = 25; // games a server can set up (one select menu)
export const GAME_NAME_MAX = 40;
export const ACHIEVEMENT_MAX = 80;
export const CHARGE_MAX = 100;

// Counters a member adds to directly ("More stats" in Discord, /stats add).
// headshot is set, not added: it's their current percentage.
export const ADDABLE_STATS = ["wins", "arrests", "fines", "escapes", "days", "raids", "wipes", "headshot"] as const;
export type AddableStat = (typeof ADDABLE_STATS)[number];

export interface GameStatTotals {
  kills: number;
  deaths: number;
  wins: number;
  prisonMonths: number;
  arrests: number;
  fines: number;
  escapes: number;
  days: number;
  raids: number;
  wipes: number;
  headshotPct: number | null;
}

export const EMPTY_TOTALS: GameStatTotals = {
  kills: 0,
  deaths: 0,
  wins: 0,
  prisonMonths: 0,
  arrests: 0,
  fines: 0,
  escapes: 0,
  days: 0,
  raids: 0,
  wipes: 0,
  headshotPct: null,
};

export type StatLogKind = "MATCH" | "PRISON" | "ACHIEVEMENT" | "SCREENSHOT" | "QUICK";
export type StatLogStatus = "APPROVED" | "PENDING" | "DENIED";

export interface StatLogLike {
  kind: StatLogKind;
  data: unknown;
  status: StatLogStatus;
  createdAt?: Date | string;
}

const int = (v: unknown, min: number, max: number) => {
  const n = typeof v === "number" ? v : typeof v === "string" ? Number(v) : NaN;
  return Number.isFinite(n) ? Math.max(min, Math.min(max, Math.round(n))) : 0;
};

export function cleanGameStatList(raw: unknown, type: GameStatType): GameStatKey[] {
  const list = (Array.isArray(raw) ? raw : []).filter((k): k is GameStatKey => typeof k === "string" && k in GAME_STATS);
  const unique = [...new Set(list)].slice(0, MAX_GAME_STATS_SHOWN);
  return unique.length ? unique : DEFAULT_GAME_STATS[type];
}

export function cleanGameType(raw: unknown): GameStatType {
  return GAME_STAT_TYPES.includes(raw as GameStatType) ? (raw as GameStatType) : "FPS";
}

// What one log entry adds. A QUICK entry is { stat, n } (headshot sets it).
export function totalsFromLogs(logs: StatLogLike[]): GameStatTotals {
  const t: GameStatTotals = { ...EMPTY_TOTALS };
  // Oldest first, so the latest headshot % wins.
  const ordered = [...logs].sort((a, b) => new Date(a.createdAt ?? 0).getTime() - new Date(b.createdAt ?? 0).getTime());
  for (const log of ordered) {
    if (log.status !== "APPROVED") continue;
    const d = (log.data && typeof log.data === "object" ? log.data : {}) as Record<string, unknown>;
    if (log.kind === "MATCH") {
      t.kills += int(d.kills, 0, 1000);
      t.deaths += int(d.deaths, 0, 1000);
      if (d.won === true) t.wins += 1;
    } else if (log.kind === "PRISON") {
      t.prisonMonths += int(d.months, 0, 99 * 12 + 11);
    } else if (log.kind === "QUICK") {
      const stat = d.stat;
      const n = int(d.n, -1000, 100000);
      if (stat === "kills") t.kills = Math.max(0, t.kills + n);
      else if (stat === "deaths") t.deaths = Math.max(0, t.deaths + n);
      else if (stat === "headshot") t.headshotPct = int(d.n, 0, 100);
      else if (typeof stat === "string" && (ADDABLE_STATS as readonly string[]).includes(stat)) {
        const k = stat as Exclude<AddableStat, "headshot">;
        t[k] = Math.max(0, t[k] + n);
      }
    }
  }
  return t;
}

export function kdOf(t: Pick<GameStatTotals, "kills" | "deaths">): string {
  return (t.kills / Math.max(t.deaths, 1)).toFixed(2);
}

export function prisonText(months: number): string {
  const y = Math.floor(months / 12);
  const m = months % 12;
  return `${y}y ${m}m`;
}

const num = (n: number) => n.toLocaleString("en-US");

export function formatGameStat(key: GameStatKey, t: GameStatTotals): string {
  switch (key) {
    case "kd":
      return kdOf(t);
    case "prison":
      return prisonText(t.prisonMonths);
    case "headshot":
      return t.headshotPct == null ? "—" : `${t.headshotPct}%`;
    default:
      return num(t[key]);
  }
}

export function hasAnyStats(t: GameStatTotals): boolean {
  return Object.entries(t).some(([k, v]) => (k === "headshotPct" ? v != null : (v as number) > 0));
}

// Months from the prison modal / command: years 0-99, months 0-11.
export function prisonMonthsOf(years: unknown, months: unknown): number {
  return int(years, 0, 99) * 12 + int(months, 0, 11);
}

// Short line about one entry, for lists and the approval message.
export function describeStatLog(kind: StatLogKind, data: unknown): string {
  const d = (data && typeof data === "object" ? data : {}) as Record<string, unknown>;
  switch (kind) {
    case "MATCH":
      return `Match: ${int(d.kills, 0, 1000)} kills, ${int(d.deaths, 0, 1000)} deaths${d.won === true ? ", won" : ""}`;
    case "PRISON":
      return `Prison: ${prisonText(int(d.months, 0, 99 * 12 + 11))}${typeof d.charge === "string" && d.charge ? ` for ${d.charge}` : ""}`;
    case "ACHIEVEMENT":
      return `Achievement: ${typeof d.text === "string" ? d.text : ""}`;
    case "SCREENSHOT":
      return `Screenshot${typeof d.note === "string" && d.note ? `: ${d.note}` : ""}`;
    case "QUICK": {
      const stat = typeof d.stat === "string" && d.stat in GAME_STATS ? GAME_STATS[d.stat as GameStatKey].name : "Stat";
      const n = int(d.n, -1000, 100000);
      return d.stat === "headshot" ? `${stat} set to ${n}%` : `${n >= 0 ? "+" : ""}${n} ${stat}`;
    }
  }
}

export const GAME_STATS_DEFAULTS = {
  enabled: false,
  approvePrison: true,
  approvalChannelId: null as string | null,
  proofKillThreshold: 30,
};
