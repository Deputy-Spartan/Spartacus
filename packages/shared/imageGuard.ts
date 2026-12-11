// Image Guard: in the channels you pick, every picture that isn't one of your
// approved pictures is deleted. A picture counts as approved by how it looks
// (a 64-bit fingerprint, so resized or recompressed copies still pass), by
// the words on it (read with AI), or both.

export const IMAGE_GUARD_MODES = ["look", "words", "both"] as const;
export type ImageGuardMode = (typeof IMAGE_GUARD_MODES)[number];

export interface ImageGuardSettings {
  channelIds: string[]; // channels or categories it watches
  approved: string[]; // links to the approved pictures (up to 10)
  mode: ImageGuardMode;
  words: string; // wording the picture must contain (words / both)
  strictness: number; // most fingerprint bits allowed to differ, 0-24
  exemptRoleIds: string[]; // roles that can post any picture
  staffExempt: boolean; // members with Manage Messages can post any picture
  logChannelId: string | null;
  warn: boolean; // tell the member why, then remove the notice
  warnText: string; // {user} = the member's mention
  warnSeconds: number;
}

export const IMAGE_GUARD_DEFAULTS: ImageGuardSettings = {
  channelIds: [],
  approved: [],
  mode: "look",
  words: "",
  strictness: 10,
  exemptRoleIds: [],
  staffExempt: false,
  logChannelId: null,
  warn: true,
  warnText: "{user}, only the approved picture can be posted here.",
  warnSeconds: 8,
};

export const IMAGE_GUARD_MAX_APPROVED = 10;

const snowflakes = (v: unknown, max: number) =>
  Array.isArray(v) ? [...new Set(v.filter((x): x is string => typeof x === "string" && /^\d{5,25}$/.test(x)))].slice(0, max) : [];
const clampInt = (v: unknown, min: number, max: number, dflt: number) => {
  const n = typeof v === "number" ? v : Number(v);
  return Number.isFinite(n) ? Math.min(max, Math.max(min, Math.round(n))) : dflt;
};

export function cleanImageGuard(raw: unknown): ImageGuardSettings {
  const r = (raw && typeof raw === "object" ? raw : {}) as Record<string, unknown>;
  const d = IMAGE_GUARD_DEFAULTS;
  const approved = Array.isArray(r.approved)
    ? [...new Set(r.approved.filter((u): u is string => typeof u === "string" && /^https:\/\/\S{4,1000}$/i.test(u.trim())).map((u) => u.trim()))].slice(0, IMAGE_GUARD_MAX_APPROVED)
    : [];
  return {
    channelIds: snowflakes(r.channelIds, 50),
    approved,
    mode: IMAGE_GUARD_MODES.includes(r.mode as ImageGuardMode) ? (r.mode as ImageGuardMode) : d.mode,
    words: typeof r.words === "string" ? r.words.slice(0, 200) : d.words,
    strictness: clampInt(r.strictness, 0, 24, d.strictness),
    exemptRoleIds: snowflakes(r.exemptRoleIds, 25),
    staffExempt: typeof r.staffExempt === "boolean" ? r.staffExempt : d.staffExempt,
    logChannelId: typeof r.logChannelId === "string" && /^\d{5,25}$/.test(r.logChannelId) ? r.logChannelId : null,
    warn: typeof r.warn === "boolean" ? r.warn : d.warn,
    warnText: typeof r.warnText === "string" && r.warnText.trim() ? r.warnText.slice(0, 500) : d.warnText,
    warnSeconds: clampInt(r.warnSeconds, 3, 60, d.warnSeconds),
  };
}

// Letters and digits only, upper case: "OG Check-In!" and "og checkin" match.
export function normalizeGuardWords(s: string): string {
  return s.toLocaleUpperCase().replace(/[^\p{L}\p{N}]/gu, "");
}

export function guardWordsFound(readText: string, required: string): boolean {
  const need = normalizeGuardWords(required);
  return !!need && normalizeGuardWords(readText).includes(need);
}

// How many of the 64 fingerprint bits differ (64 when either is missing).
export function fingerprintDistance(a: string, b: string): number {
  if (a.length !== 64 || b.length !== 64) return 64;
  let n = 0;
  for (let i = 0; i < 64; i++) if (a[i] !== b[i]) n++;
  return n;
}

export const imageGuardUsesLook = (m: ImageGuardMode) => m !== "words";
export const imageGuardUsesWords = (m: ImageGuardMode) => m !== "look";

// What a check decided, for the bot's log and the dashboard's test box.
export interface ImageGuardVerdict {
  keep: boolean;
  distance: number | null; // closest approved picture, when looks are checked
  closest: string | null; // that picture's link
  wordsRead: string | null; // what AI read on it, when words are checked
  wordsFound: boolean | null;
  notes: string[]; // short reasons, in plain words
}
