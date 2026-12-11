// Custom RSVP buttons on events.
import { test } from "node:test";
import assert from "node:assert/strict";
import { MAX_RSVP_OPTIONS, parseEventCode, rsvpOptionName, sanitizeRsvpOptions } from "../packages/shared";

test("rsvp options: keeps good buttons, drops junk", () => {
  const out = sanitizeRsvpOptions([
    { key: "front", emoji: "⚔️", label: "Frontline", color: "red", going: true },
    { key: "out", emoji: "❌", label: "Out", color: "grey", going: false },
    { emoji: "", label: "  " },
    "nonsense",
    null,
  ]);
  assert.equal(out.length, 2);
  assert.deepEqual(out[0], { key: "front", emoji: "⚔️", label: "Frontline", color: "red", going: true });
  assert.equal(out[1].going, false);
  assert.deepEqual(sanitizeRsvpOptions("x"), []);
});

test("rsvp options: fixes keys and colors, caps the count", () => {
  const out = sanitizeRsvpOptions([
    { key: "a:b", label: "One", color: "purple" },
    { key: "ab", label: "Two" },
    { label: "Three" },
  ]);
  assert.equal(out[0].key, "ab", "colons can't go in a button id");
  assert.notEqual(out[1].key, "ab", "duplicate keys get a new one");
  assert.ok(out[2].key);
  assert.equal(out[0].color, "grey");
  assert.equal(out[0].going, true, "counts as coming by default");
  const many = sanitizeRsvpOptions(Array.from({ length: 15 }, (_, i) => ({ label: `B${i}` })));
  assert.equal(many.length, MAX_RSVP_OPTIONS);
  assert.equal(new Set(many.map((o) => o.key)).size, MAX_RSVP_OPTIONS);
});

test("event code: fills the form, rejects junk", () => {
  const code = parseEventCode(
    JSON.stringify({
      title: "Raid",
      description: "Go",
      startTime: "2026-12-05T03:00:00Z",
      reminderMinutesBefore: 15,
      embedColor: "#D63C3C",
      rsvpOptions: [{ key: "front", emoji: "⚔️", label: "Frontline", color: "red" }],
    })
  );
  assert.ok(code);
  assert.equal(code.startTime, "2026-12-05T03:00:00.000Z");
  assert.equal(code.reminderMinutesBefore, 15);
  assert.equal(code.embedColor, "#D63C3C");
  assert.equal(code.rsvpOptions[0].label, "Frontline");
  assert.equal(parseEventCode("not json"), null);
  assert.equal(parseEventCode("[]"), null);
  assert.equal(parseEventCode('{"description":"no title"}'), null);
  const loose = parseEventCode('{"title":"T","startTime":"soon","embedColor":"red"}');
  assert.equal(loose?.startTime, null);
  assert.equal(loose?.embedColor, null);
});

test("rsvp options: button name", () => {
  assert.equal(rsvpOptionName({ emoji: "💰", label: "Loot Runner" }), "💰 Loot Runner");
  assert.equal(rsvpOptionName({ emoji: "", label: "Late" }), "Late");
});

import { spotKeys as spotKeysOf } from "../packages/shared";
test("squad spots: marked buttons take spots; if none is marked, every button does", () => {
  const two = sanitizeRsvpOptions([{ key: "in", label: "In", going: true }, { key: "out", label: "Out", going: false }]);
  assert.deepEqual([...spotKeysOf(two)], ["in"]);
  const lone = sanitizeRsvpOptions([{ key: "sign", label: "Sign Up", going: false }]);
  assert.deepEqual([...spotKeysOf(lone)], ["sign"]);
});
