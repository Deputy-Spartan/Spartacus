import { test } from "node:test";
import assert from "node:assert/strict";
import {
  LOCK_IMAGE_DEFAULTS,
  cleanLockImageRule,
  cleanLockImageSources,
  lockImageCompare,
  lockImageFileProblem,
  lockImageFingerprintArea,
  lockImageGrade,
  lockImageQuickProblem,
  lockImageTypeOf,
  type LockImageFile,
  type LockImagePixels,
  type LockImageRule,
} from "../packages/shared/channelLockImage";

type RGB = [number, number, number];
// A W x H RGB picture drawn by a function of (x, y).
function pic(f: (x: number, y: number) => RGB, W = 128, H = 128): LockImagePixels {
  const px: number[] = [];
  for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) px.push(...f(x, y));
  return { px, channels: 3, width: W, height: H };
}
const BG: RGB = [20, 22, 26];
const orange: RGB = [232, 116, 44];
const blue: RGB = [59, 130, 246];
// A ring with a notch on its right, so mirroring changes it.
const ring = (cx: number, col: RGB, cy = 64) => (x: number, y: number): RGB => {
  const d = Math.hypot(x - cx, y - cy);
  if (d > 32 && d < 44) return col;
  if (x > cx + 14 && x < cx + 60 && y > cy - 60 && y < cy - 30) return col;
  return BG;
};
const file = (p: Partial<LockImageFile> = {}): LockImageFile => ({ type: "png", bytes: 50_000, width: 128, height: 128, ...p });

const baseImg = pic(ring(64, orange));
const baseFp = lockImageFingerprintArea(baseImg, null);
const rule = (p: Partial<LockImageRule> = {}): LockImageRule => ({
  ...LOCK_IMAGE_DEFAULTS,
  pics: [{ id: "a", name: "Badge", thumb: "", area: null, w: 128, h: 128, ...baseFp }],
  ...p,
});
const ok = (r: LockImageRule, img: LockImagePixels, f = file()) => lockImageGrade(r, f, img).ok;

test("fingerprint basics", () => {
  assert.equal(baseFp.hash.length, 512);
  assert.equal(baseFp.colors.length, 48);
  // RGBA gives the same answer as RGB.
  const rgba: number[] = [];
  for (let i = 0; i < baseImg.px.length; i += 3) rgba.push(baseImg.px[i], baseImg.px[i + 1], baseImg.px[i + 2], 255);
  assert.deepEqual(lockImageFingerprintArea({ px: rgba, channels: 4, width: 128, height: 128 }, null), baseFp);
});

test("same picture kept, moved or different deleted", () => {
  assert.ok(ok(rule(), baseImg));
  assert.ok(!ok(rule(), pic(ring(30, orange))));
  assert.ok(!ok(rule({ level: "loose", shape: 75, color: 87 }), pic((x) => (x % 32 < 16 ? [255, 255, 255] : [0, 0, 0]))));
});

test("bigger copy of the same picture is kept", () => {
  assert.ok(ok(rule(), pic((x, y) => ring(64, orange)(x / 2, y / 2), 256, 256)));
});

test("the allowed picture found inside a bigger screenshot", () => {
  // Same badge, placed off-center in a wider picture with a bar along the bottom.
  const framed = pic((x, y) => (y > 180 ? [200, 240, 40] : x >= 50 && x < 178 && y >= 30 && y < 158 ? ring(64, orange)(x - 50, y - 30) : BG), 240, 200);
  assert.ok(lockImageCompare(baseFp, lockImageFingerprintArea(framed, null)).shape < 88);
  assert.ok(ok(rule(), framed, file({ width: 240, height: 200 })));
  // A different picture in the same frame is still removed.
  const other = pic((x, y) => (y > 180 ? [200, 240, 40] : x >= 50 && x < 178 && y >= 30 && y < 158 && (x + y) % 40 < 20 ? orange : BG), 240, 200);
  assert.ok(!ok(rule(), other, file({ width: 240, height: 200 })));
});

test("a screenshot with part of the allowed picture cut off is removed", () => {
  // The badge with its top quarter (and the notch) cropped away, stretched back to full size.
  const cut = pic((x, y) => ring(64, orange)(x, 32 + y * 0.75));
  const v = lockImageGrade(rule({ level: "loose", shape: 75, color: 87 }), file(), cut);
  assert.equal(v.ok, false);
});

test("colors and lighting", () => {
  const recolor = pic(ring(64, blue));
  assert.ok(lockImageCompare(baseFp, lockImageFingerprintArea(recolor, null)).shape >= 90);
  assert.ok(!ok(rule(), recolor));
  assert.deepEqual(lockImageGrade(rule(), file(), recolor).reasons, ["Right picture, wrong colors."]);
  assert.ok(ok(rule({ colors: false }), recolor));
  // A washed-out copy: everything 70 brighter.
  const washed = pic((x, y) => ring(64, orange)(x, y).map((c) => Math.min(255, c + 70)) as RGB);
  const strict = rule({ level: "custom", shape: 88, color: 90 });
  assert.ok(!ok(strict, washed));
  assert.ok(ok({ ...strict, lighting: true }, washed));
});

test("mirrored copies only with the switch", () => {
  const flipped = pic((x, y) => ring(64, orange)(127 - x, y));
  const r = rule({ level: "exact", shape: 95, color: 95 });
  assert.ok(!ok(r, flipped));
  const v = lockImageGrade({ ...r, mirror: true }, file(), flipped);
  assert.ok(v.ok && v.mirrored);
});

test("focus area: only that spot counts", () => {
  // The left half is a "tag" that stays the same; the right half changes.
  const W: RGB = [240, 240, 240];
  const shot = (scene: 1 | 2, tag: RGB) =>
    pic((x, y) => (x < 64 ? (y > 20 && y < 40 && x > 10 && x < 50 ? tag : BG) : (scene === 1 ? x % 16 < 8 : y % 16 < 8) ? W : [0, 0, 0]), 128, 128);
  const a = shot(1, orange);
  const area = { x: 0, y: 0, w: 0.5, h: 0.5 };
  const whole = { ...LOCK_IMAGE_DEFAULTS, level: "close" as const, pics: [{ id: "s", name: "Shot", thumb: "", area: null, w: 128, h: 128, ...lockImageFingerprintArea(a, null) }] };
  const focused = { ...whole, pics: [{ ...whole.pics[0], area, ...lockImageFingerprintArea(a, area) }] };
  const other = shot(2, orange);
  assert.ok(!lockImageGrade(whole, file(), other).ok, "the whole picture differs");
  assert.ok(lockImageGrade(focused, file(), other).ok, "the tag spot matches");
  assert.ok(!lockImageGrade(focused, file(), shot(2, blue)).ok, "a different tag doesn't");
});

test("file rules", () => {
  const r = rule({ types: ["png", "jpg"], maxMB: 1, minWidth: 100, minHeight: 100 });
  assert.equal(lockImageFileProblem(r, file()), null);
  assert.ok(lockImageFileProblem(r, file({ type: "gif" })));
  assert.ok(lockImageFileProblem(r, file({ type: null })));
  assert.equal(lockImageFileProblem(rule(), file({ type: null })), null, "all types on: unknown types pass");
  assert.ok(lockImageFileProblem(r, file({ bytes: 2 * 1024 * 1024 })));
  assert.ok(lockImageFileProblem(r, file({ width: 64, height: 64 })));
  assert.equal(lockImageFileProblem(r, file({ width: 0, height: 0 })), null, "unknown size isn't checked");
  assert.equal(lockImageTypeOf("image/jpeg"), "jpg");
  assert.equal(lockImageTypeOf("photo.WEBP"), "webp");
  assert.equal(lockImageTypeOf("image/avif"), null);
});

test("same shape check", () => {
  const r = rule({ aspect: 20 });
  assert.ok(ok(r, baseImg, file({ width: 1000, height: 1000 })));
  const v = lockImageGrade(r, file({ width: 1600, height: 900 }), baseImg);
  assert.ok(!v.ok && /Different shape/.test(v.reasons.join(" ")));
});

test("no allowed pictures removes every image", () => {
  assert.ok(!ok(rule({ pics: [] }), baseImg));
});

test("quick problems", () => {
  assert.equal(lockImageQuickProblem(rule(), 0, true), null);
  assert.ok(lockImageQuickProblem(rule({ onePerMessage: true }), 2, false));
  assert.ok(lockImageQuickProblem(rule({ caption: false }), 1, true));
});

test("cleaning a saved rule", () => {
  assert.equal(cleanLockImageRule(null), null);
  const c = cleanLockImageRule({ level: "nope", shape: 10, pics: [{ hash: "zz", colors: [] }, { ...baseFp, id: "a", name: " Badge ", thumb: "javascript:alert(1)", area: { x: 0.2, y: 0.2, w: 2, h: 0.5 } }] })!;
  assert.equal(c.level, "close");
  assert.equal(c.shape, 88, "a preset sets its own numbers");
  assert.equal(c.pics.length, 1);
  assert.equal(c.pics[0].thumb, "");
  assert.deepEqual(c.pics[0].area, { x: 0.2, y: 0.2, w: 0.8, h: 0.5 });
  assert.deepEqual(c.types, ["png", "jpg", "webp", "gif"]);
  const custom = cleanLockImageRule({ level: "custom", shape: 10, color: 300, types: ["gif", "bmp"], maxMB: 7 })!;
  assert.equal(custom.shape, 40);
  assert.equal(custom.color, 100);
  assert.deepEqual(custom.types, ["gif"]);
  assert.equal(custom.maxMB, 0);
  // A rule saved before fine tuning still loads.
  const old = cleanLockImageRule({ pics: [{ id: "a", name: "x", thumb: "", ...baseFp }], level: "exact", colors: true, caption: true, onePerMessage: false })!;
  assert.equal(old.pics[0].area, null);
  assert.equal(old.pics[0].w, 0);
  assert.equal(old.mirror, false);
});

test("stored picture copies are kept only for pictures in the rule", () => {
  const r = rule();
  assert.deepEqual(cleanLockImageSources({ a: "data:image/jpeg;base64,AAAA", b: "data:image/jpeg;base64,BBBB" }, r), { a: "data:image/jpeg;base64,AAAA" });
  assert.equal(cleanLockImageSources({ a: "https://evil.example/x.png" }, r), null);
  assert.equal(cleanLockImageSources({ a: "data:image/jpeg;base64,AAAA" }, null), null);
});
