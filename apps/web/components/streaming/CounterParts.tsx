"use client";

import { useEffect, useRef, useState, type ReactNode } from "react";
import {
  CANVAS_SIZES,
  COUNTER_COLORS,
  COUNTER_CORNERS,
  COUNTER_DSIZES,
  COUNTER_DSTYLES,
  COUNTER_FONTS,
  COUNTER_IDLES,
  COUNTER_LOOKS,
  COUNTER_OUTLINES,
  COUNTER_SPEEDS,
  COUNTER_SPOTS,
  COUNTER_VOLUMES,
  TALL_H,
  TALL_SIZES,
  TALL_W,
  ZOOM_MAX,
  ZOOM_MIN,
  onScreen,
  patchOnScreen,
  tallChanges,
  type AnimChoice,
  type CounterLook,
} from "@spartacus/shared";
import { NeonCard } from "../ui/NeonCard";
import { SaveStatus } from "../ui/SaveStatus";
import type { AutoSaveStatus } from "../../lib/useAutoSave";
import { ToggleSwitch } from "../ui/ToggleSwitch";

// Streaming › Money Counter and K/D Counter: the parts both pages share.

export const hint = "text-xs text-slate-500";
export const field = "w-full min-w-0 bg-base-950 border border-white/10 rounded-lg p-2.5 text-sm";
export const button = "text-sm px-3 py-2 rounded-lg border border-white/10 text-slate-300 hover:text-white hover:border-white/30 transition-colors disabled:opacity-40";

// The OBS canvas: the box sits in the middle, with room for the +/- around it.
export const OBS_W = 1400;
export const OBS_H = 500;

const FONT_LINK =
  "https://fonts.googleapis.com/css2?family=Lilita+One&family=Bangers&family=Russo+One&family=Black+Ops+One&family=Bebas+Neue&family=Luckiest+Guy&family=Teko:wght@600&family=Barlow+Condensed:wght@700&family=Fredoka:wght@600&family=Permanent+Marker&display=swap";

// A row of pick-one buttons.
export function Choices<T extends string | number>({
  title,
  items,
  value,
  onPick,
  cols = 3,
  render,
}: {
  title: ReactNode;
  items: ReadonlyArray<readonly [T, string, ...unknown[]]>;
  value: T;
  onPick: (v: T) => void;
  cols?: 2 | 3 | 4;
  render?: (item: readonly [T, string, ...unknown[]]) => ReactNode;
}) {
  const grid = cols === 4 ? "grid-cols-4" : cols === 2 ? "grid-cols-2" : "grid-cols-3";
  return (
    <div className="mt-4">
      <p className="text-sm mb-1.5">{title}</p>
      <div className={`grid ${grid} gap-2`}>
        {items.map((item) => {
          const [id, name] = item;
          return (
            <button
              key={String(id)}
              type="button"
              onClick={() => onPick(id)}
              aria-pressed={value === id}
              className={`text-sm rounded-lg border px-1.5 py-2 transition-colors min-w-0 ${value === id ? "border-neon-blue bg-neon-blue/10 text-white font-semibold" : "border-white/10 text-slate-300 hover:border-white/25"}`}
            >
              {render ? render(item) : name}
            </button>
          );
        })}
      </div>
    </div>
  );
}

// The animation picker: bigger buttons with a line about each.
export function AnimChoices({ items, value, onPick }: { items: ReadonlyArray<AnimChoice>; value: string; onPick: (v: string) => void }) {
  return (
    <>
      <p className="text-sm mt-4 mb-1.5">Animation</p>
      <div className="grid grid-cols-2 sm:grid-cols-3 gap-2">
        {items.map(([id, name, desc]) => (
          <button
            key={id}
            type="button"
            onClick={() => onPick(id)}
            aria-pressed={value === id}
            className={`text-left rounded-lg border p-2.5 transition-colors ${value === id ? "border-neon-blue bg-neon-blue/10" : "border-white/10 hover:border-white/25"}`}
          >
            <p className="font-semibold text-sm">
              {name} {value === id && <span className="text-neon-blue">✓</span>}
            </p>
            <p className={hint}>{desc}</p>
          </button>
        ))}
      </div>
    </>
  );
}

// "#abc", "abc", "#AABBCC" or "aabbcc" → "#aabbcc"; anything else → null.
export function parseHex(raw: string): string | null {
  const t = raw.trim().replace(/^#/, "").toLowerCase();
  if (/^[0-9a-f]{6}$/.test(t)) return `#${t}`;
  if (/^[0-9a-f]{3}$/.test(t)) return `#${t.replace(/./g, (c) => c + c)}`;
  return null;
}

// A color picker with a box to type or paste a hex code (like #FFC641).
export function HexColor({ value, onChange, label, small }: { value: string; onChange: (c: string) => void; label: string; small?: boolean }) {
  const [text, setText] = useState(value);
  const [focused, setFocused] = useState(false);
  useEffect(() => {
    if (!focused) setText(value);
  }, [value, focused]);
  const bad = text.trim() !== "" && !parseHex(text);
  return (
    <span className="inline-flex items-center gap-1.5">
      <input type="color" aria-label={label} value={parseHex(value) ?? "#ffffff"} onChange={(e) => onChange(e.target.value)} className={`${small ? "h-8 w-9" : "h-8 w-11"} rounded border border-white/10 bg-base-950 p-0.5 cursor-pointer shrink-0`} />
      <input
        aria-label={`${label} hex code`}
        value={text}
        maxLength={7}
        spellCheck={false}
        autoCapitalize="off"
        placeholder="#ffffff"
        onFocus={() => setFocused(true)}
        onBlur={() => {
          setFocused(false);
          setText(value);
        }}
        onChange={(e) => {
          setText(e.target.value);
          const c = parseHex(e.target.value);
          if (c && c !== value) onChange(c);
        }}
        className={`${small ? "w-[4.6rem]" : "w-[5.2rem]"} bg-base-950 border rounded-lg px-1.5 py-1.5 text-xs font-mono uppercase ${bad ? "border-rose-400/70" : "border-white/10"}`}
      />
    </span>
  );
}

// Color swatches plus your own hex code.
export function ColorChoices({ title, value, onPick }: { title: ReactNode; value: string; onPick: (c: string) => void }) {
  const custom = !COUNTER_COLORS.some(([c]) => c === value);
  return (
    <>
      <Choices
        title={title}
        cols={4}
        items={COUNTER_COLORS}
        value={value}
        onPick={onPick}
        render={([c, name]) => (
          <>
            <Swatch c={c} />
            {name}
          </>
        )}
      />
      <div className={`mt-2 flex items-center gap-2 rounded-lg border px-2.5 py-1.5 ${custom ? "border-neon-blue bg-neon-blue/10" : "border-white/10"}`}>
        <span className="text-sm text-slate-300 flex-1">Your own color {custom && <span className="text-neon-blue">✓</span>}</span>
        <HexColor label="Your own color" value={value} onChange={onPick} />
      </div>
    </>
  );
}

export const Swatch = ({ c }: { c: string }) => <span className="inline-block w-3 h-3 rounded-full border border-black mr-1 align-[-1px]" style={{ background: c }} />;
const pm = (
  <>
    <span className="text-emerald-300">+</span>/<span className="text-rose-300">−</span>
  </>
);

// The look options both counters have. `pick` saves and plays the animation once.
export function CommonLook<L extends CounterLook>({ look, pick, sounds, colorTitle = "Number color" }: { look: L; pick: (p: Partial<CounterLook>) => void; sounds: ReadonlyArray<readonly [string, string]>; colorTitle?: string }) {
  return (
    <>
      <Choices title={<>Where the {pm} shows</>} items={COUNTER_SPOTS} value={look.spot} onPick={(spot) => pick({ spot })} />
      <Choices title="Box look" cols={4} items={COUNTER_LOOKS} value={look.look} onPick={(v) => pick({ look: v })} />
      <Choices
        title="Font"
        items={COUNTER_FONTS}
        value={look.font}
        onPick={(font) => pick({ font })}
        render={([, name, family]) => <span style={{ fontFamily: `"${family}", sans-serif`, fontSize: 16 }}>{name}</span>}
      />
      <Choices title="Corners" items={COUNTER_CORNERS} value={look.corners} onPick={(corners) => pick({ corners })} />
      <Choices title="Outline" items={COUNTER_OUTLINES} value={look.outline} onPick={(outline) => pick({ outline })} />
      <Choices title="While nothing's happening" cols={4} items={COUNTER_IDLES} value={look.idle} onPick={(idle) => pick({ idle })} />
      <ColorChoices title={colorTitle} value={look.color} onPick={(color) => pick({ color })} />
      <Choices title={<>{pm} style</>} cols={2} items={COUNTER_DSTYLES} value={look.dstyle} onPick={(dstyle) => pick({ dstyle })} />
      <Choices title={<>{pm} size</>} items={COUNTER_DSIZES} value={look.dsize} onPick={(dsize) => pick({ dsize })} />
      <Choices title="Speed" items={COUNTER_SPEEDS} value={look.speed} onPick={(speed) => pick({ speed })} />
      <Choices title="Sound" cols={4} items={sounds} value={look.sound} onPick={(sound) => pick({ sound })} />
      {look.sound !== "off" && <Choices title="Volume" items={COUNTER_VOLUMES} value={look.volume} onPick={(volume) => pick({ volume })} />}
    </>
  );
}

// An on/off row.
export function Toggle({ on, onChange, name, desc }: { on: boolean; onChange: (v: boolean) => void; name: string; desc: string }) {
  return (
    <label className="flex items-start gap-3 rounded-lg border border-white/10 p-2.5 cursor-pointer">
      <ToggleSwitch size="sm" enabled={on} onChange={(v) => onChange(v)} />
      <span>
        <span className="text-sm font-medium block">{name}</span>
        <span className={hint}>{desc}</span>
      </span>
    </label>
  );
}

// Every overlay page: the options scroll on the left, the preview stays put
// on the right (on a phone it stays at the top while the options scroll under it).
export function EditorSplit({ preview, children }: { preview: ReactNode; children: ReactNode }) {
  return (
    <div className="grid gap-4 lg:grid-cols-[minmax(0,5fr)_minmax(0,6fr)] items-start">
      <div className="lg:order-2 sticky top-14 sm:top-[68px] lg:top-20 z-[5] min-w-0 -mx-1 px-1 pt-1 bg-base-950/95 backdrop-blur lg:bg-transparent lg:backdrop-blur-none">{preview}</div>
      <div className="lg:order-1 space-y-4 min-w-0">{children}</div>
    </div>
  );
}

// ---- Moving an overlay by dragging it on the preview ----
// x, y: how far it's moved from its own spot, in % of the canvas width and
// height. The overlay page moves its whole body by that much (translate in
// vw / vh), so it works the same for every overlay and any canvas size.

// x, y: how far it was dragged (% of the canvas). z: its size on this screen
// (%, 100 = normal), grown around its own middle in the overlay page itself.
// size: the Size control under the preview (some pages keep the size their
// own way, so it can differ from z).
export type SizeControl = { value: number; min: number; max: number; onSize: (v: number) => void };
export type Move = { x: number; y: number; z?: number; onMove: (x: number, y: number) => void; size?: SizeControl };
type Box = { l: number; t: number; r: number; b: number };

const clampMove = (v: number) => Math.round(Math.max(-100, Math.min(100, v)) * 10) / 10;

// Move the overlay inside the preview frame (same site, so it can be reached).
// The overlay pages place themselves the same way they do in OBS.
function shiftFrame(frame: HTMLIFrameElement | null, x: number, y: number, z = 100) {
  const win = frame?.contentWindow as (Window & { SpartacusPlace?: (x: number, y: number, z: number, force: boolean) => void }) | null | undefined;
  try {
    if (win?.SpartacusPlace) return win.SpartacusPlace(x, y, z, true);
  } catch {
    // not reachable yet
  }
  const body = frame?.contentDocument?.body;
  if (body) body.style.transform = x || y ? `translate(${x}vw, ${y}vh)` : "";
}

// Where the overlay's visible parts are, in canvas pixels (as it sits now).
// Full-screen wrappers are skipped so only the real thing counts.
function measure(frame: HTMLIFrameElement | null): Box | null {
  const doc = frame?.contentDocument, win = frame?.contentWindow;
  if (!doc?.body || !win) return null;
  const W = win.innerWidth, H = win.innerHeight;
  let l = Infinity, t = Infinity, r = -Infinity, b = -Infinity;
  for (const el of Array.from(doc.body.querySelectorAll("*"))) {
    if (/^(SCRIPT|STYLE|LINK)$/.test(el.tagName)) continue;
    const rc = el.getBoundingClientRect();
    if (rc.width < 2 || rc.height < 2) continue;
    if (rc.width >= W * 0.95 && rc.height >= H * 0.95) continue;
    const cs = win.getComputedStyle(el);
    if (cs.display === "none" || cs.visibility === "hidden" || Number(cs.opacity) === 0) continue;
    l = Math.min(l, rc.left);
    t = Math.min(t, rc.top);
    r = Math.max(r, rc.right);
    b = Math.max(b, rc.bottom);
  }
  return Number.isFinite(l) ? { l, t, r, b } : null;
}

// The see-through layer over the preview: drag to move, click to put it there.
// It snaps to the middle (a line shows) when you get close.
export function MoveLayer({ frameRef, w, h, move }: { frameRef: React.MutableRefObject<HTMLIFrameElement | null>; w: number; h: number; move: Move }) {
  const layer = useRef<HTMLDivElement>(null);
  const [live, setLive] = useState<{ x: number; y: number } | null>(null); // while dragging
  const [box, setBox] = useState<Box | null>(null); // outline, at x, y below
  const [at, setAt] = useState<{ x: number; y: number }>({ x: move.x, y: move.y }); // where box was measured
  const [snap, setSnap] = useState({ v: false, h: false });
  const start = useRef<{ px: number; py: number; x: number; y: number; box: Box | null; moved: boolean } | null>(null);
  const cur = live ?? { x: move.x, y: move.y };
  const pos = useRef(cur);
  pos.current = cur;
  const z = move.z ?? 100;
  const zoom = useRef(z);
  zoom.current = z;

  // Keep the frame where it should be: now, after it reloads, and every so often.
  useEffect(() => shiftFrame(frameRef.current, cur.x, cur.y, z), [frameRef, cur.x, cur.y, z]);
  useEffect(() => {
    const parent = layer.current?.parentElement;
    const again = () => shiftFrame(frameRef.current, pos.current.x, pos.current.y, zoom.current);
    parent?.addEventListener("load", again, true);
    const t = setInterval(again, 1000);
    return () => {
      parent?.removeEventListener("load", again, true);
      clearInterval(t);
    };
  }, [frameRef]);

  const scale = () => (layer.current?.clientWidth || w) / w;
  const look = () => {
    const b = measure(frameRef.current);
    setBox(b);
    setAt({ ...pos.current });
    return b;
  };

  function down(e: React.PointerEvent) {
    if (e.button !== 0) return;
    e.preventDefault();
    layer.current?.setPointerCapture(e.pointerId);
    layer.current?.focus();
    start.current = { px: e.clientX, py: e.clientY, x: cur.x, y: cur.y, box: look(), moved: false };
  }
  function drag(e: React.PointerEvent) {
    const s = start.current;
    if (!s) return;
    const k = scale();
    const dx = (e.clientX - s.px) / k, dy = (e.clientY - s.py) / k; // canvas pixels
    if (!s.moved && Math.hypot(e.clientX - s.px, e.clientY - s.py) < 4) return;
    s.moved = true;
    let x = s.x + (dx / w) * 100, y = s.y + (dy / h) * 100;
    // Snap to the middle when it's within about 10 screen pixels.
    const near = 10 / k;
    let v = false, hz = false;
    if (s.box) {
      const cx = (s.box.l + s.box.r) / 2 + dx, cy = (s.box.t + s.box.b) / 2 + dy;
      if (Math.abs(cx - w / 2) < near) {
        x += ((w / 2 - cx) / w) * 100;
        v = true;
      }
      if (Math.abs(cy - h / 2) < near) {
        y += ((h / 2 - cy) / h) * 100;
        hz = true;
      }
    }
    setSnap({ v, h: hz });
    setLive({ x: clampMove(x), y: clampMove(y) });
  }
  function up(e: React.PointerEvent) {
    const s = start.current;
    start.current = null;
    setSnap({ v: false, h: false });
    if (!s) return;
    if (s.moved && live) {
      move.onMove(live.x, live.y);
    } else if (s.box) {
      // A click: put the middle of it where you clicked.
      const rc = layer.current!.getBoundingClientRect(), k = scale();
      const px = (e.clientX - rc.left) / k, py = (e.clientY - rc.top) / k;
      move.onMove(clampMove(s.x + ((px - (s.box.l + s.box.r) / 2) / w) * 100), clampMove(s.y + ((py - (s.box.t + s.box.b) / 2) / h) * 100));
    }
    setLive(null);
    setTimeout(look, 60);
  }
  function key(e: React.KeyboardEvent) {
    const step = e.shiftKey ? 2 : 0.5;
    const d = ({ ArrowLeft: [-step, 0], ArrowRight: [step, 0], ArrowUp: [0, -step], ArrowDown: [0, step] } as Record<string, [number, number]>)[e.key];
    if (!d) return;
    e.preventDefault();
    move.onMove(clampMove(move.x + d[0]), clampMove(move.y + d[1]));
    setTimeout(look, 60);
  }

  // The outline follows the drag without measuring again.
  const k = layer.current ? scale() : 0;
  const ox = ((cur.x - at.x) / 100) * w, oy = ((cur.y - at.y) / 100) * h;
  return (
    <div
      ref={layer}
      tabIndex={0}
      role="application"
      aria-label="Overlay position. Drag it, click where you want it, or use the arrow keys."
      className="group absolute inset-0 z-[2] cursor-move touch-none outline-none focus-visible:ring-2 focus-visible:ring-neon-blue/70 rounded-lg"
      onPointerDown={down}
      onPointerMove={drag}
      onPointerUp={up}
      onPointerCancel={up}
      onPointerEnter={() => look()}
      onKeyDown={key}
    >
      {box && k > 0 && (
        <div
          className={`absolute pointer-events-none rounded border-2 border-dashed border-neon-blue/80 transition-opacity ${live ? "opacity-100" : "opacity-0 group-hover:opacity-100 group-focus-visible:opacity-100"}`}
          style={{ left: (box.l + ox) * k - 3, top: (box.t + oy) * k - 3, width: (box.r - box.l) * k + 6, height: (box.b - box.t) * k + 6 }}
        />
      )}
      {snap.v && <div className="absolute pointer-events-none top-0 bottom-0 left-1/2 w-px bg-fuchsia-400" />}
      {snap.h && <div className="absolute pointer-events-none left-0 right-0 top-1/2 h-px bg-fuchsia-400" />}
    </div>
  );
}

// Under the preview: center it either way, or put it back.
export function MoveBar({ frameRef, w, h, move }: { frameRef: React.MutableRefObject<HTMLIFrameElement | null>; w: number; h: number; move: Move }) {
  const [msg, setMsg] = useState("");
  const center = (sideways: boolean, upDown: boolean) => {
    const b = measure(frameRef.current);
    if (!b) {
      setMsg("Nothing showing yet to center. Press Try it or Play again first.");
      return;
    }
    setMsg("");
    const x = sideways ? clampMove(move.x + ((w / 2 - (b.l + b.r) / 2) / w) * 100) : move.x;
    const y = upDown ? clampMove(move.y + ((h / 2 - (b.t + b.b) / 2) / h) * 100) : move.y;
    move.onMove(x, y);
  };
  const small = "text-xs px-2.5 py-1.5 rounded-lg border border-white/10 text-slate-300 hover:text-white hover:border-white/30 transition-colors disabled:opacity-40";
  return (
    <div className="mt-2">
      <div className="flex flex-wrap items-center gap-1.5">
        <span className="text-xs text-slate-400 mr-1">✋ Drag it, or click where you want it.</span>
        <button type="button" className={small} onClick={() => center(true, false)}>
          ↔ Center
        </button>
        <button type="button" className={small} onClick={() => center(false, true)}>
          ↕ Center
        </button>
        <button type="button" className={small} onClick={() => center(true, true)}>
          ✛ Dead center
        </button>
        <button type="button" className={small} disabled={!move.x && !move.y} onClick={() => move.onMove(0, 0)}>
          ⟲ Back to its spot
        </button>
      </div>
      {msg && <p className="text-xs text-amber-200 mt-1">{msg}</p>}
      {move.size && <SizeBar size={move.size} />}
    </div>
  );
}

// Previews you drag inside of (no move layer): still sized like on stream.
function SizeOnly({ frameRef, move }: { frameRef: React.MutableRefObject<HTMLIFrameElement | null>; move: Move }) {
  const now = useRef(move);
  now.current = move;
  useEffect(() => {
    const again = () => shiftFrame(frameRef.current, now.current.x, now.current.y, now.current.z);
    again();
    const t = setInterval(again, 1000);
    return () => clearInterval(t);
  }, [frameRef, move.x, move.y, move.z]);
  return move.size ? <SizeBar size={move.size} /> : null;
}

// 📏 Size: ready sizes, a slider, or type your own %.
const SIZE_PRESETS = [
  [60, "Small"],
  [80, "A bit smaller"],
  [100, "Normal"],
  [130, "Big"],
  [170, "Huge"],
] as const;
export function SizeBar({ size, label = "📏 Size" }: { size: SizeControl; label?: string }) {
  const { value, min, max, onSize } = size;
  const [typed, setTyped] = useState(String(value));
  useEffect(() => setTyped(String(value)), [value]);
  const set = (v: number) => {
    if (!Number.isFinite(v)) return setTyped(String(value));
    const n = Math.round(Math.max(min, Math.min(max, v)));
    setTyped(String(n));
    if (n !== value) onSize(n);
  };
  const small = "text-xs px-2.5 py-1.5 rounded-lg border transition-colors";
  return (
    <div className="mt-3 rounded-lg border border-white/10 px-2.5 py-2">
      <div className="flex flex-wrap items-center gap-1.5">
        <span className="text-sm mr-1">{label}</span>
        {SIZE_PRESETS.filter(([v]) => v >= min && v <= max).map(([v, name]) => (
          <button
            key={v}
            type="button"
            onClick={() => set(v)}
            aria-pressed={value === v}
            className={`${small} ${value === v ? "border-neon-blue bg-neon-blue/15 text-white" : "border-white/10 text-slate-300 hover:text-white hover:border-white/30"}`}
          >
            {name}
          </button>
        ))}
      </div>
      <div className="flex items-center gap-2 mt-2">
        <input type="range" className="flex-1" min={min} max={max} step={1} value={value} aria-label="Size" onChange={(e) => set(Number(e.target.value))} />
        <input
          className={`${field} !p-1.5 !w-20 tabular-nums text-right`}
          value={typed}
          inputMode="numeric"
          aria-label="Size in percent"
          onChange={(e) => setTyped(e.target.value.replace(/[^\d]/g, "").slice(0, 3))}
          onBlur={() => set(Number(typed))}
          onKeyDown={(e) => e.key === "Enter" && (e.target as HTMLInputElement).blur()}
        />
        <span className="text-slate-400 text-sm">%</span>
      </div>
      <p className={`${hint} mt-1`}>
        Type any size from {min}% to {max}%. It grows and shrinks around its middle, so it stays where you put it.
      </p>
    </div>
  );
}

// Every overlay has a Wide link (your normal stream) and a Tall link (?vert=1,
// a 1080x1920 vertical / TikTok canvas). Each keeps its own spot: ox, oy on
// Wide and tx, ty on Tall, in % of the canvas.
// zw and zt are its size on each, in % (100 = normal).
// tallW x tallH is the Tall link's canvas.
export type Spot = { ox?: number; oy?: number; tx?: number; ty?: number; zw?: number; zt?: number; tallW?: number; tallH?: number };
export function spotFor(s: Spot, tall: boolean, onMove: (patch: Spot) => void): Move {
  const z = Number(tall ? s.zt : s.zw) || 100;
  const size: SizeControl = { value: z, min: ZOOM_MIN, max: ZOOM_MAX, onSize: (v) => onMove(tall ? { zt: v } : { zw: v }) };
  return tall
    ? { x: Number(s.tx) || 0, y: Number(s.ty) || 0, z, size, onMove: (tx, ty) => onMove({ tx, ty }) }
    : { x: Number(s.ox) || 0, y: Number(s.oy) || 0, z, size, onMove: (ox, oy) => onMove({ ox, oy }) };
}

// 📺 Wide / 📱 Tall above a preview.
export function ScreenSwitch({ tall, onTall }: { tall: boolean; onTall: (tall: boolean) => void }) {
  const opt = (v: boolean, label: string) => (
    <button
      type="button"
      onClick={() => onTall(v)}
      aria-pressed={tall === v}
      className={`text-xs px-2.5 py-1.5 rounded-lg border transition-colors ${tall === v ? "border-neon-blue bg-neon-blue/15 text-white" : "border-white/10 text-slate-300 hover:border-white/30"}`}
    >
      {label}
    </button>
  );
  return (
    <div className="flex gap-1.5" role="group" aria-label="Which stream">
      {opt(false, "📺 Wide")}
      {opt(true, "📱 Tall")}
    </div>
  );
}

// Which screen a page is set up for, and its settings as they show there.
// `edit` makes a change on that screen only (shared keys still change both).
export function useScreen<T extends object>(look: T | null, setLook: (l: T) => void, shared: (key: string) => boolean) {
  const [tall, setTall] = useState(false);
  const shown = look ? onScreen(look, tall) : null;
  const edit = (patch: Partial<T>) => look && setLook(patchOnScreen(look, patch, tall, shared));
  const changes = look ? tallChanges(look).length : 0;
  // Make Tall match Wide: drop Tall's own settings (vt was text for tools).
  const same = () => look && setLook({ ...look, vt: typeof (look as { vt?: unknown }).vt === "string" ? "{}" : {} });
  return { tall, setTall, shown, edit, changes, same, top: { tall, onTall: setTall, changes, onSame: same } };
}

// The big Wide / Tall switch at the top of every overlay page. Everything
// below it (look, layout, size, spot, canvas) is for that screen only; words,
// messages and sounds are the same on both. `changes` is how many settings
// Tall has of its own; `onSame` makes Tall match Wide again.
export function ScreenTop({ tall, onTall, changes = 0, onSame }: { tall: boolean; onTall: (tall: boolean) => void; changes?: number; onSame?: () => void }) {
  const opt = (v: boolean, label: string, sub: string) => (
    <button
      type="button"
      onClick={() => onTall(v)}
      aria-pressed={tall === v}
      className={`flex-1 sm:flex-none text-left rounded-lg border px-3 py-2 transition-colors ${tall === v ? "border-neon-blue bg-neon-blue/15 text-white" : "border-white/10 text-slate-300 hover:border-white/30"}`}
    >
      <span className="block text-sm font-semibold">{label}</span>
      <span className="block text-[11px] text-slate-400">{sub}</span>
    </button>
  );
  return (
    <div className="rounded-xl border border-white/10 bg-white/[0.02] p-2.5 mb-4">
      <div className="flex flex-wrap items-center gap-2">
        <div className="flex gap-2 w-full sm:w-auto" role="group" aria-label="Which screen you're setting up">
          {opt(false, "📺 Wide", "Your normal stream")}
          {opt(true, "📱 Tall", "Vertical / TikTok")}
        </div>
        <p className={`${hint} flex-1 min-w-[200px]`}>
          You&apos;re setting up the <strong className="text-slate-300">{tall ? "Tall" : "Wide"}</strong> screen. Everything below is separate for each screen: look, words, messages, sounds, size, spot and canvas. Only the live numbers (and what runs a tool, like the wheel&apos;s slices and chat commands) are the same on both.
        </p>
        {tall && onSame && changes > 0 && (
          <button type="button" className={button} onClick={onSame}>
            Make Tall match Wide
          </button>
        )}
      </div>
    </div>
  );
}

// The preview card: the real overlay page in a frame, scaled to fit.
export function PreviewPane({
  src,
  w,
  h,
  frameRef,
  onLoad,
  status,
  note = "The checkered part is see-through on stream.",
  children,
  canvas,
  interactive = false,
  move,
  tall,
  onTall,
}: {
  tall?: boolean;
  onTall?: (tall: boolean) => void;
  interactive?: boolean;
  move?: Move;
  src: string;
  w: number;
  h: number;
  frameRef: React.MutableRefObject<HTMLIFrameElement | null>;
  onLoad?: () => void;
  status: AutoSaveStatus;
  note?: string;
  children?: ReactNode;
  canvas?: ReactNode;
}) {
  const box = useRef<HTMLDivElement>(null);
  const [scale, setScale] = useState(0.3);
  useEffect(() => {
    const el = box.current;
    if (!el) return;
    const fit = () => setScale(el.clientWidth / w);
    fit();
    const ro = new ResizeObserver(fit);
    ro.observe(el);
    return () => ro.disconnect();
  }, [w]);
  return (
    <NeonCard className="!p-3 sm:!p-4">
      <link rel="stylesheet" href={FONT_LINK} />
      <div className="flex items-center justify-between gap-2 mb-2">
        <div className="min-w-0">
          <p className="font-medium">👀 Preview</p>
          <p className={`${hint} hidden sm:block`}>{note}</p>
        </div>
        <SaveStatus status={status} />
      </div>
      {onTall && (
        <div className="flex flex-wrap items-center gap-2 mb-2">
          <ScreenSwitch tall={!!tall} onTall={onTall} />
          <span className={hint}>
            {tall ? "Tall" : "Wide"} link · {w} × {h}. Each keeps its own spot, size and canvas.
          </span>
        </div>
      )}
      <div ref={box} className="relative overflow-hidden rounded-lg border border-white/10 bg-black w-full mx-auto" style={{ aspectRatio: `${w} / ${h}`, maxHeight: "55vh", maxWidth: `calc(55vh * ${w / h})` }}>
        <iframe
          ref={frameRef}
          src={src}
          onLoad={onLoad}
          title="Overlay preview"
          className={`absolute left-0 top-0 border-0 ${interactive ? "" : "pointer-events-none"}`}
          style={{ width: w, height: h, transform: `scale(${scale})`, transformOrigin: "0 0" }}
        />
        {move && !interactive && <MoveLayer key={tall ? "tall" : "wide"} frameRef={frameRef} w={w} h={h} move={move} />}
      </div>
      {move && !interactive && <MoveBar frameRef={frameRef} w={w} h={h} move={move} />}
      {move && interactive && <SizeOnly frameRef={frameRef} move={move} />}
      {children}
      {canvas}
    </NeonCard>
  );
}

// What to say under the Tall canvas picker.
export const TALL_NOTE = "Pick the size of your vertical screen in your streaming app (Meld: the vertical layout; OBS: the vertical canvas), and use the same Width and Height on the browser source.";
// ...and under the Wide one.
export const WIDE_NOTE = "Pick the size of your stream screen in your streaming app (Meld or OBS: the video / canvas resolution), and use the same Width and Height on the browser source.";

// The OBS browser source size: a few ready sizes, or type your own.
export function CanvasPicker({
  w,
  h,
  sizes,
  onPick,
  note,
  tall = false,
}: {
  w: number;
  h: number;
  sizes: ReadonlyArray<readonly [number, number, string]>;
  onPick: (w: number, h: number) => void;
  note: string;
  tall?: boolean;
}) {
  const commit = (nw: number, nh: number) => {
    if (Number.isFinite(nw) && Number.isFinite(nh) && nw >= 200 && nh >= 100 && nw <= 3840 && nh <= 3840 && (nw !== w || nh !== h)) onPick(Math.round(nw), Math.round(nh));
  };
  return (
    <details className="mt-3 rounded-lg border border-white/10 px-2.5 py-2">
      <summary className="text-sm cursor-pointer select-none">
        🖼️ {tall ? "Tall" : "Wide"} canvas size <span className="text-slate-400 tabular-nums">{w} × {h}</span>
      </summary>
      <div className="grid grid-cols-2 sm:grid-cols-3 gap-2 mt-2">
        {sizes.map(([sw, sh, name]) => (
          <button
            key={`${sw}x${sh}`}
            type="button"
            onClick={() => onPick(sw, sh)}
            aria-pressed={sw === w && sh === h}
            className={`text-sm rounded-lg border px-1.5 py-1.5 transition-colors min-w-0 ${sw === w && sh === h ? "border-neon-blue bg-neon-blue/10 text-white font-semibold" : "border-white/10 text-slate-300 hover:border-white/25"}`}
          >
            {name}
            <span className="block text-[11px] text-slate-400 tabular-nums">
              {sw} × {sh}
            </span>
          </button>
        ))}
      </div>
      <div className="flex items-center gap-2 mt-2">
        <input key={`w${w}`} className={`${field} !p-1.5 tabular-nums`} defaultValue={w} inputMode="numeric" aria-label="Canvas width" onBlur={(e) => commit(Number(e.target.value), h)} onKeyDown={(e) => e.key === "Enter" && (e.target as HTMLInputElement).blur()} />
        <span className="text-slate-400">×</span>
        <input key={`h${h}`} className={`${field} !p-1.5 tabular-nums`} defaultValue={h} inputMode="numeric" aria-label="Canvas height" onBlur={(e) => commit(w, Number(e.target.value))} onKeyDown={(e) => e.key === "Enter" && (e.target as HTMLInputElement).blur()} />
      </div>
      <p className={`${hint} mt-1.5`}>{note}</p>
    </details>
  );
}

// The live preview of a counter or box: the real overlay in a frame, sent every
// change so it animates. `before` and `after` go in the options column.
export function CounterPreview({
  kind,
  start,
  settings,
  values,
  status,
  frameRef,
  tryBar,
  before,
  after,
  onCanvas,
  onMove,
  tall,
  onTall,
  children,
}: {
  tall: boolean;
  onTall: (tall: boolean) => void;
  kind: string;
  start: Record<string, string>;
  settings: object & { canvasW?: number; canvasH?: number } & Spot;
  values: object;
  status: AutoSaveStatus;
  frameRef: React.MutableRefObject<HTMLIFrameElement | null>;
  tryBar?: ReactNode;
  before?: ReactNode;
  after?: ReactNode;
  onCanvas?: (w: number, h: number) => void;
  onMove?: (patch: Spot) => void;
  children?: ReactNode;
}) {
  const [src] = useState(() => `/overlays/counter.html?${new URLSearchParams({ kind, preview: "1", ...start })}`);
  // The preview shows the settings of the screen picked at the top.
  const send = () => frameRef.current?.contentWindow?.postMessage({ type: "counter", settings: onScreen(settings, tall), values }, window.location.origin);
  // eslint-disable-next-line react-hooks/exhaustive-deps
  useEffect(send, [settings, values, tall]);
  const w = tall ? settings.tallW ?? TALL_W : settings.canvasW ?? OBS_W, h = tall ? settings.tallH ?? TALL_H : settings.canvasH ?? OBS_H;
  const pick = tall ? onMove && ((tallW: number, tallH: number) => onMove({ tallW, tallH })) : onCanvas;

  return (
    <EditorSplit
      preview={
        <PreviewPane
          src={src}
          w={w}
          h={h}
          frameRef={frameRef}
          onLoad={send}
          status={status}
          tall={tall}
          onTall={onTall}
          move={onMove && spotFor(settings, tall, onMove)}
          canvas={
            pick && (
              <CanvasPicker
                w={w}
                h={h}
                tall={tall}
                sizes={tall ? TALL_SIZES : CANVAS_SIZES}
                onPick={pick}
                note={tall ? TALL_NOTE : "Use the same Width and Height on the browser source in your streaming app. Full screen (your stream size) lines it up with the preview exactly. Smaller than 1400 × 500 shrinks it to fit."}
              />
            )
          }
        >
          {tryBar}
        </PreviewPane>
      }
    >
      {before}
      <NeonCard>
        <p className="font-medium">🎨 Look and animation</p>
        <p className={hint}>Each pick plays in the preview.</p>
        {children}
      </NeonCard>
      {after}
    </EditorSplit>
  );
}

export const demoIn = (frame: HTMLIFrameElement | null, key: string, diff: number) => frame?.contentWindow?.postMessage({ type: "counter-demo", key, diff }, window.location.origin);

// A screen-sized source (the Wide link at 16:9, or the Tall link) fills the
// OBS canvas, so where it sits in the preview is where it sits on stream.
const fillsScreen = (w: number, h: number) => Math.abs(w / h - 16 / 9) < 0.02 && w >= 1280;

function ObsLinkRow({ label, size, link }: { label: string; size: string; link: string }) {
  const [copied, setCopied] = useState(false);
  return (
    <div className="mb-3">
      <p className="text-sm">
        {label} <span className="text-slate-400 tabular-nums">· Width and Height {size}</span>
      </p>
      <div className="flex flex-col sm:flex-row gap-2 mt-1">
        <input className={`${field} font-mono text-xs`} value={link} readOnly onFocus={(e) => e.target.select()} aria-label={`${label} OBS link`} />
        <button
          className={`${button} shrink-0`}
          onClick={() =>
            navigator.clipboard
              .writeText(link)
              .then(() => {
                setCopied(true);
                setTimeout(() => setCopied(false), 1500);
              })
              .catch(() => null)
          }
        >
          {copied ? "Copied ✓" : "Copy link"}
        </button>
      </div>
    </div>
  );
}

// The OBS link card: a Wide link for your normal stream, a Tall link for your
// vertical (TikTok) canvas.
export function ObsCard({ path, note, w = OBS_W, h = OBS_H, tw = TALL_W, th = TALL_H }: { path: string; note?: ReactNode; w?: number; h?: number; tw?: number; th?: number }) {
  const origin = typeof window !== "undefined" ? window.location.origin : "";
  const full = fillsScreen(w, h);
  return (
    <NeonCard>
      <p className="font-medium">🎥 Add it to your streaming app</p>
      <p className={`${hint} mb-3`}>Works in Meld, OBS, Streamlabs or any app with a Browser source. Both links keep working when you change anything here.</p>
      <ObsLinkRow label="📺 Wide (normal stream)" size={`${w} × ${h}`} link={`${origin}${path}`} />
      <ObsLinkRow label="📱 Tall (vertical / TikTok canvas)" size={`${tw} × ${th}`} link={`${origin}${path}?vert=1`} />
      <SetupSteps full={full} />
      {note}
    </NeonCard>
  );
}

// How to add an overlay link, in any streaming app.
export function SetupSteps({ full = true, sound = true }: { full?: boolean; sound?: boolean }) {
  return (
    <ol className="list-decimal pl-5 space-y-1 text-sm text-slate-300">
      <li>Add a <strong>Browser</strong> source (Meld: + → Browser; OBS / Streamlabs: Sources → + → Browser). Use the Wide link on your normal screen and the Tall link on your vertical one.</li>
      <li>Paste the link as its URL and set its Width and Height to the size shown above the link.</li>
      <li>
        Make it fill the whole screen{full ? "" : " (Tall link)"}: Meld: X 0, Y 0 and the same Width and Height; OBS: right-click → Transform → Fit to screen. Don&apos;t move or stretch it in the app.
      </li>
      <li>
        {full
          ? "Move and size it here: drag it on the preview and use the Size bar (switch the preview to Tall for the Tall link). Your app shows it the same way."
          : "Tall link: move and size it on the Tall preview here. Wide link: it's smaller than your stream, so put it where you want it in your app, or pick Full screen under Canvas size to place it from here too."}
      </li>
      <li>Different size in your app? Pick it under Canvas size on the preview. It grows or shrinks to match, as long as the shape is the same.</li>
      {sound && <li>Using a sound? Turn on the source&apos;s audio in your app (OBS: Control audio via OBS) so it plays on stream.</li>}
    </ol>
  );
}
