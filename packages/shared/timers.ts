// Timers: a countdown message posted in a channel from the dashboard.
// The bot posts one message. Discord's own time codes ("in 29 minutes")
// count down by themselves; the optional big clock ("29m left") is edited by
// the bot once a minute. Edits never notify anyone, so the only pings are
// the first post and, if asked, the "time's up" message.

export const TIMER_MAX_RUNNING = 10;
export const TIMER_MAX_MINUTES = 30 * 24 * 60; // 30 days
export const TIMER_TAGS = ["{countdown}", "{time}", "{date}", "{name}"] as const;
export const TIMER_PRESETS: Array<[number, string]> = [
  [5, "5 min"],
  [15, "15 min"],
  [30, "30 min"],
  [60, "1 hour"],
  [120, "2 hours"],
];
/**
 * Longest message the dashboard takes. An embed holds 4096 characters and a
 * plain post 2000; room is kept for the ping and the big clock lines.
 */
export const TIMER_BODY_MAX = { embed: 4000, plain: 1900 } as const;
export const TIMER_END_MAX = 1900;

export const TIMER_COLORS =["#4a95ff", "#f9c933", "#3ba55d", "#ed4245", "#b9a2ff", "#ff8a3d"];

export interface TimerInput {
  name: string;
  channelId: string | null;
  ping: string | null; // "everyone" | "here" | a role id | null
  style: "embed" | "plain";
  title: string;
  body: string;
  color: string; // #rrggbb
  bigClock: boolean;
  endOn: boolean;
  endMessage: string;
  rePing: boolean;
  deleteWhenDone: boolean;
  /** "down" counts down to endsAt; "up" counts up from startsAt and runs until stopped. */
  mode: "down" | "up";
  startsAt: string | null; // ISO time, count-up only
  endsAt: string; // ISO time (count-up timers get TIMER_NO_END)
  /** Count-up only: ✏️ Update and 🔄 start-over buttons on the post. */
  buttons: boolean;
  /** Who can use the buttons (Manage Server always can). */
  editRoleIds: string[];
  /** Count-up only: count from when the ROB RUN clan server opened, and follow a new one. */
  followClan: boolean;
}

/** Count-up timers never end on their own: they get this far-off end time. */
export const TIMER_NO_END = "9999-12-31T00:00:00.000Z";

export const TIMER_DEFAULTS: Omit<TimerInput, "endsAt" | "startsAt"> = {
  mode: "down",
  name: "Movie night",
  channelId: null,
  ping: null,
  style: "embed",
  title: "🎬 Movie night starts soon",
  body: "Grab snacks and hop in the voice channel. We start {countdown}!",
  color: "#4a95ff",
  bigClock: true,
  endOn: true,
  endMessage: "⏰ Time's up! {name} is starting now.",
  rePing: false,
  deleteWhenDone: false,
  buttons: false,
  editRoleIds: [],
  followClan: false,
};

const snowflake = (v: unknown) => (typeof v === "string" && /^\d{15,25}$/.test(v) ? v : null);
const text = (v: unknown, max: number) => (typeof v === "string" ? v.trim().slice(0, max) : "");

/** Cleans what the dashboard sent. Returns an error sentence instead when it can't be posted. */
export function cleanTimerInput(b: Record<string, unknown>, now = Date.now()): TimerInput | string {
  const channelId = snowflake(b.channelId);
  if (!channelId) return "Pick a channel to post in.";
  const up = b.mode === "up";
  let start: number | null = null;
  let end = new Date(TIMER_NO_END).getTime();
  if (up) {
    start = b.startsAt ? new Date(String(b.startsAt)).getTime() : now;
    if (!Number.isFinite(start) || start > now + 60_000) return "Pick a start time that is now or earlier.";
  } else {
    end = new Date(typeof b.endsAt === "string" ? b.endsAt : "").getTime();
    if (!Number.isFinite(end) || end <= now + 30_000) return "Pick a time at least a minute from now.";
    if (end > now + TIMER_MAX_MINUTES * 60_000) return "Timers can run for 30 days at most.";
  }
  const style = b.style === "plain" ? "plain" : "embed";
  const bodyMax = TIMER_BODY_MAX[style];
  const body = text(b.body, 10_000);
  if (body.length > bodyMax) return `The message is ${body.length} characters. Discord allows ${bodyMax} here${style === "plain" ? " (switch to Embed for up to 4000)" : ""}.`;
  const endMessage = text(b.endMessage, 10_000);
  if (endMessage.length > TIMER_END_MAX) return `The time's up message is ${endMessage.length} characters. Keep it under ${TIMER_END_MAX}.`;
  const title = text(b.title, 256);
  if (!body && !(style === "embed" && title)) return "Write a message first.";
  const ping = b.ping === "everyone" || b.ping === "here" ? b.ping : snowflake(b.ping);
  return {
    name: text(b.name, 60) || "Timer",
    channelId,
    ping,
    style,
    title,
    body,
    color: typeof b.color === "string" && /^#[0-9a-fA-F]{6}$/.test(b.color) ? b.color.toLowerCase() : TIMER_DEFAULTS.color,
    bigClock: b.bigClock !== false,
    endOn: !up && b.endOn !== false,
    endMessage: endMessage || TIMER_DEFAULTS.endMessage,
    rePing: !up && b.rePing === true,
    deleteWhenDone: !up && b.deleteWhenDone === true,
    mode: up ? "up" : "down",
    startsAt: start === null ? null : new Date(start).toISOString(),
    endsAt: new Date(end).toISOString(),
    buttons: up && b.buttons === true,
    editRoleIds: [...new Set((Array.isArray(b.editRoleIds) ? b.editRoleIds : []).map(snowflake).filter((x): x is string => !!x))].slice(0, 25),
    followClan: up && b.followClan === true,
  };
}

/** Swaps the {tags} for Discord time codes, which show in each reader's own time zone. */
export function fillTimerText(s: string, endsAt: Date | string | number, name: string): string {
  const unix = Math.floor(new Date(endsAt).getTime() / 1000);
  return s
    .split("{countdown}").join(`<t:${unix}:R>`)
    .split("{time}").join(`<t:${unix}:t>`)
    .split("{date}").join(`<t:${unix}:D>`)
    .split("{name}").join(name);
}

/** The big clock, to the minute: "1d 2h 5m left", "29m left", "Time's up". */
export function timerClock(msLeft: number): string {
  if (msLeft <= 0) return "Time's up";
  const total = Math.ceil(msLeft / 60_000);
  const d = Math.floor(total / 1440);
  const h = Math.floor(total / 60) % 24;
  const m = total % 60;
  return `${d ? `${d}d ` : ""}${d || h ? `${h}h ` : ""}${m}m left`;
}

/** The count-up clock, to the minute: "0m", "18h 51m", "412d 3h 5m". */
export function timerElapsed(ms: number): string {
  const total = Math.max(0, Math.floor(ms / 60_000));
  const d = Math.floor(total / 1440);
  const h = Math.floor(total / 60) % 24;
  const m = total % 60;
  return `${d ? `${d}d ` : ""}${d || h ? `${h}h ` : ""}${m}m`;
}

/** The mention text for a ping choice. */
export function timerPingText(ping: string | null): string {
  if (!ping) return "";
  if (ping === "everyone" || ping === "here") return `@${ping}`;
  return `<@&${ping}>`;
}

type TimerShape = Pick<TimerInput, "name" | "ping" | "title" | "body" | "color" | "bigClock"> & {
  style: string;
  mode?: string;
  startsAt?: Date | string | number | null;
  endsAt: Date | string | number;
};

/** The timer post as Discord should show it, at time `now`. Shared by the bot and the dashboard preview. */
export function timerMessage(t: TimerShape, now = Date.now()) {
  const up = t.mode === "up";
  // Count-up timers point every tag and the footer at the start time instead.
  const end = up ? new Date(t.startsAt ?? now).getTime() : new Date(t.endsAt).getTime();
  const clock = up ? timerElapsed(now - end) : timerClock(end - now);
  const clockLines = t.bigClock ? `\n\n## ${clock}\n-# Updates every minute` : "";
  const body = fillTimerText(t.body, end, t.name);
  const ping = timerPingText(t.ping);
  if (t.style === "plain") {
    return { content: [ping, body].filter(Boolean).join("\n") + clockLines, embed: null, clock };
  }
  return {
    content: ping || null,
    embed: {
      title: t.title ? fillTimerText(t.title, end, t.name) : null,
      description: (body + clockLines).trim() || null,
      color: t.color,
      footer: up ? "Started" : "Ends",
      timestamp: new Date(end).toISOString(),
    },
    clock,
  };
}

/** The "time's up" post. */
export function timerEndMessage(t: Pick<TimerInput, "name" | "ping" | "endMessage" | "rePing"> & { endsAt: Date | string | number }): string {
  const ping = t.rePing ? timerPingText(t.ping) : "";
  return [ping, fillTimerText(t.endMessage, t.endsAt, t.name)].filter(Boolean).join(" ");
}
