// Streaming › Overlays › Overlay cycle: counters and boxes take turns in one
// OBS spot. Each one is Off (hidden), Always (its own OBS source, as before)
// or Cycle (shown by the cycle source, so its own source hides). One
// StreamDeckState row holds which ones cycle, in order, and how.
import { OVERLAYS, OVERLAY_KINDS } from "./overlays";
import { cleanCanvas, cleanOffset, cleanTall, cleanZoom } from "./counters";
import { cleanVt, cycleShared } from "./screens";

export const OVERLAY_CYCLE_KEY = "overlay-cycle";

// Everything drawn by the counter engine can take a turn.
export const CYCLE_KINDS = ["money", "kd", ...OVERLAY_KINDS] as const;
export type CycleKind = (typeof CYCLE_KINDS)[number];
export const isCycleKind = (k: unknown): k is CycleKind => CYCLE_KINDS.includes(k as CycleKind);
export const CYCLE_NAMES: Record<CycleKind, string> = {
  money: "💰 Money Counter",
  kd: "🎯 K/D Counter",
  ...(Object.fromEntries(OVERLAY_KINDS.map((k) => [k, `${OVERLAYS[k].icon} ${OVERLAYS[k].title}`])) as Record<(typeof OVERLAY_KINDS)[number], string>),
};

export const CYCLE_EFFECTS = [
  ["fade", "Fade"],
  ["slide", "Slide up"],
  ["side", "Slide across"],
  ["flip", "Flip"],
  ["pop", "Pop"],
  ["cut", "Cut"],
] as const;
export type CycleEffect = (typeof CYCLE_EFFECTS)[number][0];
export const CYCLE_SECONDS = { min: 3, max: 120 };

export type CycleMode = "off" | "always" | "cycle";

export interface OverlayCycle {
  list: CycleKind[]; // the ones that cycle, in the order they show
  sec: number; // time on each
  fx: CycleEffect;
  dots: boolean; // dots under it, one per overlay
  bar: boolean; // a bar that fills until the next one
  shuffle: boolean; // random order each time round
  jump: boolean; // show an overlay right away when its number changes
  ox: number; // dragged on the preview, in % of the canvas
  oy: number;
  tx: number; // the same on the Tall (1080x1920) link
  ty: number;
  zw: number; // its size on the Wide link, % (100 = normal)
  zt: number; // ...and on the Tall link
  canvasW: number; // the Wide link's canvas (OBS browser source size)
  canvasH: number;
  tallW: number; // ...and the Tall link's
  tallH: number;
  vt: Record<string, unknown>; // what's different on the Tall link (screens.ts)
}

export const CYCLE_DEFAULTS: OverlayCycle = {
  list: [], sec: 10, fx: "fade", dots: true, bar: true, shuffle: false, jump: true,
  ox: 0, oy: 0, tx: 0, ty: 0, zw: 100, zt: 100, canvasW: 1400, canvasH: 500, tallW: 1080, tallH: 1920, vt: {},
};

// The Wide settings, plus vt: what's different on the Tall link.
export function cleanCycle(raw: unknown): OverlayCycle {
  const wide = cleanCycleWide(raw);
  return { ...wide, vt: cleanVt((raw as { vt?: unknown } | null)?.vt, wide as unknown as Record<string, unknown>, (x) => cleanCycleWide(x) as unknown as Record<string, unknown>, cycleShared) };
}
function cleanCycleWide(raw: unknown): OverlayCycle {
  const r = (raw && typeof raw === "object" ? raw : {}) as Record<string, unknown>;
  const d = CYCLE_DEFAULTS;
  const b = (k: "dots" | "bar" | "shuffle" | "jump") => (typeof r[k] === "boolean" ? (r[k] as boolean) : d[k]);
  const list = Array.isArray(r.list) ? r.list.filter(isCycleKind).filter((k, i, a) => a.indexOf(k) === i) : [];
  const sec = Math.round(Number(r.sec));
  return {
    list,
    sec: Number.isFinite(sec) ? Math.max(CYCLE_SECONDS.min, Math.min(CYCLE_SECONDS.max, sec)) : d.sec,
    fx: CYCLE_EFFECTS.some(([v]) => v === r.fx) ? (r.fx as CycleEffect) : d.fx,
    dots: b("dots"),
    bar: b("bar"),
    shuffle: b("shuffle"),
    jump: b("jump"),
    ox: cleanOffset(r.ox),
    oy: cleanOffset(r.oy),
    tx: cleanOffset(r.tx),
    ty: cleanOffset(r.ty),
    zw: cleanZoom(r.zw),
    zt: cleanZoom(r.zt),
    ...cleanCanvas(r.canvasW, r.canvasH, d.canvasW, d.canvasH),
    ...cleanTall(r.tallW, r.tallH),
    vt: {},
  };
}

export const inCycle = (c: OverlayCycle, id: string) => (c.list as string[]).includes(id);

// Off / Always / Cycle for one overlay, from the cycle list and the show-on-stream switch.
export const cycleMode = (c: OverlayCycle, shown: boolean, id: string): CycleMode => (inCycle(c, id) ? "cycle" : shown ? "always" : "off");

// The list after one overlay is set to a mode. Cycle adds it at the end.
export function withMode(c: OverlayCycle, id: CycleKind, mode: CycleMode): OverlayCycle {
  const list = c.list.filter((k) => k !== id);
  if (mode === "cycle") list.push(id);
  return { ...c, list };
}
