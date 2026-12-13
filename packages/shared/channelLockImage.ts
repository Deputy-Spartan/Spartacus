// Channel Locks › Image rules: only pictures that look like one of the
// allowed pictures stay. Each picture is boiled down to a "fingerprint":
// a 16x16 gray copy for its shape and a 4x4 grid of average colors.
// The dashboard (canvas) and the bot (sharp) both decode a picture to RGB
// pixels on black, at most 1024 on its longest side, and hand them to
// lockImageGrade, so the tester and the bot agree.

export type LockImageLevel = "exact" | "close" | "loose" | "custom";
export type LockImageType = "png" | "jpg" | "webp" | "gif";

/** A part of a picture, as fractions 0-1 of its width and height. */
export interface LockImageArea {
  x: number;
  y: number;
  w: number;
  h: number;
}

export interface LockImagePic {
  id: string;
  name: string;
  thumb: string; // small data: URL for the dashboard, "" if too big
  hash: string; // 16x16 gray copy of the focus area, 2 hex characters a pixel
  colors: number[]; // 48 numbers: 4x4 cells x RGB, 0-255
  area: LockImageArea | null; // focus area; null = the whole picture
  w: number; // original size, 0 if unknown (pictures saved before sizes were kept)
  h: number;
}

export interface LockImageRule {
  pics: LockImagePic[];
  level: LockImageLevel;
  shape: number; // shape match needed, 40-100 (set by the level unless custom)
  color: number; // color match needed, 40-100
  colors: boolean; // colors must match too
  caption: boolean; // text allowed alongside the picture
  onePerMessage: boolean;
  lighting: boolean; // ignore lighting when comparing colors
  mirror: boolean; // a flipped copy counts
  zoom: boolean; // a slightly zoomed in or out copy counts
  minWidth: number; // 0 = no minimum
  minHeight: number;
  aspect: number; // how far off the allowed picture's shape may be, in %; 0 = not checked
  types: LockImageType[];
  maxMB: number; // 0 = no limit
}

export interface LockImageFingerprint {
  hash: string;
  colors: number[];
}

export const LOCK_IMAGE_MAX_PICS = 10;
export const LOCK_IMAGE_THUMB_MAX = 30000;
export const LOCK_IMAGE_SOURCE_MAX = 260000; // the stored copy used to redraw a focus area
export const LOCK_IMAGE_SOURCE_SIDE = 800;
export const LOCK_IMAGE_DECODE_SIDE = 1024; // both sides decode pictures to at most this
export const LOCK_IMAGE_SIZE = 64;
export const LOCK_IMAGE_HASH_LEN = 512;
export const LOCK_IMAGE_TYPES: LockImageType[] = ["png", "jpg", "webp", "gif"];
export const LOCK_IMAGE_MAX_MB_CHOICES = [0, 1, 5, 10] as const;
export const LOCK_IMAGE_ZOOMS = [1, 0.9, 0.8, 1.12];

/** Preset levels: shape and color match needed, in %. */
export const LOCK_IMAGE_LEVELS: Record<Exclude<LockImageLevel, "custom">, { name: string; about: string; shape: number; color: number }> = {
  // Tuned with sharp: resized / JPG / WebP copies score 96-100 shape, a
  // padded screenshot 90, a 1.08 crop 84, a different logo on the same
  // background under 50; a recolor scores 85 color, a brighter copy 93.
  exact: { name: "Exact same picture", about: "Only tiny changes", shape: 95, color: 95 },
  close: { name: "Very close", about: "Resized or saved again", shape: 88, color: 90 },
  loose: { name: "Same look", about: "Small edits and crops", shape: 75, color: 87 },
};

export const LOCK_IMAGE_DEFAULTS: LockImageRule = {
  pics: [],
  level: "close",
  shape: 88,
  color: 90,
  colors: true,
  caption: true,
  onePerMessage: false,
  lighting: false,
  mirror: false,
  zoom: false,
  minWidth: 0,
  minHeight: 0,
  aspect: 0,
  types: [...LOCK_IMAGE_TYPES],
  maxMB: 0,
};

const FULL: LockImageArea = { x: 0, y: 0, w: 1, h: 1 };
const clamp = (v: unknown, lo: number, hi: number, d: number) => {
  const n = Math.round(Number(v));
  return Number.isFinite(n) ? Math.max(lo, Math.min(hi, n)) : d;
};

export function cleanLockImageArea(v: unknown): LockImageArea | null {
  if (!v || typeof v !== "object") return null;
  const b = v as Record<string, unknown>;
  const f = (k: string) => Math.max(0, Math.min(1, Number(b[k])));
  const a = { x: f("x"), y: f("y"), w: f("w"), h: f("h") };
  if (![a.x, a.y, a.w, a.h].every(Number.isFinite) || a.w < 0.02 || a.h < 0.02) return null;
  a.w = Math.min(a.w, 1 - a.x);
  a.h = Math.min(a.h, 1 - a.y);
  if (a.w < 0.02 || a.h < 0.02) return null;
  if (a.x === 0 && a.y === 0 && a.w === 1 && a.h === 1) return null;
  return a;
}

function cleanPic(v: unknown): LockImagePic | null {
  if (!v || typeof v !== "object") return null;
  const b = v as Record<string, unknown>;
  if (typeof b.hash !== "string" || !/^[0-9a-f]{512}$/.test(b.hash)) return null;
  if (!Array.isArray(b.colors) || b.colors.length !== 48) return null;
  const colors = b.colors.map((c) => clamp(c, 0, 255, 0));
  const thumb = typeof b.thumb === "string" && b.thumb.startsWith("data:image/") && b.thumb.length <= LOCK_IMAGE_THUMB_MAX ? b.thumb : "";
  const name = (typeof b.name === "string" ? b.name.trim() : "").slice(0, 60) || "Picture";
  const id = typeof b.id === "string" && /^[\w-]{1,40}$/.test(b.id) ? b.id : b.hash.slice(0, 12);
  return { id, name, thumb, hash: b.hash, colors, area: cleanLockImageArea(b.area), w: clamp(b.w, 0, 100000, 0), h: clamp(b.h, 0, 100000, 0) };
}

/** Cleans a saved or sent rule. null/undefined/false means no image rule. */
export function cleanLockImageRule(v: unknown): LockImageRule | null {
  if (!v || typeof v !== "object") return null;
  const b = v as Record<string, unknown>;
  const D = LOCK_IMAGE_DEFAULTS;
  const pics: LockImagePic[] = [];
  for (const p of Array.isArray(b.pics) ? b.pics : []) {
    const c = cleanPic(p);
    if (c && !pics.some((x) => x.id === c.id)) pics.push(c);
    if (pics.length >= LOCK_IMAGE_MAX_PICS) break;
  }
  const level: LockImageLevel = typeof b.level === "string" && (b.level === "custom" || Object.prototype.hasOwnProperty.call(LOCK_IMAGE_LEVELS, b.level)) ? (b.level as LockImageLevel) : D.level;
  const preset = level === "custom" ? null : LOCK_IMAGE_LEVELS[level];
  const types = Array.isArray(b.types) ? LOCK_IMAGE_TYPES.filter((t) => (b.types as unknown[]).includes(t)) : [...D.types];
  const maxMB = Number(b.maxMB);
  return {
    pics,
    level,
    shape: preset ? preset.shape : clamp(b.shape, 40, 100, D.shape),
    color: preset ? preset.color : clamp(b.color, 40, 100, D.color),
    colors: b.colors !== false,
    caption: b.caption !== false,
    onePerMessage: b.onePerMessage === true,
    lighting: b.lighting === true,
    mirror: b.mirror === true,
    zoom: b.zoom === true,
    minWidth: clamp(b.minWidth, 0, 8000, 0),
    minHeight: clamp(b.minHeight, 0, 8000, 0),
    aspect: clamp(b.aspect, 0, 100, 0),
    types: types.length ? types : [...D.types],
    maxMB: (LOCK_IMAGE_MAX_MB_CHOICES as readonly number[]).includes(maxMB) ? maxMB : 0,
  };
}

/** Which of the allowed file types a content type or file name is, or null. */
export function lockImageTypeOf(contentTypeOrName: string | null | undefined): LockImageType | null {
  const s = (contentTypeOrName ?? "").toLowerCase();
  if (/png/.test(s)) return "png";
  if (/jpe?g/.test(s)) return "jpg";
  if (/webp/.test(s)) return "webp";
  if (/gif/.test(s)) return "gif";
  return null;
}

// Area-average shrink of part of an RGB(A) picture (stride sw) to dw x dh.
function shrink(px: ArrayLike<number>, ch: number, sw: number, rx: number, ry: number, rw: number, rh: number, dw: number, dh: number): number[] {
  const out: number[] = [];
  for (let dy = 0; dy < dh; dy++) {
    const y0 = ry + (dy * rh) / dh, y1 = ry + ((dy + 1) * rh) / dh;
    for (let dx = 0; dx < dw; dx++) {
      const x0 = rx + (dx * rw) / dw, x1 = rx + ((dx + 1) * rw) / dw;
      let r = 0, g = 0, b = 0, w = 0;
      for (let y = Math.floor(y0); y < Math.ceil(y1); y++) {
        const wy = Math.min(y + 1, y1) - Math.max(y, y0);
        for (let x = Math.floor(x0); x < Math.ceil(x1); x++) {
          const ww = wy * (Math.min(x + 1, x1) - Math.max(x, x0));
          if (ww <= 0) continue;
          const i = (y * sw + x) * ch;
          r += px[i] * ww; g += px[i + 1] * ww; b += px[i + 2] * ww; w += ww;
        }
      }
      out.push(w ? r / w : 0, w ? g / w : 0, w ? b / w : 0);
    }
  }
  return out;
}

/** Fingerprint of a 64x64 picture (RGB or RGBA, alpha already flattened onto black). */
export function lockImageFingerprint(px: ArrayLike<number>, channels: 3 | 4 = 3): LockImageFingerprint {
  const S = LOCK_IMAGE_SIZE;
  const g = shrink(px, channels, S, 0, 0, S, S, 16, 16);
  let hash = "";
  for (let i = 0; i < g.length; i += 3) {
    const l = Math.max(0, Math.min(255, Math.round(0.299 * g[i] + 0.587 * g[i + 1] + 0.114 * g[i + 2])));
    hash += l.toString(16).padStart(2, "0");
  }
  const colors = shrink(px, channels, S, 0, 0, S, S, 4, 4).map((c) => Math.round(c));
  return { hash, colors };
}

/** Pixels of a decoded picture (RGB or RGBA on black). */
export interface LockImagePixels {
  px: ArrayLike<number>;
  channels: 3 | 4;
  width: number;
  height: number;
}

/** Fingerprint of one area of a decoded picture, optionally mirrored. */
export function lockImageFingerprintArea(img: LockImagePixels, area: LockImageArea | null, mirror = false): LockImageFingerprint {
  const a = area ?? FULL;
  const S = LOCK_IMAGE_SIZE;
  const small = shrink(img.px, img.channels, img.width, a.x * img.width, a.y * img.height, Math.max(1e-6, a.w * img.width), Math.max(1e-6, a.h * img.height), S, S);
  if (mirror) {
    for (let y = 0; y < S; y++) {
      for (let x = 0; x < S / 2; x++) {
        const i = (y * S + x) * 3, j = (y * S + S - 1 - x) * 3;
        for (let k = 0; k < 3; k++) [small[i + k], small[j + k]] = [small[j + k], small[i + k]];
      }
    }
  }
  return lockImageFingerprint(small, 3);
}

/** How alike two pictures are, 0-100 for shape and for color. */
export function lockImageCompare(a: LockImageFingerprint, b: LockImageFingerprint, ignoreLighting = false) {
  // Shape: how well the 16x16 gray pictures line up (correlation), so a
  // resized or re-saved copy still scores high while a different layout drops.
  return compareGray(grayOf(a.hash), a.colors, grayOf(b.hash), b.colors, ignoreLighting);
}

function grayOf(hash: string): number[] {
  const out: number[] = [];
  for (let i = 0; i < LOCK_IMAGE_HASH_LEN; i += 2) out.push(parseInt(hash.slice(i, i + 2), 16));
  return out;
}

function compareGray(A: number[], colorsA: number[], B: number[], colorsB: number[], ignoreLighting: boolean) {
  const a = { colors: colorsA }, b = { colors: colorsB };
  const mean = (v: number[]) => v.reduce((s, x) => s + x, 0) / v.length;
  const ma = mean(A), mb = mean(B);
  let sab = 0, saa = 0, sbb = 0;
  for (let i = 0; i < A.length; i++) {
    const x = A[i] - ma, y = B[i] - mb;
    sab += x * y; saa += x * x; sbb += y * y;
  }
  // Two plain one-color pictures have no shape: they match only each other.
  const corr = saa < 1 || sbb < 1 ? (saa < 1 && sbb < 1 ? 1 : 0) : sab / Math.sqrt(saa * sbb);
  const shape = Math.max(0, Math.round(100 * corr));
  let ca = a.colors, cb = b.colors;
  if (ignoreLighting) {
    // Take away each picture's overall brightness, keep the differences.
    const flat = (v: number[]) => { const m = mean(v); return v.map((x) => x - m); };
    ca = flat(ca); cb = flat(cb);
  }
  let cd = 0;
  for (let i = 0; i < 48; i++) cd += Math.abs(ca[i] - cb[i]);
  const color = Math.max(0, Math.min(100, Math.round(100 * (1 - cd / 48 / 128))));
  return { shape, color, parts: partsScore(A, B) };
}

// Every part has to match too, not only the whole: the shape score of each
// 8x8 quarter, averaged over the two weakest. A screenshot that is missing
// part of the allowed picture (cropped off, or a look-alike line elsewhere)
// can still score well overall, but one of its quarters falls apart.
// Tuned on real screenshots: true matches 70-100, misses 45 and under.
function partsScore(A: number[], B: number[]): number {
  const q: number[] = [];
  for (const [ox, oy] of [[0, 0], [8, 0], [0, 8], [8, 8]]) {
    let sa = 0, sb = 0;
    for (let y = 0; y < 8; y++) for (let x = 0; x < 8; x++) { sa += A[(oy + y) * 16 + ox + x]; sb += B[(oy + y) * 16 + ox + x]; }
    const ma = sa / 64, mb = sb / 64;
    let ab = 0, aa = 0, bb = 0;
    for (let y = 0; y < 8; y++) {
      for (let x = 0; x < 8; x++) {
        const i = (oy + y) * 16 + ox + x, u = A[i] - ma, v = B[i] - mb;
        ab += u * v; aa += u * u; bb += v * v;
      }
    }
    // A plain quarter (spread under 4 gray levels) has no shape to line up:
    // it matches another nearly plain one (under 10) and nothing else.
    if (aa < 64 * 16 || bb < 64 * 16) q.push(aa < 64 * 100 && bb < 64 * 100 ? 100 : 0);
    else q.push(Math.max(0, Math.round((100 * ab) / Math.sqrt(aa * bb))));
  }
  q.sort((x, y) => x - y);
  return Math.round((q[0] + q[1]) / 2);
}

/** How well every part must match for a shape level. */
export function lockImagePartsNeeded(shape: number): number {
  return Math.max(0, Math.min(60, shape - 15));
}

/** Facts about a posted file that need no download. Sizes of 0 mean unknown. */
export interface LockImageFile {
  type: LockImageType | null;
  bytes: number;
  width: number;
  height: number;
}

/** Why a file breaks the type / size rules, or null. */
export function lockImageFileProblem(rule: LockImageRule, f: LockImageFile): string | null {
  const allTypes = LOCK_IMAGE_TYPES.every((t) => rule.types.includes(t));
  if (!allTypes && (!f.type || !rule.types.includes(f.type))) return `${f.type ? f.type.toUpperCase() : "That kind of"} file isn't allowed here.`;
  if (rule.maxMB && f.bytes > rule.maxMB * 1024 * 1024) return `Bigger than ${rule.maxMB} MB.`;
  if (f.width && f.height && ((rule.minWidth && f.width < rule.minWidth) || (rule.minHeight && f.height < rule.minHeight))) return `Too small (${f.width}×${f.height}).`;
  return null;
}

/** Problems that need no download: too many pictures, or a caption when none is allowed. */
export function lockImageQuickProblem(rule: LockImageRule, imageCount: number, hasText: boolean): string | null {
  if (imageCount === 0) return null;
  if (rule.onePerMessage && imageCount > 1) return "Only one picture per message.";
  if (!rule.caption && hasText) return "Pictures here can't have a caption.";
  return null;
}

function scaled(a: LockImageArea, z: number): LockImageArea {
  const w = Math.min(1, a.w * z), h = Math.min(1, a.h * z);
  const x = Math.max(0, Math.min(1 - w, a.x + (a.w - w) / 2));
  const y = Math.max(0, Math.min(1 - h, a.y + (a.h - h) / 2));
  return { x, y, w, h };
}

// Picture search: the allowed picture (or its focus area) may sit anywhere
// in a posted screenshot, cropped tighter or looser. Search a small copy of
// the posted picture for the box that looks most like it: a coarse pass over
// sizes and places, then a fine pass around the best one.
const FIND_SIDE = 256;
const FIND_SCALES = [1, 0.93, 0.86, 0.79, 0.72, 0.65, 0.58, 0.5];
const FIND_STRETCH = [1, 0.94, 1.06];

// Running totals (summed-area tables) of a small copy of a picture, so the
// average of any box, even one with fractional edges, costs four lookups.
interface FindTables {
  W: number;
  H: number;
  t: Float64Array[]; // lightness, red, green, blue; (W+1) x (H+1) each
}
const findTables = new WeakMap<object, FindTables>();

function tablesOf(img: LockImagePixels): FindTables {
  const hit = findTables.get(img);
  if (hit) return hit;
  const k = Math.min(1, FIND_SIDE / Math.max(img.width, img.height));
  const W = Math.max(1, Math.round(img.width * k)), H = Math.max(1, Math.round(img.height * k));
  const px = k >= 1 && img.channels === 3 ? img.px : shrink(img.px, img.channels, img.width, 0, 0, img.width, img.height, W, H);
  const t = [0, 1, 2, 3].map(() => new Float64Array((W + 1) * (H + 1)));
  for (let y = 0; y < H; y++) {
    const rs = [0, 0, 0, 0];
    for (let x = 0; x < W; x++) {
      const i = (y * W + x) * 3;
      const r = px[i], g = px[i + 1], b = px[i + 2];
      rs[0] += 0.299 * r + 0.587 * g + 0.114 * b; rs[1] += r; rs[2] += g; rs[3] += b;
      const o = (y + 1) * (W + 1) + x + 1, up = y * (W + 1) + x + 1;
      for (let c = 0; c < 4; c++) t[c][o] = t[c][up] + rs[c];
    }
  }
  const out = { W, H, t };
  findTables.set(img, out);
  return out;
}

// Total of table c over [0,x] x [0,y], for fractional x, y.
function totalAt(T: FindTables, c: number, x: number, y: number): number {
  const s = T.t[c], R = T.W + 1;
  const i = Math.min(T.W - 1, Math.floor(x)), j = Math.min(T.H - 1, Math.floor(y));
  const fx = x - i, fy = y - j;
  const a = s[j * R + i], b = s[j * R + i + 1], d = s[(j + 1) * R + i], e = s[(j + 1) * R + i + 1];
  return a + fx * (b - a) + fy * (d - a) + fx * fy * (e - b - d + a);
}

// The same fingerprint lockImageFingerprintArea gives, read from the tables.
function boxFingerprint(T: FindTables, x: number, y: number, w: number, h: number, mirror: boolean): { gray: number[]; colors: number[] } {
  const avg = (c: number, x0: number, y0: number, x1: number, y1: number) =>
    (totalAt(T, c, x1, y1) - totalAt(T, c, x0, y1) - totalAt(T, c, x1, y0) + totalAt(T, c, x0, y0)) / Math.max(1e-9, (x1 - x0) * (y1 - y0));
  const gray: number[] = [];
  for (let gy = 0; gy < 16; gy++) {
    for (let gx = 0; gx < 16; gx++) {
      const cx = mirror ? 15 - gx : gx;
      gray.push(Math.max(0, Math.min(255, Math.round(avg(0, x + (cx * w) / 16, y + (gy * h) / 16, x + ((cx + 1) * w) / 16, y + ((gy + 1) * h) / 16)))));
    }
  }
  const colors: number[] = [];
  for (let gy = 0; gy < 4; gy++) {
    for (let gx = 0; gx < 4; gx++) {
      const cx = mirror ? 3 - gx : gx;
      for (let c = 1; c <= 3; c++) colors.push(Math.round(avg(c, x + (cx * w) / 4, y + (gy * h) / 4, x + ((cx + 1) * w) / 4, y + ((gy + 1) * h) / 4)));
    }
  }
  return { gray, colors };
}

/** The best box in img for pic, as an area of img, with its scores; null if pic's shape is unknown. */
export function lockImageFind(img: LockImagePixels, pic: LockImagePic, ignoreLighting = false, mirror = false): { area: LockImageArea; shape: number; color: number; parts: number } | null {
  if (!pic.w || !pic.h) return null;
  const a = pic.area ?? FULL;
  const ratio = (a.w * pic.w) / (a.h * pic.h);
  const T = tablesOf(img);
  const W = T.W, H = T.H;
  const picGray = grayOf(pic.hash);
  let best: { area: LockImageArea; shape: number; color: number; parts: number; score: number } | null = null;
  const tryBox = (x: number, y: number, w: number, h: number) => {
    if (w < 8 || h < 8) return;
    x = Math.max(0, Math.min(W - w, x));
    y = Math.max(0, Math.min(H - h, y));
    const area = { x: x / W, y: y / H, w: w / W, h: h / H };
    const f = boxFingerprint(T, x, y, w, h, mirror);
    const { shape, color, parts } = compareGray(f.gray, f.colors, picGray, pic.colors, ignoreLighting);
    const score = shape * 2 + color + parts;
    if (!best || score > best.score) best = { area, shape, color, parts, score };
  };
  for (const st of FIND_STRETCH) {
    const r = ratio * st;
    const fitW = W / H > r ? H * r : W, fitH = fitW / r;
    for (const s of FIND_SCALES) {
      const w = fitW * s, h = fitH * s;
      const step = Math.max(2, Math.min(w, h) * 0.08);
      for (let y = 0; y <= H - h + 0.5; y += step) {
        for (let x = 0; x <= W - w + 0.5; x += step) tryBox(x, y, w, h);
      }
    }
  }
  if (!best) return null;
  // Fine pass: nudge the best box's place and size.
  for (const f of [0.04, 0.02, 0.01]) {
    const b: { area: LockImageArea } = best;
    const bx = b.area.x * W, by = b.area.y * H, bw = b.area.w * W, bh = b.area.h * H;
    const d = Math.max(1, Math.min(bw, bh) * f);
    for (const sw of [1 - f, 1, 1 + f]) {
      for (const sh of [1 - f, 1, 1 + f]) {
        const w = Math.min(W, bw * sw), h = Math.min(H, bh * sh);
        for (const dy of [-d, 0, d]) for (const dx of [-d, 0, d]) tryBox(bx + (bw - w) / 2 + dx, by + (bh - h) / 2 + dy, w, h);
      }
    }
  }
  const r = best as { area: LockImageArea; shape: number; color: number; parts: number };
  return { area: r.area, shape: r.shape, color: r.color, parts: r.parts };
}

export interface LockImageVerdict {
  ok: boolean;
  shape: number;
  color: number;
  parts: number; // the two weakest quarters of the closest match, 0-100
  pic: LockImagePic | null; // the closest allowed picture
  mirrored: boolean;
  zoom: number;
  reasons: string[]; // empty when kept
}

/**
 * Grades one posted picture: file rules, then the closest allowed picture
 * (trying mirrored and zoomed copies when those are on), then its shape.
 * Pass a cache to reuse fingerprints between calls on the same picture.
 */
export function lockImageGrade(rule: LockImageRule, file: LockImageFile, img: LockImagePixels, cache?: Map<string, LockImageFingerprint>): LockImageVerdict {
  const reasons: string[] = [];
  const fileProblem = lockImageFileProblem(rule, file);
  if (fileProblem) reasons.push(fileProblem);
  if (!rule.pics.length) return { ok: false, shape: 0, color: 0, parts: 0, pic: null, mirrored: false, zoom: 1, reasons: [...reasons, "No allowed pictures are set, so every image is removed."] };

  const fp = (area: LockImageArea, mirror: boolean) => {
    const key = `${area.x.toFixed(4)},${area.y.toFixed(4)},${area.w.toFixed(4)},${area.h.toFixed(4)},${mirror ? 1 : 0}`;
    let f = cache?.get(key);
    if (!f) {
      f = lockImageFingerprintArea(img, area, mirror);
      cache?.set(key, f);
    }
    return f;
  };
  const zooms = rule.zoom ? LOCK_IMAGE_ZOOMS : [1];
  const mirrors = rule.mirror ? [false, true] : [false];
  const partsNeed = lockImagePartsNeeded(rule.shape);
  const judge = (shape: number, color: number, parts: number) => {
    const pass = shape >= rule.shape && parts >= partsNeed && (!rule.colors || color >= rule.color);
    const margin = Math.min(shape - rule.shape, parts - partsNeed, rule.colors ? color - rule.color : Infinity);
    return { pass, score: (pass ? 1000 : 0) + margin };
  };
  let best: (LockImageVerdict & { score: number }) | null = null;
  for (const pic of rule.pics) {
    for (const m of mirrors) {
      for (const z of zooms) {
        const { shape, color, parts } = lockImageCompare(fp(scaled(pic.area ?? FULL, z), m), pic, rule.lighting);
        const { pass, score } = judge(shape, color, parts);
        if (!best || score > best.score) best = { ok: pass, shape, color, parts, pic, mirrored: m, zoom: z, reasons: [], score };
      }
    }
  }
  // Not a match where expected: look for the allowed picture anywhere in the
  // posted one (a tighter or looser screenshot of the same thing).
  if (!best!.ok) {
    for (const pic of rule.pics) {
      for (const m of mirrors) {
        const found = lockImageFind(img, pic, rule.lighting, m);
        if (!found) continue;
        const { shape, color, parts } = found;
        const { pass, score } = judge(shape, color, parts);
        if (score > best!.score) best = { ok: pass, shape, color, parts, pic, mirrored: m, zoom: 1, reasons: [], score };
        if (pass) break;
      }
      if (best!.ok) break;
    }
  }
  const b = best!;
  if (b.shape < rule.shape) reasons.push(rule.pics.length > 1 ? "Doesn't look like any allowed picture." : "Doesn't look like the allowed picture.");
  else if (b.parts < partsNeed) reasons.push("Part of the allowed picture is missing or different.");
  else if (rule.colors && b.color < rule.color) reasons.push("Right picture, wrong colors.");
  if (rule.aspect && b.pic && b.pic.w && b.pic.h && file.width && file.height) {
    const off = Math.round(100 * Math.abs(Math.log(file.width / file.height / (b.pic.w / b.pic.h))));
    if (off > rule.aspect) reasons.push(`Different shape (${off}% off).`);
  }
  return { ok: reasons.length === 0, shape: b.shape, color: b.color, parts: b.parts, pic: b.pic, mirrored: b.mirrored, zoom: b.zoom, reasons };
}

/** A short line for the locks list. */
export function lockImageSummary(rule: LockImageRule): string {
  return `only ${rule.pics.length} allowed picture${rule.pics.length === 1 ? "" : "s"}`;
}

/** Cleans the stored copies of the allowed pictures: { picId: data URL }. */
export function cleanLockImageSources(v: unknown, rule: LockImageRule | null): Record<string, string> | null {
  if (!rule || !v || typeof v !== "object") return null;
  const out: Record<string, string> = {};
  for (const p of rule.pics) {
    const s = (v as Record<string, unknown>)[p.id];
    if (typeof s === "string" && /^data:image\/(jpeg|png|webp);base64,/.test(s) && s.length <= LOCK_IMAGE_SOURCE_MAX) out[p.id] = s;
  }
  return Object.keys(out).length ? out : null;
}
