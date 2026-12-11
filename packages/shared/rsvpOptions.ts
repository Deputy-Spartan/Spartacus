// Custom RSVP buttons on an event (e.g. "⚔️ Frontline", "⏳ Late", "❌ Out").
// When an event has any, they replace the built-in Tank/DPS/Healer/
// Attending/Absent buttons. Shared by the API (saving), the bot (posting +
// clicks) and the dashboard (editor + preview).

export const RSVP_OPTION_COLORS = ["blue", "grey", "green", "red"] as const;
export type RsvpOptionColor = (typeof RSVP_OPTION_COLORS)[number];

export interface RsvpOption {
  key: string; // stable id inside the event, goes in the button's custom id
  emoji: string;
  label: string;
  color: RsvpOptionColor;
  going: boolean; // false = counts as "not coming" (no reminder ping)
}

export const MAX_RSVP_OPTIONS = 10; // two rows of five buttons

// Button label / embed field name: "⚔️ Frontline".
export function rsvpOptionName(o: Pick<RsvpOption, "emoji" | "label">): string {
  return `${o.emoji ? `${o.emoji} ` : ""}${o.label}`.trim().slice(0, 80);
}

// "Event code": a whole event as JSON text, made outside the dashboard
// (e.g. by Claude) and pasted into Create Event to fill the form.
export interface EventCode {
  title: string;
  description: string;
  startTime: string | null; // ISO time
  reminderMinutesBefore: number | null;
  embedColor: string | null;
  rsvpOptions: RsvpOption[];
}

export function parseEventCode(text: string): EventCode | null {
  let raw: unknown;
  try {
    raw = JSON.parse(text.trim());
  } catch {
    return null;
  }
  if (!raw || typeof raw !== "object" || Array.isArray(raw)) return null;
  const r = raw as Record<string, unknown>;
  const title = typeof r.title === "string" ? r.title.slice(0, 200) : "";
  if (!title) return null;
  const start = typeof r.startTime === "string" ? new Date(r.startTime) : null;
  const mins = Number(r.reminderMinutesBefore);
  return {
    title,
    description: typeof r.description === "string" ? r.description.slice(0, 4000) : "",
    startTime: start && !Number.isNaN(start.getTime()) ? start.toISOString() : null,
    reminderMinutesBefore: Number.isFinite(mins) && mins >= 0 ? Math.round(mins) : null,
    embedColor: typeof r.embedColor === "string" && /^#[0-9a-f]{6}$/i.test(r.embedColor) ? r.embedColor : null,
    rsvpOptions: sanitizeRsvpOptions(r.rsvpOptions),
  };
}

export function sanitizeRsvpOptions(input: unknown): RsvpOption[] {
  if (!Array.isArray(input)) return [];
  const seen = new Set<string>();
  const out: RsvpOption[] = [];
  for (const raw of input) {
    if (out.length >= MAX_RSVP_OPTIONS) break;
    if (!raw || typeof raw !== "object") continue;
    const r = raw as Record<string, unknown>;
    const label = typeof r.label === "string" ? r.label.trim().slice(0, 60) : "";
    const emoji = typeof r.emoji === "string" ? r.emoji.trim().slice(0, 64) : "";
    if (!label && !emoji) continue;
    let key = typeof r.key === "string" ? r.key.toLowerCase().replace(/[^a-z0-9]/g, "").slice(0, 12) : "";
    if (!key || seen.has(key)) {
      let n = out.length + 1;
      while (seen.has(`o${n}`)) n++;
      key = `o${n}`;
    }
    seen.add(key);
    const color = RSVP_OPTION_COLORS.includes(r.color as RsvpOptionColor) ? (r.color as RsvpOptionColor) : "grey";
    out.push({ key, emoji, label: label || emoji, color, going: r.going !== false });
  }
  return out;
}

// Squad Sign-ups: the buttons that take a spot. If none is marked, every
// button does, so a lone "Sign Up" button still fills the spots.
export function spotKeys(options: RsvpOption[]): Set<string> {
  const marked = options.filter((o) => o.going);
  return new Set((marked.length ? marked : options).map((o) => o.key));
}
