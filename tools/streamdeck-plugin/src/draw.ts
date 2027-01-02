import { GLYPHS } from "./glyphs.gen";

export interface Face {
  title: string;
  line: string;
  tone: "" | "red" | "green" | "warn" | "off";
  pct?: number;
}

// Every key is drawn here as one image: a line icon in the state's color, the
// action's name, and a status pill. Stream Deck's own title stays empty, so
// nothing overlaps and the type is the same on every key.
const ACCENT: Record<string, string> = { "": "#8fb3dc", red: "#f87171", green: "#4ade80", warn: "#fbbf24", off: "#9ca3af" };
const FONT = "Segoe UI, SF Pro Display, Helvetica Neue, Helvetica, Arial, sans-serif";
const esc = (t: string) => t.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;");
// Emoji don't draw reliably inside key images, so they're left off the text.
export const plain = (t: string) => t.replace(/[\u{1F000}-\u{1FAFF}\u{2600}-\u{27BF}\u{FE0F}\u{200D}]/gu, "").replace(/\s+/g, " ").trim();
export const clip = (t: string, n: number) => (t.length > n ? `${t.slice(0, n - 1).trimEnd()}…` : t);
const dataUrl = (svg: string) => `data:image/svg+xml;charset=utf8,${encodeURIComponent(svg)}`;
const glyph = (name: string | undefined, color: string, x: number, y: number, size: number) =>
  `<g transform="translate(${x} ${y}) scale(${size / 24})" fill="none" stroke="${color}" stroke-width="2" stroke-linecap="round" stroke-linejoin="round">${GLYPHS[name ?? ""] ?? ""}</g>`;

export function keyImage(face: Face, glyphName: string | undefined, pressAgain: boolean) {
  const tone = pressAgain ? "warn" : face.tone;
  const accent = ACCENT[tone] ?? ACCENT[""];
  const title = clip(plain(face.title), 16);
  const titleSize = title.length > 13 ? 14 : title.length > 10 ? 16 : 18;
  const status = clip(plain(pressAgain ? "Press again" : face.line).toUpperCase(), 14);
  const pillW = Math.min(128, Math.max(48, Math.round(status.length * 8.4 + 22)));
  const pill = status
    ? `<rect x="${72 - pillW / 2}" y="104" width="${pillW}" height="26" rx="13" fill="${accent}" fill-opacity="0.16" stroke="${accent}" stroke-opacity="0.55"/><text x="72" y="121.5" text-anchor="middle" font-family="${FONT}" font-size="13" font-weight="700" letter-spacing="0.6" fill="${accent}">${esc(status)}</text>`
    : "";
  const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="144" height="144" viewBox="0 0 144 144">
<defs><linearGradient id="bg" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="#1f232c"/><stop offset="1" stop-color="#121419"/></linearGradient>
<radialGradient id="glow" cx="0.5" cy="0.28" r="0.55"><stop offset="0" stop-color="${accent}" stop-opacity="0.22"/><stop offset="1" stop-color="${accent}" stop-opacity="0"/></radialGradient></defs>
<rect width="144" height="144" rx="22" fill="url(#bg)"/><rect width="144" height="144" rx="22" fill="url(#glow)"/>
<rect x="1" y="1" width="142" height="142" rx="21" fill="none" stroke="${pressAgain ? accent : "#ffffff"}" stroke-opacity="${pressAgain ? 0.9 : 0.07}" stroke-width="2"/>
${glyph(glyphName, accent, 50, 16, 44)}
<text x="72" y="${status ? 89 : 104}" text-anchor="middle" font-family="${FONT}" font-size="${titleSize}" font-weight="600" fill="#f3f4f6">${esc(title)}</text>
${pill}</svg>`;
  return dataUrl(svg);
}
export const iconImage = (glyphName: string | undefined, tone: string) =>
  dataUrl(`<svg xmlns="http://www.w3.org/2000/svg" width="48" height="48" viewBox="0 0 48 48">${glyph(glyphName, ACCENT[tone] ?? ACCENT[""], 6, 6, 36)}</svg>`);

// A Sampler key: its name, the sound wave (or a record dot), and the time.
export function sampleImage(o: { title: string; line: string; state: "empty" | "rec" | "ready" | "play"; bars: number[]; done: number }) {
  const bg = o.state === "rec" ? "#c81e24" : o.state === "play" ? "#0d2c40" : "#121419";
  const title = clip(plain(o.title), 16);
  const size = title.length > 13 ? 15 : title.length > 10 ? 17 : 20;
  const art =
    o.state === "rec"
      ? `<rect x="52" y="48" width="40" height="40" rx="8" fill="#ffffff"/>`
      : o.bars.length
        ? o.bars.map((v, i) => { const h = Math.max(5, v * 52); return `<rect x="${14 + i * 9.9}" y="${(69 - h / 2).toFixed(1)}" width="6.5" height="${h.toFixed(1)}" rx="3.2" fill="${o.state === "play" && i < o.done * o.bars.length ? "#58bdff" : "#9aa0aa"}"/>`; }).join("")
        : `<circle cx="72" cy="68" r="21" fill="none" stroke="#9aa0aa" stroke-width="4"/>`;
  return dataUrl(`<svg xmlns="http://www.w3.org/2000/svg" width="144" height="144" viewBox="0 0 144 144"><rect width="144" height="144" rx="22" fill="${bg}"/>
<text x="72" y="29" text-anchor="middle" font-family="${FONT}" font-size="${size}" font-weight="600" fill="#f3f4f6">${esc(title)}</text>${art}
<text x="72" y="127" text-anchor="middle" font-family="${FONT}" font-size="20" font-weight="600" fill="${o.state === "rec" ? "#ffffff" : "#c5c9d1"}">${esc(o.line)}</text></svg>`);
}

// A GoXLR-style key: its name, an icon or big letters, and a light along the
// bottom that glows when it's on.
export function litImage(o: { title: string; big?: string; glyph?: string; on: boolean; color: string; line: string }) {
  const title = clip(plain(o.title), 14), line = clip(plain(o.line), 15), c = o.color;
  const art = o.big
    ? `<text x="72" y="${o.big.length > 2 ? 83 : 92}" text-anchor="middle" font-family="${FONT}" font-size="${o.big.length > 2 ? 32 : 56}" font-weight="700" fill="${c}">${esc(o.big)}</text>`
    : glyph(o.glyph, c, 45, line ? 40 : 45, 54);
  return dataUrl(`<svg xmlns="http://www.w3.org/2000/svg" width="144" height="144" viewBox="0 0 144 144"><rect width="144" height="144" rx="22" fill="#121419"/>${o.on ? `<rect width="144" height="144" rx="22" fill="${c}" fill-opacity="0.32"/>` : ""}
<text x="72" y="28" text-anchor="middle" font-family="${FONT}" font-size="${title.length > 11 ? 16 : title.length > 9 ? 18 : 20}" font-weight="600" fill="#f3f4f6">${esc(title)}</text>${art}
${line ? `<text x="72" y="118" text-anchor="middle" font-family="${FONT}" font-size="${line.length > 10 ? 15 : 18}" font-weight="600" fill="#d5d8de">${esc(line)}</text>` : ""}
<rect x="40" y="128" width="64" height="6" rx="3" fill="${c}" fill-opacity="${o.on ? 1 : 0.25}"/></svg>`);
}