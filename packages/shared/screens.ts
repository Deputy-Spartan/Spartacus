// Wide and Tall each keep their own settings. An overlay's settings are its
// Wide ones; `vt` holds what's different on the Tall (?vert=1) link. Words,
// messages, numbers and sounds are the same on both (they're what it says,
// not how it looks), and spot / size / canvas already have a Wide and a Tall
// field of their own.

// Never kept in `vt`: already per screen (ox/tx, zw/zt, canvas/tall canvas) or not a setting.
const NEVER_TALL = new Set(["vt", "ox", "oy", "tx", "ty", "zw", "zt", "canvasW", "canvasH", "tallW", "tallH", "px", "py", "hidden", "updatedAt"]);

// vt is an object, or (for tools, whose settings are all plain values) the same as JSON text.
export type ScreenSettings = { vt?: Record<string, unknown> | string };
export function readVt(vt: unknown): Record<string, unknown> {
  if (typeof vt === "string") {
    try {
      const o = JSON.parse(vt);
      return o && typeof o === "object" && !Array.isArray(o) ? o : {};
    } catch {
      return {};
    }
  }
  return vt && typeof vt === "object" && !Array.isArray(vt) ? (vt as Record<string, unknown>) : {};
}

// The settings as they show on one screen.
export function onScreen<T extends object>(s: T, tall: boolean): T {
  if (!tall) return s;
  return { ...s, ...readVt((s as ScreenSettings).vt) };
}

// A change made while looking at one screen: on Tall, settings that are
// per screen go in `vt`, the rest stay shared.
export function patchOnScreen<T extends object>(s: T, patch: Partial<T>, tall: boolean, shared: (key: string) => boolean): T {
  if (!tall) return { ...s, ...patch };
  const base: Record<string, unknown> = {};
  const old = (s as ScreenSettings).vt;
  const vt: Record<string, unknown> = { ...readVt(old) };
  for (const [k, v] of Object.entries(patch)) {
    if (NEVER_TALL.has(k) || shared(k)) base[k] = v;
    else vt[k] = v;
  }
  return { ...s, ...base, vt: typeof old === "string" ? JSON.stringify(vt) : vt } as T;
}

// Which per-screen settings are different on Tall right now.
export const tallChanges = (s: object) => Object.keys(readVt((s as ScreenSettings).vt));

// The Tall settings, checked the same way as the Wide ones. `clean` cleans a
// whole settings object; only per-screen keys the Wide settings have are kept.
export function cleanVt(rawVt: unknown, wide: Record<string, unknown>, clean: (r: Record<string, unknown>) => Record<string, unknown>, shared: (key: string) => boolean): Record<string, unknown> {
  const raw = readVt(rawVt);
  const keys = Object.keys(raw).filter((k) => !NEVER_TALL.has(k) && !shared(k) && k in wide);
  if (!keys.length) return {};
  const { vt: _vt, ...rest } = wide;
  const merged = clean({ ...rest, ...Object.fromEntries(keys.map((k) => [k, raw[k]])) });
  return Object.fromEntries(keys.filter((k) => k in merged).map((k) => [k, merged[k]]));
}

// Counters and boxes (money, K/D, game, message, win/loss, timer, goal,
// challenge, Discord box, latest follower): only the live numbers and what
// runs them are shared. Words, message lists and sounds are per screen too.
const COUNTER_SHARED = new Set([
  "amount", "kills", "deaths", "streak", "wins", "losses", "cur", "count", "timer", "game", "recentGames", "type", "name", "recent",
  // the message box: which message is up (each screen wraps it to its own list), the one-off message and the cycle clock
  "idx", "need", "say", "seq", "cycle", "cycleAt", "every",
  "timerMode", "timerLen", "target", "autoKick", "upBad",
]);
export const counterShared = (key: string) => COUNTER_SHARED.has(key);

// Tools: what makes them work is shared (AFK commands, the wheel's slices and
// odds, chat commands, whose voice channel). Words, pictures and sounds are per screen.
const TOOL_SHARED = new Set(["list", "followUserId", "extra", "spinCmd", "backCmd", "chatMsg"]);
export const toolSharedKeys = (_words: string[], _textFields: string[]) => (key: string) => TOOL_SHARED.has(key) || /^s\d+$/.test(key);

// The overlay cycle: what's in it and the timing are shared; the look (effect, dots, bar) is per screen.
const CYCLE_SHARED = new Set(["list", "sec", "shuffle", "jump"]);
export const cycleShared = (key: string) => CYCLE_SHARED.has(key);
