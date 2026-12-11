// Image Guard's shared rules: settings cleaning, word matching, fingerprints.
import { test } from "node:test";
import assert from "node:assert/strict";
import { cleanImageGuard, fingerprintDistance, guardWordsFound, IMAGE_GUARD_DEFAULTS } from "../packages/shared";

test("empty or junk settings fall back to the defaults", () => {
  assert.deepEqual(cleanImageGuard(null), IMAGE_GUARD_DEFAULTS);
  assert.deepEqual(cleanImageGuard({ mode: "nope", strictness: "x" }), IMAGE_GUARD_DEFAULTS);
});

test("settings are kept in range", () => {
  const s = cleanImageGuard({
    channelIds: ["123456789012345678", "123456789012345678", "bad", 5],
    approved: ["https://x.test/a.png", "http://x.test/b.png", "javascript:alert(1)"],
    strictness: 99,
    warnSeconds: 1,
    mode: "both",
  });
  assert.deepEqual(s.channelIds, ["123456789012345678"]);
  assert.deepEqual(s.approved, ["https://x.test/a.png"]);
  assert.equal(s.strictness, 24);
  assert.equal(s.warnSeconds, 3);
  assert.equal(s.mode, "both");
});

test("wording ignores capitals, spaces and punctuation", () => {
  assert.ok(guardWordsFound("Outpost Gaming\nog check-in!", "OG CHECK-IN"));
  assert.ok(guardWordsFound("OG  CHECKIN", "og check in"));
  assert.ok(!guardWordsFound("OG CHECK", "OG CHECK-IN"));
  assert.ok(!guardWordsFound("anything", "  "), "an empty wording never matches");
});

test("fingerprint distance counts differing bits", () => {
  const a = "0".repeat(64);
  assert.equal(fingerprintDistance(a, a), 0);
  assert.equal(fingerprintDistance(a, "1".repeat(10) + "0".repeat(54)), 10);
  assert.equal(fingerprintDistance(a, "01"), 64);
});
