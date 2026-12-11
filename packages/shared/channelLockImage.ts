// Channel Locks › Image rules: only pictures that look like one of the
// allowed pictures stay. Each picture is boiled down to a "fingerprint":
// a 16x16 gray copy for its shape and a 4x4 grid of average colors.
// The dashboard (canvas) and the bot (sharp) both shrink a picture to 64x64
// RGB on black and hand it to lockImageFingerprint, so they agree.

export type LockImageLevel = "exact" | "close" | "loose";

export interface LockImagePic {
  id: string;
  name: string;
  thumb: string; // small data: URL for the dashboard, "" if too big
  hash: string; // 16x16 gray picture, 2 hex characters a pixel
  colors: number[]; // 48 numbers: 4x4 cells x RGB, 0-255
}

export interface LockImageRule {
  pics: LockImagePic[];
  level: LockImageLevel;
  colors: boolean; // colors must match too
  caption: boolean; // text allowed alongside the picture
  onePerMessage: boolean;
}

export interface LockImageFingerprint {
  hash: string;
  colors: number[];
}

export const LOCK_IMAGE_MAX_PICS = 10;
export const LOCK_IMAGE_THUMB_MAX = 30000;
export const LOCK_IMAGE_SIZE = 64; // the side both sides shrink to
export const LOCK_IMAGE_HASH_LEN = 512;

/** [name, about, shape needed %, color needed %] */
export const LOCK_IMAGE_LEVELS: Record<LockImageLevel, { name: string; about: string; shape: number; color: number }> = {
  // Tuned with sharp: resized / JPG / WebP copies score 96-100 shape, a
  // padded screenshot 90, a 1.08 crop 84, a different logo on the same
  // background under 50; a recolor scores 85 color, a brighter copy 93.
  exact: { name: "Exact same picture", about: "Only tiny changes", shape: 95, color: 95 },
  close: { name: "Very close", about: "Resized or saved again", shape: 88, color: 90 },
  loose: { name: "Same look", about: "Small edits and crops", shape: 75, color: 87 },
};

export const LOCK_IMAGE_DEFAULTS: LockImageRule = { pics: [], level: "close", colors: true, caption: true, onePerMessage: false };

const LEVELS = Object.keys(LOCK_IMAGE_LEVELS) as LockImageLevel[];

function cleanPic(v: unknown): LockImagePic | null {
  if (!v || typeof v !== "object") return null;
  const b = v as Record<string, unknown>;
  if (typeof b.hash !== "string" || !/^[0-9a-f]{512}$/.test(b.hash)) return null;
  if (!Array.isArray(b.colors) || b.colors.length !== 48) return null;
  const colors = b.colors.map((c) => Math.max(0, Math.min(255, Math.round(Number(c) || 0))));
  const thumb = typeof b.thumb === "string" && b.thumb.startsWith("data:image/") && b.thumb.length <= LOCK_IMAGE_THUMB_MAX ? b.thumb : "";
  const name = (typeof b.name === "string" ? b.name.trim() : "").slice(0, 60) || "Picture";
  const id = typeof b.id === "string" && /^[\w-]{1,40}$/.test(b.id) ? b.id : b.hash.slice(0, 12);
  return { id, name, thumb, hash: b.hash, colors };
}

/** Cleans a saved or sent rule. null/undefined/false means no image rule. */
export function cleanLockImageRule(v: unknown): LockImageRule | null {
  if (!v || typeof v !== "object") return null;
  const b = v as Record<string, unknown>;
  const pics: LockImagePic[] = [];
  for (const p of Array.isArray(b.pics) ? b.pics : []) {
    const c = cleanPic(p);
    if (c && !pics.some((x) => x.id === c.id)) pics.push(c);
    if (pics.length >= LOCK_IMAGE_MAX_PICS) break;
  }
  return {
    pics,
    level: LEVELS.includes(b.level as LockImageLevel) ? (b.level as LockImageLevel) : LOCK_IMAGE_DEFAULTS.level,
    colors: b.colors !== false,
    caption: b.caption !== false,
    onePerMessage: b.onePerMessage === true,
  };
}

// Area-average shrink of an RGB(A) picture to dw x dh, giving RGB floats.
function shrink(px: ArrayLike<number>, channels: number, sw: number, sh: number, dw: number, dh: number): number[] {
  const out: number[] = [];
  for (let dy = 0; dy < dh; dy++) {
    const y0 = (dy * sh) / dh, y1 = ((dy + 1) * sh) / dh;
    for (let dx = 0; dx < dw; dx++) {
      const x0 = (dx * sw) / dw, x1 = ((dx + 1) * sw) / dw;
      let r = 0, g = 0, b = 0, w = 0;
      for (let y = Math.floor(y0); y < Math.ceil(y1); y++) {
        const wy = Math.min(y + 1, y1) - Math.max(y, y0);
        for (let x = Math.floor(x0); x < Math.ceil(x1); x++) {
          const ww = wy * (Math.min(x + 1, x1) - Math.max(x, x0));
          const i = (y * sw + x) * channels;
          r += px[i] * ww; g += px[i + 1] * ww; b += px[i + 2] * ww; w += ww;
        }
      }
      out.push(r / w, g / w, b / w);
    }
  }
  return out;
}

/** Fingerprint of a 64x64 picture (RGB or RGBA, alpha already flattened onto black). */
export function lockImageFingerprint(px: ArrayLike<number>, channels: 3 | 4 = 3): LockImageFingerprint {
  const S = LOCK_IMAGE_SIZE;
  const g = shrink(px, channels, S, S, 16, 16);
  let hash = "";
  for (let i = 0; i < g.length; i += 3) {
    const l = Math.max(0, Math.min(255, Math.round(0.299 * g[i] + 0.587 * g[i + 1] + 0.114 * g[i + 2])));
    hash += l.toString(16).padStart(2, "0");
  }
  const colors = shrink(px, channels, S, S, 4, 4).map((c) => Math.round(c));
  return { hash, colors };
}

/** How alike two pictures are, 0-100 for shape and for color. */
export function lockImageCompare(a: LockImageFingerprint, b: LockImageFingerprint) {
  // Shape: how well the 16x16 gray pictures line up (correlation), so a
  // resized or re-saved copy still scores high while a different layout drops.
  const A: number[] = [], B: number[] = [];
  for (let i = 0; i < LOCK_IMAGE_HASH_LEN; i += 2) {
    A.push(parseInt(a.hash.slice(i, i + 2), 16));
    B.push(parseInt(b.hash.slice(i, i + 2), 16));
  }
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
  let cd = 0;
  for (let i = 0; i < 48; i++) cd += Math.abs(a.colors[i] - b.colors[i]);
  const color = Math.max(0, Math.min(100, Math.round(100 * (1 - cd / 48 / 128))));
  return { shape, color };
}

export interface LockImageVerdict {
  ok: boolean;
  shape: number;
  color: number;
  pic: LockImagePic | null; // the closest allowed picture
  reason: string;
}

/** Checks one posted picture against the allowed pictures. */
export function lockImageMatch(rule: LockImageRule, fp: LockImageFingerprint): LockImageVerdict {
  if (!rule.pics.length) return { ok: false, shape: 0, color: 0, pic: null, reason: "No allowed pictures are set, so every image is removed." };
  const need = LOCK_IMAGE_LEVELS[rule.level];
  let best: LockImageVerdict | null = null;
  let bestScore = -1;
  for (const pic of rule.pics) {
    const { shape, color } = lockImageCompare(fp, pic);
    const ok = shape >= need.shape && (!rule.colors || color >= need.color);
    const score = (ok ? 1000 : 0) + (rule.colors ? Math.min(shape, color) : shape);
    if (score > bestScore) {
      bestScore = score;
      best = { ok, shape, color, pic, reason: ok ? `Looks like "${pic.name}".` : shape < need.shape ? "Doesn't look like an allowed picture." : "Right picture, wrong colors." };
    }
  }
  return best!;
}

/** Problems that need no download: too many pictures, or a caption when none is allowed. */
export function lockImageQuickProblem(rule: LockImageRule, imageCount: number, hasText: boolean): string | null {
  if (imageCount === 0) return null;
  if (rule.onePerMessage && imageCount > 1) return "Only one picture per message.";
  if (!rule.caption && hasText) return "Pictures here can't have a caption.";
  return null;
}

/** A short line for the locks list. */
export function lockImageSummary(rule: LockImageRule): string {
  return `only ${rule.pics.length} allowed picture${rule.pics.length === 1 ? "" : "s"}`;
}
