import { test } from "node:test";
import assert from "node:assert/strict";
import { LOCK_TEXT_DEFAULTS, cleanLockTextRule, lockTextProblem, type LockTextRule } from "../packages/shared/channelLockText";

const rule = (p: Partial<LockTextRule>): LockTextRule => ({ ...LOCK_TEXT_DEFAULTS, ...p });
const ok = (r: LockTextRule, t: string) => lockTextProblem(r, t) === null;

test("numbers only", () => {
  const r = rule({ mode: "numbers" });
  assert.ok(ok(r, "1234"));
  assert.ok(!ok(r, "12a"));
  assert.ok(!ok(r, "12 34"), "spaces are off by default");
  assert.ok(ok({ ...r, spaces: true }, "12 34"));
});

test("letters only, including other languages", () => {
  const r = rule({ mode: "letters" });
  assert.ok(ok(r, "hello"));
  assert.ok(ok(r, "señor"));
  assert.ok(!ok(r, "hello1"));
  assert.ok(!ok(r, "hi!"));
});

test("numbers and letters with a length", () => {
  const exact = rule({ mode: "numbers", length: "exact", n: 4 });
  assert.ok(ok(exact, "1234"));
  assert.match(lockTextProblem(exact, "12345")!, /exactly 4/);
  const between = rule({ mode: "both", length: "between", min: 6, max: 12 });
  assert.ok(ok(between, "Spartan42"));
  assert.ok(!ok(between, "abc"));
  assert.ok(ok({ ...between, spaces: true }, "abc def"), "spaces don't count toward the total");
});

test("exact match", () => {
  const r = rule({ mode: "exact", list: ["GG", "gg wp"] });
  assert.ok(ok(r, "gg"));
  assert.ok(ok(r, "  GG WP "));
  assert.ok(!ok(r, "GG!"));
  assert.ok(!ok({ ...r, ignoreCaps: false }, "gg"));
  assert.ok(ok(rule({ mode: "exact", list: [] }), "anything"), "an empty list checks nothing");
});

test("no text is never checked", () => {
  assert.ok(ok(rule({ mode: "numbers" }), "   "));
});

test("cleaning saved rules", () => {
  assert.equal(cleanLockTextRule(null), null);
  const c = cleanLockTextRule({ mode: "bogus", length: "between", min: 20, max: 5, list: ["a", "a", " b ", 3] })!;
  assert.equal(c.mode, "numbers");
  assert.equal(c.min, 5);
  assert.equal(c.max, 20);
  assert.deepEqual(c.list, ["a", "b"]);
});
