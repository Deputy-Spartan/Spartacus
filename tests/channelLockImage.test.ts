import { test } from "node:test";
import assert from "node:assert/strict";
import {
  LOCK_IMAGE_DEFAULTS,
  cleanLockImageRule,
  lockImageCompare,
  lockImageFingerprint,
  lockImageMatch,
  lockImageQuickProblem,
  type LockImageRule,
} from "../packages/shared/channelLockImage";

// A 64x64 RGB picture drawn by a function of (x, y).
function pic(f: (x: number, y: number) => [number, number, number]) {
  const px: number[] = [];
  for (let y = 0; y < 64; y++) for (let x = 0; x < 64; x++) px.push(...f(x, y));
  return px;
}
const ring = (cx: number, col: [number, number, number]) => (x: number, y: number): [number, number, number] => {
  const d = Math.hypot(x - cx, y - 32);
  return d > 16 && d < 22 ? col : [20, 22, 26];
};
const orange: [number, number, number] = [232, 116, 44];
const blue: [number, number, number] = [59, 130, 246];

const base = lockImageFingerprint(pic(ring(32, orange)));
const rule = (p: Partial<LockImageRule> = {}): LockImageRule => ({ ...LOCK_IMAGE_DEFAULTS, pics: [{ id: "a", name: "Badge", thumb: "", ...base }], ...p });

test("fingerprint shape", () => {
  assert.equal(base.hash.length, 512);
  assert.equal(base.colors.length, 48);
  // RGBA input gives the same answer as RGB.
  const rgba: number[] = [];
  const rgb = pic(ring(32, orange));
  for (let i = 0; i < rgb.length; i += 3) rgba.push(rgb[i], rgb[i + 1], rgb[i + 2], 255);
  assert.deepEqual(lockImageFingerprint(rgba, 4), base);
});

test("same picture matches, a moved or different one doesn't", () => {
  assert.deepEqual(lockImageCompare(base, base), { shape: 100, color: 100 });
  assert.ok(lockImageMatch(rule(), base).ok);
  const moved = lockImageFingerprint(pic(ring(12, orange)));
  assert.ok(!lockImageMatch(rule(), moved).ok);
  const stripes = lockImageFingerprint(pic((x) => (x % 16 < 8 ? [255, 255, 255] : [0, 0, 0])));
  assert.ok(!lockImageMatch(rule({ level: "loose" }), stripes).ok);
});

test("colors switch", () => {
  const recolor = lockImageFingerprint(pic(ring(32, blue)));
  assert.ok(lockImageCompare(base, recolor).shape >= 90);
  assert.ok(!lockImageMatch(rule(), recolor).ok, "colors must match by default");
  assert.equal(lockImageMatch(rule(), recolor).reason, "Right picture, wrong colors.");
  assert.ok(lockImageMatch(rule({ colors: false }), recolor).ok);
});

test("no allowed pictures removes every image", () => {
  assert.ok(!lockImageMatch(rule({ pics: [] }), base).ok);
});

test("quick problems", () => {
  assert.equal(lockImageQuickProblem(rule(), 0, true), null);
  assert.equal(lockImageQuickProblem(rule(), 2, false), null);
  assert.ok(lockImageQuickProblem(rule({ onePerMessage: true }), 2, false));
  assert.ok(lockImageQuickProblem(rule({ caption: false }), 1, true));
  assert.equal(lockImageQuickProblem(rule({ caption: false }), 1, false), null);
});

test("cleaning a saved rule", () => {
  assert.equal(cleanLockImageRule(null), null);
  const c = cleanLockImageRule({ level: "nope", pics: [{ hash: "zz", colors: [] }, { ...base, name: " Badge ", thumb: "javascript:alert(1)" }] })!;
  assert.equal(c.level, "close");
  assert.equal(c.pics.length, 1);
  assert.equal(c.pics[0].name, "Badge");
  assert.equal(c.pics[0].thumb, "", "only data:image thumbnails are kept");
  assert.equal(c.colors, true);
  assert.equal(c.onePerMessage, false);
});
