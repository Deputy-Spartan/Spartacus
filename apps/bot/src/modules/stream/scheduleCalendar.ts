import sharp from "sharp";
import type { StreamSlot } from "@prisma/client";
import { CALENDAR_DAYS, CALENDAR_THEMES, SCHEDULE_LOOK_DEFAULTS, addDaysIso, formatTimeOfDay, isValidTimezone, scheduleOccurrences, todayIn, type CalendarLayout, type CalendarLook, type ScheduleLook } from "@spartacus/shared";

// The calendar picture on this week's schedule post: this week's Monday
// onwards (5 weeks, 2 weeks or 1 big week), each stream a colored chip in the
// streamer's color. Times are in the server's time zone (the text post and the
// day buttons show everyone their own).

const FONT = "DejaVu Sans, Segoe UI, Arial, sans-serif";
const W = 1040;
const SUN_FIRST = ["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"];
const PALETTE = ["#FF7A1A", "#4DA3FF", "#36D399", "#E1306C", "#FFB547", "#B48CFF", "#F05D78", "#25F4EE"];


const x = (s: string) => s.replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[c]!);
const cut = (s: string, n: number) => (s.length > n ? `${s.slice(0, n - 1)}…` : s);
// Dark text on light chip colors, white on dark ones.
function ink(hex: string) {
  const n = parseInt(hex.replace("#", ""), 16);
  const lum = 0.299 * ((n >> 16) & 255) + 0.587 * ((n >> 8) & 255) + 0.114 * (n & 255);
  return lum > 150 ? "#0b0d12" : "#ffffff";
}
const shortTime = (min: number) => formatTimeOfDay(min).replace(":00", "").replace(" ", "");

export interface CalendarInput {
  guildName: string;
  timeZone: string;
  layout: CalendarLayout;
  look: CalendarLook;
  style?: ScheduleLook; // the owner's look settings (week start, chips, corners, heading, key, accent)
  slots: StreamSlot[];
  colors: Map<string, string>; // streamerId → color
}

export async function renderScheduleCalendar(c: CalendarInput, now = new Date()): Promise<Buffer> {
  const tz = isValidTimezone(c.timeZone) ? c.timeZone : "UTC";
  const today = todayIn(tz, now);
  const st = c.style ?? SCHEDULE_LOOK_DEFAULTS;
  const off = st.weekStart === "mon" ? 1 : 0;
  const DOW = [...SUN_FIRST.slice(off), ...SUN_FIRST.slice(0, off)];
  const dow = (new Date(`${today}T12:00:00Z`).getUTCDay() - off + 7) % 7;
  // The month grid starts on this week's first day (to line up with the day names);
  // the other layouts start today, so they never show a week that's already over.
  const start = c.layout === "month" ? addDaysIso(today, -dow) : today;
  const days = CALENDAR_DAYS[c.layout];
  const occ = scheduleOccurrences(c.slots, tz, start, days);
  const theme = CALENDAR_THEMES[c.look] ?? CALENDAR_THEMES.steel;
  const L = { ...theme, accent: st.accent || theme.accent };
  const rx = st.rounded ? 10 : 3, chipRx = st.rounded ? 6 : 2;

  // Colors: each streamer's own, otherwise one from the palette by name.
  const names = [...new Set(occ.map((o) => o.slot.streamer))];
  const colorOf = (s: StreamSlot) => (s.streamerId && c.colors.get(s.streamerId)) || PALETTE[names.indexOf(s.streamer) % PALETTE.length];

  const pad = 24, gap = 6, headH = 78, dowH = c.layout === "month" ? 26 : 0;
  const rows = days / 7;
  const cellH = c.layout === "month" ? 112 : c.layout === "two" ? 178 : 330;
  const cellW = (W - pad * 2 - gap * 6) / 7;
  const legendH = st.legend ? 40 : 6;
  const H = pad + headH + dowH + rows * cellH + (rows - 1) * gap + legendH + pad / 2;

  const end = addDaysIso(start, days - 1);
  const label = (d: string, opts: Intl.DateTimeFormatOptions) => new Date(`${d}T12:00:00Z`).toLocaleDateString("en-US", { timeZone: "UTC", ...opts });
  const range = `${label(start, { month: "short", day: "numeric" })} – ${label(end, { month: "short", day: "numeric" })}`;
  const title = c.layout === "month" ? `${label(start, { month: "long" })}${label(end, { month: "long" }) !== label(start, { month: "long" }) ? ` – ${label(end, { month: "long" })}` : ""}` : c.layout === "two" ? "Next 2 weeks" : "Next 7 days";
  const zone = new Intl.DateTimeFormat("en-US", { timeZone: tz, timeZoneName: "short" }).formatToParts(now).find((p) => p.type === "timeZoneName")?.value ?? tz;

  const p: string[] = [];
  p.push(`<svg xmlns="http://www.w3.org/2000/svg" width="${W}" height="${H}" viewBox="0 0 ${W} ${H}">`);
  p.push(`<defs><linearGradient id="bg" x1="0" y1="0" x2="1" y2="1"><stop offset="0" stop-color="${L.bg}"/><stop offset="1" stop-color="${L.bg2}"/></linearGradient></defs>`);
  p.push(`<rect width="${W}" height="${H}" fill="url(#bg)"/>`);
  // Header: the server and the dates.
  p.push(`<circle cx="${pad + 22}" cy="${pad + 30}" r="22" fill="${L.accent}" opacity="0.9"/>`);
  // A small calendar icon (drawn, since emoji don't render in the picture).
  const ic = ink(L.accent), ix = pad + 11, iy = pad + 19;
  p.push(`<rect x="${ix}" y="${iy}" width="22" height="20" rx="3" fill="none" stroke="${ic}" stroke-width="2.4"/><line x1="${ix}" y1="${iy + 6}" x2="${ix + 22}" y2="${iy + 6}" stroke="${ic}" stroke-width="2.4"/><line x1="${ix + 6}" y1="${iy - 3}" x2="${ix + 6}" y2="${iy + 2}" stroke="${ic}" stroke-width="2.4" stroke-linecap="round"/><line x1="${ix + 16}" y1="${iy - 3}" x2="${ix + 16}" y2="${iy + 2}" stroke="${ic}" stroke-width="2.4" stroke-linecap="round"/>`);
  p.push(`<text x="${pad + 56}" y="${pad + 20}" font-family="${FONT}" font-size="13" font-weight="bold" letter-spacing="2" fill="${L.muted}">${x(cut((st.header || `${c.guildName} · Stream calendar`).toUpperCase(), 60))}</text>`);
  p.push(`<text x="${pad + 56}" y="${pad + 50}" font-family="${FONT}" font-size="30" font-weight="bold" fill="${L.fg}">${x(title)}</text>`);
  p.push(`<text x="${W - pad}" y="${pad + 50}" font-family="${FONT}" font-size="16" fill="${L.muted}" text-anchor="end">${x(range)}</text>`);

  let y = pad + headH;
  if (dowH) {
    DOW.forEach((d, i) => p.push(`<text x="${pad + i * (cellW + gap) + cellW / 2}" y="${y + 16}" font-family="${FONT}" font-size="12" font-weight="bold" letter-spacing="1.5" fill="${L.muted}" text-anchor="middle">${d.toUpperCase()}</text>`));
    y += dowH;
  }

  const chipH = c.layout === "month" ? 30 : c.layout === "two" ? 46 : 62;
  const maxChips = c.layout === "month" ? 2 : c.layout === "two" ? 3 : 4;
  for (let i = 0; i < days; i++) {
    const date = addDaysIso(start, i);
    const col = i % 7, row = Math.floor(i / 7);
    const cx = pad + col * (cellW + gap), cy = y + row * (cellH + gap);
    const past = date < today, isToday = date === today;
    p.push(`<g opacity="${past ? 0.4 : 1}">`);
    p.push(`<rect x="${cx}" y="${cy}" width="${cellW}" height="${cellH}" rx="${rx}" fill="${L.panel}" stroke="${isToday ? L.accent : L.line}" stroke-width="${isToday ? 3 : 1}"/>`);
    const dayLabel = c.layout === "month" ? String(Number(date.slice(8))) : `${SUN_FIRST[new Date(`${date}T12:00:00Z`).getUTCDay()]} ${Number(date.slice(8))}`;
    p.push(`<text x="${cx + 10}" y="${cy + 22}" font-family="${FONT}" font-size="${c.layout === "month" ? 15 : 17}" font-weight="bold" fill="${isToday ? L.accent : L.muted}">${x(isToday && c.layout !== "month" ? `Today ${Number(date.slice(8))}` : dayLabel)}${isToday && c.layout === "month" ? " · TODAY" : ""}</text>`);
    const todays = occ.filter((o) => o.date === date);
    todays.slice(0, maxChips).forEach((o, k) => {
      const color = colorOf(o.slot);
      const tx = ink(color);
      const chY = cy + 32 + k * (chipH + 5);
      const time = shortTime(o.slot.startMinutes);
      const game = o.slot.title || "";
      const title = o.slot.streamTitle || "";
      // What each stream shows next to its time (Calendar look › Each stream shows).
      const label = st.chip === "time" ? "" : st.chip === "title" ? title || game || o.slot.streamer : st.chip === "who" ? o.slot.streamer : game || title || o.slot.streamer;
      const second = st.chip === "game" ? title : st.chip === "title" ? game : st.chip === "who" ? game || title : "";
      p.push(`<rect x="${cx + 6}" y="${chY}" width="${cellW - 12}" height="${chipH}" rx="${chipRx}" fill="${color}"/>`);
      if (c.layout === "month") {
        p.push(`<text x="${cx + 12}" y="${chY + 20}" font-family="${FONT}" font-size="12.5" font-weight="bold" fill="${tx}">${x(cut(label ? `${time} ${label}` : time, 17))}</text>`);
      } else {
        const n = c.layout === "two" ? 15 : 14;
        p.push(`<text x="${cx + 12}" y="${chY + 20}" font-family="${FONT}" font-size="15" font-weight="bold" fill="${tx}">${x(time)}</text>`);
        if (label) p.push(`<text x="${cx + 12}" y="${chY + 38}" font-family="${FONT}" font-size="12.5" fill="${tx}">${x(cut(label, n))}</text>`);
        if (c.layout === "week" && second && second !== label) p.push(`<text x="${cx + 12}" y="${chY + 55}" font-family="${FONT}" font-size="12" fill="${tx}" opacity="0.8">${x(cut(second, n))}</text>`);
      }
    });
    if (todays.length > maxChips) p.push(`<text x="${cx + 10}" y="${cy + cellH - 10}" font-family="${FONT}" font-size="12" fill="${L.muted}">+${todays.length - maxChips} more</text>`);
    if (!todays.length && c.layout === "week") p.push(`<text x="${cx + cellW / 2}" y="${cy + cellH / 2}" font-family="${FONT}" font-size="14" fill="${L.muted}" text-anchor="middle">No stream</text>`);
    p.push(`</g>`);
  }

  // Legend: who's who, and the time zone (Discord picture › key).
  const ly = H - legendH / 2 - 2;
  let lx = pad;
  if (!st.legend) {
    p.push(`</svg>`);
    return sharp(Buffer.from(p.join(""))).png().toBuffer();
  }
  for (const n of names.slice(0, 6)) {
    const s = occ.find((o) => o.slot.streamer === n)!.slot;
    p.push(`<rect x="${lx}" y="${ly - 10}" width="13" height="13" rx="3" fill="${colorOf(s)}"/>`);
    p.push(`<text x="${lx + 19}" y="${ly + 1}" font-family="${FONT}" font-size="13" fill="${L.muted}">${x(cut(n, 22))}</text>`);
    lx += 19 + Math.min(22, n.length) * 7.6 + 22;
  }
  p.push(`<text x="${W - pad}" y="${ly + 1}" font-family="${FONT}" font-size="13" fill="${L.muted}" text-anchor="end">Times in ${x(zone)}${occ.length ? "" : " · nothing planned yet"}</text>`);
  p.push(`</svg>`);
  return sharp(Buffer.from(p.join(""))).png().toBuffer();
}
