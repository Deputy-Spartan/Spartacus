// Channel Locks › Text rules: keep only messages whose text is numbers,
// letters, numbers + letters (with an optional length), or one of a list of
// exact messages. Shared so the bot and the dashboard's tester agree.

export type LockTextMode = "numbers" | "letters" | "both" | "exact";
export type LockTextLength = "any" | "exact" | "between";

export interface LockTextRule {
  mode: LockTextMode;
  length: LockTextLength;
  n: number; // for length "exact"
  min: number; // for length "between"
  max: number;
  spaces: boolean; // spaces allowed (never counted)
  list: string[]; // for mode "exact"
  ignoreCaps: boolean; // for mode "exact"
}

export const LOCK_TEXT_MAX_LIST = 50;
export const LOCK_TEXT_MAX_LEN = 2000;

export const LOCK_TEXT_DEFAULTS: LockTextRule = {
  mode: "numbers",
  length: "any",
  n: 4,
  min: 1,
  max: 10,
  spaces: false,
  list: [],
  ignoreCaps: true,
};

const MODES: LockTextMode[] = ["numbers", "letters", "both", "exact"];
const LENGTHS: LockTextLength[] = ["any", "exact", "between"];
const count = (v: unknown, fallback: number) => {
  const n = Math.round(Number(v));
  return Number.isFinite(n) ? Math.max(1, Math.min(LOCK_TEXT_MAX_LEN, n)) : fallback;
};

/** Cleans a saved or sent rule. null/undefined/false means no text rule. */
export function cleanLockTextRule(v: unknown): LockTextRule | null {
  if (!v || typeof v !== "object") return null;
  const b = v as Record<string, unknown>;
  const D = LOCK_TEXT_DEFAULTS;
  let min = count(b.min, D.min);
  let max = count(b.max, D.max);
  if (min > max) [min, max] = [max, min];
  const list: string[] = [];
  for (const w of Array.isArray(b.list) ? b.list : []) {
    if (typeof w !== "string") continue;
    const t = w.trim().slice(0, 200);
    if (t && !list.includes(t)) list.push(t);
    if (list.length >= LOCK_TEXT_MAX_LIST) break;
  }
  return {
    mode: MODES.includes(b.mode as LockTextMode) ? (b.mode as LockTextMode) : D.mode,
    length: LENGTHS.includes(b.length as LockTextLength) ? (b.length as LockTextLength) : D.length,
    n: count(b.n, D.n),
    min,
    max,
    spaces: b.spaces === true,
    list,
    ignoreCaps: b.ignoreCaps !== false,
  };
}

const WHAT: Record<Exclude<LockTextMode, "exact">, string> = { numbers: "numbers", letters: "letters", both: "numbers and letters" };
const PATTERN: Record<Exclude<LockTextMode, "exact">, RegExp> = { numbers: /^[0-9]+$/, letters: /^\p{L}+$/u, both: /^[\p{L}0-9]+$/u };

/** Why the text breaks the rule, or null when it's allowed. */
export function lockTextProblem(rule: LockTextRule, text: string): string | null {
  const t = text.trim();
  if (!t) return null; // nothing to check (an image with no caption, say)
  if (rule.mode === "exact") {
    // An empty list checks nothing, so a half-made rule never wipes a channel.
    if (!rule.list.length) return null;
    const hit = rule.list.some((w) => (rule.ignoreCaps ? w.toLowerCase() === t.toLowerCase() : w === t));
    return hit ? null : "Not one of the allowed messages.";
  }
  if (!rule.spaces && /\s/.test(t)) return "Spaces aren't allowed.";
  const core = t.replace(/\s+/g, "");
  if (!PATTERN[rule.mode].test(core)) return `Only ${WHAT[rule.mode]} are allowed.`;
  const n = [...core].length;
  if (rule.length === "exact" && n !== rule.n) return `Must be exactly ${rule.n} characters (this has ${n}).`;
  if (rule.length === "between" && (n < rule.min || n > rule.max)) return `Must be ${rule.min} to ${rule.max} characters (this has ${n}).`;
  return null;
}

// ---- How the member is told ----
// "notice": the bot deletes the message and posts a public "your message was
// removed" with a button that shows the hidden message (removed after
// noticeSeconds, or once tapped). "automod": Discord's AutoMod blocks the
// message before anyone sees it and shows only the sender a short note.
export const LOCK_NOTICE_SECONDS = [0, 5, 10, 30] as const; // 0 = keep it
export const LOCK_AUTOMOD_NOTE_MAX = 150;
export const LOCK_AUTOMOD_NOTE_DEFAULT = "That message isn't allowed in this channel.";

/**
 * The AutoMod regex patterns that catch a message breaking the rule (Discord
 * blocks a message when any pattern is found in it). null when AutoMod can't
 * express the rule (exact match), so the bot's own notice is used instead.
 * Image-only messages have no text and never match.
 */
export function lockTextAutomodPatterns(rule: LockTextRule): string[] | null {
  if (rule.mode === "exact") return null;
  const allowed = { numbers: "0-9", letters: "\\p{L}", both: "\\p{L}0-9" }[rule.mode];
  // Any character outside the allowed set (a space too, unless spaces are on).
  const out = [`[^${allowed}${rule.spaces ? "\\s" : ""}]`];
  const tooShort = (n: number) => (n > 1 ? `^\\s*(\\S\\s*){1,${n - 1}}$` : null);
  const tooLong = (n: number) => `(\\S\\s*){${n + 1}}`;
  if (rule.length === "exact") out.push(...[tooShort(rule.n), tooLong(rule.n)].filter((p): p is string => !!p));
  if (rule.length === "between") out.push(...[tooShort(rule.min), tooLong(rule.max)].filter((p): p is string => !!p));
  return out;
}

/** A short line for the locks list, like "numbers only, exactly 4". */
export function lockTextSummary(rule: LockTextRule): string {
  if (rule.mode === "exact") return `exact match (${rule.list.length})`;
  const len = rule.length === "any" ? "" : rule.length === "exact" ? `, exactly ${rule.n}` : `, ${rule.min}-${rule.max} long`;
  return `${WHAT[rule.mode]} only${len}`;
}

/** AutoMod notes are plain text: {channel} becomes "#name", and {user} is dropped (the note only goes to them). */
export function fillAutomodNote(note: string, channelName: string): string {
  const text = note
    .replace(/\{channel\}/g, `#${channelName}`)
    .replace(/^\s*\{user\}\s*[,:!-]?\s*/i, "")
    .replace(/\{user\}/g, "you")
    .trim();
  return (text ? text[0].toUpperCase() + text.slice(1) : LOCK_AUTOMOD_NOTE_DEFAULT).slice(0, LOCK_AUTOMOD_NOTE_MAX);
}
