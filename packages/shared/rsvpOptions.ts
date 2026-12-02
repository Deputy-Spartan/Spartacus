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
