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

/** A short line for the locks list, like "numbers only, exactly 4". */
export function lockTextSummary(rule: LockTextRule): string {
  if (rule.mode === "exact") return `exact match (${rule.list.length})`;
  const len = rule.length === "any" ? "" : rule.length === "exact" ? `, exactly ${rule.n}` : `, ${rule.min}-${rule.max} long`;
  return `${WHAT[rule.mode]} only${len}`;
}
